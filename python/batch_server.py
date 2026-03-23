#!/usr/bin/env python3
"""
Batch OCR + AI Extraction Server
Port 9877  →  http://localhost:9877
"""
import os, json, base64, uuid, threading, time, io, shutil, subprocess, tempfile, hashlib
from pathlib import Path
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

BASE_DIR    = Path(__file__).parent
STUDIO_DIR  = BASE_DIR / "batch_studio"
RESULTS_DIR = BASE_DIR / "batch_results"
EXCEL_DIR   = BASE_DIR / "batch_exports"
CACHE_DIR   = BASE_DIR / "ocr_studio_cache"
PERSIST_FILE = RESULTS_DIR / "batches.json"
CUSTOM_FIELDS_FILE = BASE_DIR / "custom_fields.json"
for d in (RESULTS_DIR, EXCEL_DIR, CACHE_DIR, STUDIO_DIR):
    d.mkdir(exist_ok=True)

app = Flask(__name__, static_folder=str(STUDIO_DIR), static_url_path="")
CORS(app)

_ocr     = None
_batches = {}
_lock    = threading.Lock()

# ── Persistence ───────────────────────────────────────────────────────────────
def _save_batches():
    """Persist _batches to disk (strip b64 image data to keep file small)."""
    try:
        out = {}
        for bid, b in _batches.items():
            b_copy = {k: v for k, v in b.items() if k != "results"}
            results_copy = []
            for r in b.get("results", []):
                results_copy.append({k: v for k, v in r.items() if k != "b64"})
            b_copy["results"] = results_copy
            out[bid] = b_copy
        PERSIST_FILE.write_text(json.dumps(out, default=str), encoding="utf-8")
    except Exception as e:
        print(f"[PERSIST] save error: {e}", flush=True)

def _load_batches():
    """Load persisted batches from disk on startup."""
    global _batches
    if not PERSIST_FILE.exists():
        return
    try:
        data = json.loads(PERSIST_FILE.read_text(encoding="utf-8"))
        _batches = {}
        for bid, b in data.items():
            if b.get("status") in ("running", "queued"):
                b["status"] = "interrupted"
            _batches[bid] = b
        print(f"[PERSIST] Loaded {len(_batches)} batches from disk", flush=True)
    except Exception as e:
        print(f"[PERSIST] load error: {e}", flush=True)

_load_batches()

# ── Custom Fields helpers ─────────────────────────────────────────────────────
def load_custom_fields() -> list:
    try:
        if CUSTOM_FIELDS_FILE.exists():
            return json.loads(CUSTOM_FIELDS_FILE.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"[CUSTOM_FIELDS] load error: {e}", flush=True)
    return []

def save_custom_fields(fields: list):
    CUSTOM_FIELDS_FILE.write_text(json.dumps(fields, indent=2, ensure_ascii=False), encoding="utf-8")


# ── QuickBooks field definitions ──────────────────────────────────────────────
QB_FIELDS = [
  # Document
  {"key":"doc_type",        "qb":"Type",              "desc":"Document Type",            "type":"enum",   "cat":"Document",
   "options":["Supplier Invoice","Customer Invoice","Credit Note","Debit Note","Receipt","Payment Voucher","Bank Statement","Petty Cash","Journal Entry","Other"]},
  {"key":"date",            "qb":"Date",              "desc":"Document Date",             "type":"date",   "cat":"Document"},
  {"key":"due_date",        "qb":"Due Date",           "desc":"Due / Payment Date",        "type":"date",   "cat":"Document"},
  {"key":"ref_no",          "qb":"Ref No",             "desc":"Invoice / Reference No",    "type":"str",    "cat":"Document"},
  {"key":"po_number",       "qb":"PO Number",          "desc":"Purchase Order Number",     "type":"str",    "cat":"Document"},
  {"key":"period",          "qb":"Period",             "desc":"Accounting Period (MM/YY)",  "type":"str",    "cat":"Document"},
  # Supplier / Vendor
  {"key":"vendor_name",     "qb":"Vendor",             "desc":"Supplier / Vendor Name",    "type":"str",    "cat":"Supplier"},
  {"key":"vendor_pin",      "qb":"Vendor PIN",         "desc":"Supplier KRA PIN",          "type":"pin",    "cat":"Supplier"},
  {"key":"vendor_address",  "qb":"Vendor Address",     "desc":"Supplier Address",          "type":"str",    "cat":"Supplier"},
  {"key":"vendor_email",    "qb":"Vendor Email",       "desc":"Supplier Email",            "type":"str",    "cat":"Supplier"},
  {"key":"vendor_phone",    "qb":"Vendor Phone",       "desc":"Supplier Phone",            "type":"str",    "cat":"Supplier"},
  # Customer
  {"key":"customer_name",   "qb":"Customer",           "desc":"Customer Name",             "type":"str",    "cat":"Customer"},
  {"key":"customer_pin",    "qb":"Customer PIN",       "desc":"Customer KRA PIN",          "type":"pin",    "cat":"Customer"},
  # Amounts
  {"key":"net_amount",      "qb":"Net Amount",         "desc":"Amount Before Tax (KES)",   "type":"amount", "cat":"Amounts"},
  {"key":"vat_amount",      "qb":"VAT Amount",         "desc":"VAT @ 16% (KES)",           "type":"amount", "cat":"Amounts"},
  {"key":"gross_amount",    "qb":"Amount",             "desc":"Gross Total (KES)",         "type":"amount", "cat":"Amounts"},
  {"key":"wht_amount",      "qb":"WHT Amount",         "desc":"Withholding Tax (KES)",     "type":"amount", "cat":"Amounts"},
  {"key":"discount",        "qb":"Discount",           "desc":"Discount Amount (KES)",     "type":"amount", "cat":"Amounts"},
  {"key":"currency",        "qb":"Currency",           "desc":"Currency Code",             "type":"str",    "cat":"Amounts"},
  {"key":"exchange_rate",   "qb":"Exchange Rate",      "desc":"Exchange Rate to KES",      "type":"amount", "cat":"Amounts"},
  # Tax
  {"key":"vat_code",        "qb":"VAT Code",           "desc":"VAT Code (S16/E/Z)",        "type":"str",    "cat":"Tax"},
  {"key":"wht_rate",        "qb":"WHT Rate",           "desc":"WHT Rate %",                "type":"str",    "cat":"Tax"},
  {"key":"wht_cert",        "qb":"WHT Certificate",    "desc":"WHT Certificate No",        "type":"str",    "cat":"Tax"},
  {"key":"etims_no",        "qb":"eTIMS No",           "desc":"KRA eTIMS Invoice Number",  "type":"str",    "cat":"Tax"},
  # Accounting
  {"key":"account_code",    "qb":"Account",            "desc":"GL Account Code / Name",    "type":"str",    "cat":"Accounting"},
  {"key":"cost_centre",     "qb":"Class",              "desc":"Cost Centre / Class",       "type":"str",    "cat":"Accounting"},
  {"key":"department",      "qb":"Department",         "desc":"Department",                "type":"str",    "cat":"Accounting"},
  {"key":"memo",            "qb":"Memo",               "desc":"Description / Narration",   "type":"str",    "cat":"Accounting"},
  # Payment
  {"key":"payment_mode",    "qb":"Payment Method",     "desc":"Payment Mode",              "type":"enum",   "cat":"Payment",
   "options":["MPESA","Bank Transfer","Cheque","Cash","RTGS","EFT","Other"]},
  {"key":"bank_name",       "qb":"Bank",               "desc":"Bank Name",                 "type":"str",    "cat":"Payment"},
  {"key":"bank_account",    "qb":"Bank Account",       "desc":"Bank Account No",           "type":"str",    "cat":"Payment"},
  {"key":"cheque_no",       "qb":"Cheque No",          "desc":"Cheque Number",             "type":"str",    "cat":"Payment"},
  {"key":"mpesa_ref",       "qb":"MPESA Ref",          "desc":"MPESA Transaction Code",    "type":"str",    "cat":"Payment"},
]

DOC_TYPE_DEFAULTS = {
  "Supplier Invoice":  ["doc_type","date","due_date","ref_no","vendor_name","vendor_pin","net_amount","vat_amount","gross_amount","vat_code","wht_amount","wht_rate","account_code","memo","etims_no"],
  "Customer Invoice":  ["doc_type","date","due_date","ref_no","customer_name","customer_pin","net_amount","vat_amount","gross_amount","vat_code","memo","etims_no"],
  "Receipt":           ["doc_type","date","ref_no","vendor_name","gross_amount","payment_mode","mpesa_ref","bank_name","memo"],
  "Payment Voucher":   ["doc_type","date","ref_no","vendor_name","gross_amount","payment_mode","bank_name","cheque_no","mpesa_ref","account_code","memo"],
  "Credit Note":       ["doc_type","date","ref_no","vendor_name","vendor_pin","net_amount","vat_amount","gross_amount","memo"],
  "Bank Statement":    ["doc_type","date","ref_no","bank_name","bank_account","gross_amount","memo"],
  "Petty Cash":        ["doc_type","date","ref_no","vendor_name","gross_amount","account_code","memo"],
  "Journal Entry":     ["doc_type","date","ref_no","account_code","net_amount","memo","cost_centre"],
  "Mixed":             ["doc_type","date","ref_no","vendor_name","vendor_pin","customer_name","net_amount","vat_amount","gross_amount","vat_code","memo","payment_mode"],
}

# ── AI Config helpers ─────────────────────────────────────────────────────────
KEY_ENV_PATH = BASE_DIR / "key.env"

def read_key_env():
    result = {}
    if not KEY_ENV_PATH.exists():
        return result
    for line in KEY_ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" in line:
            k, v = line.split("=", 1)
            result[k.strip()] = v.strip()
    return result

def write_key_env(cfg):
    lines = ["# AI provider configuration -- managed by OCR Suite settings", ""]
    for k, v in cfg.items():
        if v:
            lines.append(f"{k}={v}")
    KEY_ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")

def load_key_env():
    """Load environment variables from key.env file (env vars take precedence)."""
    try:
        env_path = Path(__file__).parent / "key.env"
        if not env_path.exists():
            env_path = Path.cwd() / "key.env"
        if env_path.exists():
            with open(env_path, 'r') as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith('#'):
                        continue
                    if '=' in line:
                        key, value = line.split('=', 1)
                        key = key.strip(); value = value.strip()
                        if key not in os.environ:
                            os.environ[key] = value
    except Exception as e:
        print(f"Error loading key.env: {e}", flush=True)

# ── OCR helpers ───────────────────────────────────────────────────────────────
def load_ocr():
    global _ocr
    if _ocr: return _ocr
    print("[OCR] Loading...", flush=True)
    from paddleocr import PaddleOCR
    _ocr = PaddleOCR(
        lang="en",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
    )
    print("[OCR] Ready", flush=True)
    return _ocr

def fix_exif(img):
    from PIL import Image
    try:
        exif = img._getexif() or {}
        v = exif.get(274,1)
        if   v==2: img=img.transpose(Image.FLIP_LEFT_RIGHT)
        elif v==3: img=img.rotate(180,expand=True)
        elif v==4: img=img.rotate(180,expand=True).transpose(Image.FLIP_LEFT_RIGHT)
        elif v==5: img=img.rotate(90,expand=True).transpose(Image.FLIP_LEFT_RIGHT)
        elif v==6: img=img.rotate(-90,expand=True)
        elif v==7: img=img.rotate(-90,expand=True).transpose(Image.FLIP_LEFT_RIGHT)
        elif v==8: img=img.rotate(90,expand=True)
    except: pass
    return img.convert("RGB")

def pdf_rotation(pdf_path, idx):
    try:
        from pypdf import PdfReader
        r = PdfReader(str(pdf_path))
        return int(r.pages[idx].get("/Rotate",0) or 0) % 360 if idx<len(r.pages) else 0
    except: return 0

def orient_pdf(img, pdf_path, idx):
    rot = pdf_rotation(pdf_path, idx)
    if   rot==90:  img=img.rotate(-90,expand=True)
    elif rot==180: img=img.rotate(180,expand=True)
    elif rot==270: img=img.rotate(90,expand=True)
    if img.width > img.height:
        img=img.rotate(90,expand=True)
    return img.convert("RGB")

def find_pdftoppm():
    if exe:=shutil.which("pdftoppm"): return exe
    for p in [r"C:\Program Files\poppler\bin\pdftoppm.exe",r"C:\tools\poppler\bin\pdftoppm.exe"]:
        if Path(p).exists(): return p
    base=Path(os.environ.get("LOCALAPPDATA",""))/"Microsoft/WinGet/Packages"
    if base.exists():
        for m in base.rglob("pdftoppm.EXE"): return str(m)
    return None

def pdf_to_pngs(pdf_path, dpi=200):
    tmp=Path(tempfile.mkdtemp())
    exe=find_pdftoppm()
    if not exe: raise RuntimeError("pdftoppm not found")
    r=subprocess.run([exe,"-r",str(dpi),"-png",str(pdf_path),str(tmp/"p")],capture_output=True)
    if r.returncode!=0: raise RuntimeError(f"pdftoppm: {r.stderr.decode(errors='replace')}")
    pages=sorted(tmp.glob("p-*.png")) or sorted(tmp.glob("p*.png"))
    if not pages: raise RuntimeError("pdftoppm: no pages")
    return pages, tmp

def pil_to_b64(img, fmt="PNG"):
    buf=io.BytesIO()
    img.convert("RGB").save(buf,fmt,optimize=False)
    return base64.b64encode(buf.getvalue()).decode()

def file_hash(path):
    st=Path(path).stat()
    return hashlib.md5(f"{path}_{st.st_size}_{st.st_mtime}".encode()).hexdigest()[:16]

def make_preview(path):
    ck="pv_"+file_hash(path); cf=CACHE_DIR/f"{ck}.txt"; df=CACHE_DIR/f"{ck}_dim.json"
    if cf.exists() and df.exists():
        dims=json.loads(df.read_text())
        return cf.read_text(),"image/jpeg",dims["w"],dims["h"]
    try:
        from PIL import Image
        ext=Path(path).suffix.lower()
        if ext==".pdf":
            pages,tmp=pdf_to_pngs(path,150)
            img=orient_pdf(Image.open(pages[0]),path,0)
            shutil.rmtree(tmp,ignore_errors=True)
        else:
            img=fix_exif(Image.open(path))
        MAX=1600; w,h=img.size
        if max(w,h)>MAX:
            s=MAX/max(w,h); img=img.resize((int(w*s),int(h*s)),resample=1)
        w,h=img.size; b64=pil_to_b64(img,"JPEG")
        cf.write_text(b64); df.write_text(json.dumps({"w":w,"h":h}))
        return b64,"image/jpeg",w,h
    except Exception as e:
        print(f"[PREVIEW] {e}",flush=True)
        return None,None,0,0

def run_ocr(pil_img):
    import numpy as np
    img=pil_img.convert("RGB"); W,H=img.size
    ocr=load_ocr()
    raw=ocr.predict(np.array(img))
    full_text=[]; words=[]
    for page in raw:
        try:
            data=page.json if hasattr(page,"json") else {}
            inner=data.get("res",data)
            texts=inner.get("rec_texts",[]); scores=inner.get("rec_scores",[])
            polys=inner.get("rec_polys",inner.get("dt_polys",[]))
            for i,text in enumerate(texts):
                text=str(text).strip()
                if not text or i>=len(polys): continue
                conf=float(scores[i]) if i<len(scores) else 1.0
                pts=polys[i]; xs=[float(p[0]) for p in pts]; ys=[float(p[1]) for p in pts]
                full_text.append(text)
                words.append({"text":text,"conf":round(conf,3),"box":{"x":round(min(xs)/W,5),"y":round(min(ys)/H,5),"w":round((max(xs)-min(xs))/W,5),"h":round((max(ys)-min(ys))/H,5)}})
            if full_text: break
        except: pass
        if not full_text:
            try:
                for item in list(page):
                    box,(text,conf)=item[0],item[1]; text=str(text).strip()
                    if not text: continue
                    xs=[float(p[0]) for p in box]; ys=[float(p[1]) for p in box]
                    full_text.append(text)
                    words.append({"text":text,"conf":round(float(conf),3),"box":{"x":round(min(xs)/W,5),"y":round(min(ys)/H,5),"w":round((max(xs)-min(xs))/W,5),"h":round((max(ys)-min(ys))/H,5)}})
            except: pass
    conf_avg=round(sum(w["conf"] for w in words)/max(1,len(words)),3) if words else 0
    return " ".join(full_text), words, conf_avg, pil_to_b64(img,"PNG"), W, H

# ── AI Extraction ─────────────────────────────────────────────────────────────
def extract_with_ai(ocr_text, fields, filename):
    """Multi-provider AI extraction with fallback chain."""
    load_key_env()

    # Build TOON tabular field list — schema declared once, rows are pure data.
    # Avoids f-string curly-brace conflicts by using plain string concatenation.
    toon_rows = []
    for f in fields:
        # Skip custom fields where ai_extract is False — manual only
        if f.get("cat") == "Custom" and not f.get("ai_extract", False):
            continue
        opts = "|".join(f["options"]) if f.get("options") else "-"
        toon_rows.append(f["qb"] + "," + f["desc"].replace(",", " ") + "," + f["type"] + "," + opts)
    toon_header = "fields[" + str(len(fields)) + "]{key,description,type,options}"
    fields_toon = toon_header + "\n" + "\n".join(toon_rows)

    prompt = (
        "You are an expert Kenyan accounting assistant. "
        "Extract structured data from this OCR text of a financial document.\n\n"
        "Document filename: " + filename + "\n\n"
        "Fields to extract (TOON format — schema is: key,description,type,options):\n"
        + fields_toon + "\n\n"
        "OCR Text:\n" + ocr_text + "\n\n"
        "Rules:\n"
        "- Dates: format as DD/MM/YYYY\n"
        "- Amounts: numbers only, no currency symbols, use 2 decimal places\n"
        "- KRA PINs: format like A123456789B\n"
        "- VAT codes: S16 (standard 16%), E (exempt), Z (zero-rated)\n"
        "- If a field is not found, return null\n"
        "- For doc_type, classify based on document content\n"
        "- For Kenyan documents: VAT is 16%, WHT rates are 3%/5%/10%/15%/20%/25%/30%\n"
        "- OCR may contain errors — use document context to correct obvious mistakes\n\n"
        "Respond with ONLY a valid JSON object with the QB column names (the key column) as keys. No explanation."
    )

    active_backend = os.environ.get("ACTIVE_BACKEND", "").strip().lower()

    if active_backend:
        if active_backend == "openrouter":
            key = os.environ.get("OPENROUTER_API_KEY", "").strip()
            if key:
                r, e = extract_with_openrouter(prompt, fields, key)
                if r: return r, e
                print(f"OpenRouter failed: {e}, falling back", flush=True)
        elif active_backend == "deepseek":
            key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
            if key: return extract_with_deepseek(prompt, fields, key)
        elif active_backend == "gemini":
            key = os.environ.get("GEMINI_API_KEY", "").strip()
            if key: return extract_with_gemini(prompt, fields, key)
        elif active_backend == "anthropic":
            key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
            if key: return extract_with_anthropic(prompt, fields, key)
        elif active_backend == "ollama":
            url = os.environ.get("LOCAL_LLM_URL", "").strip()
            if url: return extract_with_ollama(prompt, fields, url)

    key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if key:
        r, e = extract_with_openrouter(prompt, fields, key)
        if r: return r, e
        print(f"OpenRouter failed, trying next: {e}", flush=True)

    key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if key:
        r, e = extract_with_deepseek(prompt, fields, key)
        if r: return r, e
        print(f"DeepSeek failed, trying next: {e}", flush=True)

    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if key:
        r, e = extract_with_gemini(prompt, fields, key)
        if r: return r, e
        print(f"Gemini failed, trying next: {e}", flush=True)

    key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if key: return extract_with_anthropic(prompt, fields, key)

    url = os.environ.get("LOCAL_LLM_URL", "").strip()
    if url: return extract_with_ollama(prompt, fields, url)

    return None, "No AI providers available or all providers failed"


def extract_with_openrouter(prompt, fields, api_key):
    try:
        import urllib.request
        model = os.environ.get("LOCAL_LLM_MODEL", "deepseek/deepseek-chat").strip()
        payload = json.dumps({
            "model": model, "max_tokens": 1000, "temperature": 0.1,
            "messages": [
                {"role": "system", "content": "You are an expert Kenyan accounting assistant. Return ONLY valid JSON."},
                {"role": "user", "content": prompt}
            ]
        }).encode()
        req = urllib.request.Request(
            "https://openrouter.ai/api/v1/chat/completions", data=payload,
            headers={"Content-Type":"application/json","Authorization":f"Bearer {api_key}",
                     "HTTP-Referer":"http://localhost:9877","X-Title":"Invoice OCR System"},
            method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read())
            text = data["choices"][0]["message"]["content"].strip()
            return json.loads(text.replace("```json","").replace("```","").strip()), None
    except Exception as e:
        return None, f"OpenRouter error: {e}"

def extract_with_deepseek(prompt, fields, api_key):
    try:
        import urllib.request
        payload = json.dumps({
            "model": os.environ.get("DEEPSEEK_MODEL","deepseek-chat"),
            "max_tokens": 1000, "temperature": 0.1,
            "messages": [
                {"role": "system", "content": "You are an expert Kenyan accounting assistant. Return ONLY valid JSON."},
                {"role": "user", "content": prompt}
            ]
        }).encode()
        req = urllib.request.Request(
            "https://api.deepseek.com/v1/chat/completions", data=payload,
            headers={"Content-Type":"application/json","Authorization":f"Bearer {api_key}"},
            method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read())
            text = data["choices"][0]["message"]["content"].strip()
            return json.loads(text.replace("```json","").replace("```","").strip()), None
    except Exception as e:
        return None, f"DeepSeek error: {e}"

def extract_with_gemini(prompt, fields, api_key):
    try:
        import urllib.request
        model = os.environ.get("GEMINI_MODEL","gemini-1.5-flash").strip()
        payload = json.dumps({
            "model": model, "max_tokens": 1000, "temperature": 0.1,
            "messages": [
                {"role": "system", "content": "You are an expert Kenyan accounting assistant. Return ONLY valid JSON."},
                {"role": "user", "content": prompt}
            ]
        }).encode()
        req = urllib.request.Request(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", data=payload,
            headers={"Content-Type":"application/json","Authorization":f"Bearer {api_key}"},
            method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read())
            text = data["choices"][0]["message"]["content"].strip()
            return json.loads(text.replace("```json","").replace("```","").strip()), None
    except Exception as e:
        return None, f"Gemini error: {e}"

def extract_with_anthropic(prompt, fields, api_key):
    try:
        import urllib.request
        model = os.environ.get("ANTHROPIC_MODEL","claude-3-5-haiku-20241022").strip()
        payload = json.dumps({
            "model": model, "max_tokens": 1000, "temperature": 0.1,
            "system": "You are an expert Kenyan accounting assistant. Return ONLY valid JSON.",
            "messages": [{"role": "user", "content": prompt}]
        }).encode()
        req = urllib.request.Request(
            "https://api.anthropic.com/v1/messages", data=payload,
            headers={"Content-Type":"application/json","x-api-key":api_key,
                     "anthropic-version":"2023-06-01"},
            method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read())
            text = data["content"][0]["text"].strip()
            return json.loads(text.replace("```json","").replace("```","").strip()), None
    except Exception as e:
        return None, f"Anthropic error: {e}"

def extract_with_ollama(prompt, fields, base_url):
    try:
        import urllib.request
        model = os.environ.get("LOCAL_LLM_MODEL","qwen2.5:14b").strip()
        if not base_url.startswith(("http://","https://")): base_url = "http://" + base_url
        base_url = base_url.rstrip("/")
        payload = json.dumps({
            "model": model, "max_tokens": 1000, "temperature": 0.1,
            "messages": [
                {"role": "system", "content": "You are an expert Kenyan accounting assistant. Return ONLY valid JSON."},
                {"role": "user", "content": prompt}
            ]
        }).encode()
        req = urllib.request.Request(
            f"{base_url}/v1/chat/completions", data=payload,
            headers={"Content-Type":"application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read())
            text = data["choices"][0]["message"]["content"].strip()
            return json.loads(text.replace("```json","").replace("```","").strip()), None
    except Exception as e:
        return None, f"Ollama error: {e}"

# ── Excel export ──────────────────────────────────────────────────────────────
def append_to_excel(batch_id, accepted_rows, fields, batch_name):
    try:
        from openpyxl import Workbook, load_workbook
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter

        excel_path = EXCEL_DIR / f"{batch_name}.xlsx"
        headers = ["#","Filename","OCR Confidence","AI Extracted"] + [f["qb"] for f in fields]

        if excel_path.exists():
            wb = load_workbook(excel_path)
            ws = wb.active
            next_row = ws.max_row + 1
        else:
            wb = Workbook(); ws = wb.active; ws.title = "Transactions"
            header_fill  = PatternFill("solid", start_color="1F4E79")
            header_font  = Font(bold=True, color="FFFFFF", name="Arial", size=10)
            header_align = Alignment(horizontal="center", vertical="center", wrap_text=True)
            thin = Side(style="thin", color="CCCCCC")
            border = Border(left=thin, right=thin, top=thin, bottom=thin)
            ws.row_dimensions[1].height = 30
            for col, h in enumerate(headers, 1):
                cell = ws.cell(row=1, column=col, value=h)
                cell.font = header_font; cell.fill = header_fill
                cell.alignment = header_align; cell.border = border
            ws.freeze_panes = "A2"
            next_row = 2

        thin = Side(style="thin", color="EEEEEE")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)
        even_fill = PatternFill("solid", start_color="F5F9FF")

        for row_data in accepted_rows:
            fill = even_fill if (next_row % 2 == 0) else None
            row_vals = [next_row-1, row_data.get("filename",""),
                        f"{round(row_data.get('ocr_conf',0)*100)}%",
                        "Yes" if row_data.get("ai_used") else "No"]
            extracted = row_data.get("fields", {})
            for f in fields:
                row_vals.append(extracted.get(f["qb"], "") or "")
            for col, val in enumerate(row_vals, 1):
                cell = ws.cell(row=next_row, column=col, value=val)
                cell.font = Font(name="Arial", size=9)
                cell.border = border
                cell.alignment = Alignment(vertical="center")
                if fill: cell.fill = fill
                field_idx = col - 5
                if 0 <= field_idx < len(fields) and fields[field_idx]["type"] == "amount":
                    try: cell.value = float(val) if val else None; cell.number_format = '#,##0.00'
                    except: pass
            next_row += 1

        for col in range(1, len(headers)+1):
            max_len = 0
            for row in ws.iter_rows(min_col=col, max_col=col):
                for cell in row:
                    try: max_len = max(max_len, len(str(cell.value or "")))
                    except: pass
            ws.column_dimensions[get_column_letter(col)].width = min(max(max_len+2, 10), 40)

        if next_row > 2:
            total_font = Font(bold=True, name="Arial", size=9)
            ws.cell(row=next_row, column=1, value="TOTAL").font = total_font
            for col, f in enumerate(fields, 5):
                if f["type"] == "amount":
                    cell = ws.cell(row=next_row, column=col,
                                   value=f"=SUM({get_column_letter(col)}2:{get_column_letter(col)}{next_row-1})")
                    cell.font = total_font; cell.number_format = '#,##0.00'
                    cell.fill = PatternFill("solid", start_color="E8F4FD")

        wb.save(excel_path)
        return str(excel_path), None
    except Exception as e:
        import traceback; traceback.print_exc()
        return None, str(e)

# ── Batch processing ──────────────────────────────────────────────────────────
def process_file(batch_id, file_path, fields, ai_mode, ai_threshold):
    from PIL import Image
    b = _batches[batch_id]
    filename = Path(file_path).name
    fp = Path(file_path)
    try:
        ext = fp.suffix.lower()
        tmp_dir = None
        if ext == ".pdf":
            pages, tmp_dir = pdf_to_pngs(fp, 200)
            img = orient_pdf(Image.open(pages[0]), fp, 0)
        else:
            img = fix_exif(Image.open(fp))
        full_text, words, conf, b64, w, h = run_ocr(img)
        if tmp_dir: shutil.rmtree(tmp_dir, ignore_errors=True)
        ai_used = False; ai_fields = {}; ai_error = None
        should_ai = (ai_mode == "always") or (ai_mode == "low_conf" and conf < ai_threshold)
        if should_ai and full_text.strip():
            ai_fields, ai_error = extract_with_ai(full_text, fields, filename)
            ai_used = ai_fields is not None
            if ai_error: print(f"[AI] {filename}: {ai_error}", flush=True)
        result = {
            "file_id": str(uuid.uuid4()), "filename": filename, "filepath": str(fp),
            "ocr_text": full_text, "ocr_conf": conf, "words": words, "b64": b64,
            "img_w": w, "img_h": h, "ai_used": ai_used, "ai_error": ai_error,
            "fields": ai_fields or {}, "status": "pending",
            "processed": datetime.now().isoformat(),
        }
        with _lock:
            b["results"].append(result)
            b["done"] += 1
            b["current_file"] = ""
            print(f"[BATCH] {b['done']}/{b['total']} {filename} conf={conf:.0%}", flush=True)
        _save_batches()
    except Exception as e:
        import traceback; traceback.print_exc()
        with _lock:
            b["results"].append({"file_id": str(uuid.uuid4()), "filename": filename,
                "filepath": str(file_path), "error": str(e),
                "status": "error", "fields": {}, "ocr_conf": 0})
            b["done"] += 1
            b["current_file"] = ""
        _save_batches()

def run_batch(batch_id):
    b = _batches[batch_id]
    b["status"] = "running"
    for fp in b["files"]:
        if b.get("cancelled"): break
        with _lock:
            b["current_file"] = Path(fp).name
        process_file(batch_id, fp, b["fields"], b["ai_mode"], b["ai_threshold"])
    b["status"] = "done" if not b.get("cancelled") else "cancelled"
    _save_batches()
    print(f"[BATCH] {batch_id} complete — {b['done']} files", flush=True)

# ── Routes ────────────────────────────────────────────────────────────────────
@app.route("/api/ai/config", methods=["GET"])
def api_ai_config_get():
    cfg = read_key_env()
    for key in ["ACTIVE_BACKEND","OPENROUTER_API_KEY","DEEPSEEK_API_KEY","GEMINI_API_KEY",
                "ANTHROPIC_API_KEY","LOCAL_LLM_URL","LOCAL_LLM_MODEL","DEEPSEEK_MODEL",
                "GEMINI_MODEL","ANTHROPIC_MODEL"]:
        if key not in cfg and os.environ.get(key):
            cfg[key] = os.environ[key]
    return jsonify(cfg)

@app.route("/api/ai/config", methods=["POST"])
def api_ai_config_post():
    body = request.get_json(force=True, silent=True) or {}
    ALLOWED = {"ACTIVE_BACKEND","OPENROUTER_API_KEY","DEEPSEEK_API_KEY","GEMINI_API_KEY",
               "ANTHROPIC_API_KEY","LOCAL_LLM_URL","LOCAL_LLM_MODEL","DEEPSEEK_MODEL",
               "GEMINI_MODEL","ANTHROPIC_MODEL"}
    cfg = {k: v for k, v in body.items() if k in ALLOWED and v}
    write_key_env(cfg)
    for k, v in cfg.items(): os.environ[k] = v
    return jsonify({"ok": True, "path": str(KEY_ENV_PATH)})

@app.route("/api/ai/test", methods=["POST"])
def api_ai_test():
    load_key_env()
    provider = (request.get_json(force=True, silent=True) or {}).get("provider", "")
    test_prompt = 'Reply with valid JSON only: {"ok": true}'
    test_fields = [{"qb": "ok", "desc": "test", "type": "str"}]
    try:
        if provider == "openrouter":
            key = os.environ.get("OPENROUTER_API_KEY", "")
            if not key: return jsonify({"ok": False, "message": "No API key configured"})
            result, err = extract_with_openrouter(test_prompt, test_fields, key)
        elif provider == "deepseek":
            key = os.environ.get("DEEPSEEK_API_KEY", "")
            if not key: return jsonify({"ok": False, "message": "No API key configured"})
            result, err = extract_with_deepseek(test_prompt, test_fields, key)
        elif provider == "gemini":
            key = os.environ.get("GEMINI_API_KEY", "")
            if not key: return jsonify({"ok": False, "message": "No API key configured"})
            result, err = extract_with_gemini(test_prompt, test_fields, key)
        elif provider == "anthropic":
            key = os.environ.get("ANTHROPIC_API_KEY", "")
            if not key: return jsonify({"ok": False, "message": "No API key configured"})
            result, err = extract_with_anthropic(test_prompt, test_fields, key)
        elif provider == "ollama":
            url = os.environ.get("LOCAL_LLM_URL", "")
            if not url: return jsonify({"ok": False, "message": "No server URL configured"})
            result, err = extract_with_ollama(test_prompt, test_fields, url)
        else:
            return jsonify({"ok": False, "message": f"Unknown provider: {provider}"})
        if result is not None:
            return jsonify({"ok": True, "message": "Connected successfully"})
        return jsonify({"ok": False, "message": err or "No response"})
    except Exception as e:
        return jsonify({"ok": False, "message": str(e)})

@app.route("/api/ping")
def api_ping():
    return jsonify({"ok": True, "engine": "PaddleOCR"})

@app.route("/api/ai-provider")
def api_ai_provider():
    """Return which AI provider + model is currently active/configured."""
    active = os.environ.get("ACTIVE_BACKEND", "").strip().lower()
    providers = [
        ("openrouter", "OPENROUTER_API_KEY", os.environ.get("LOCAL_LLM_MODEL","deepseek/deepseek-chat")),
        ("deepseek",   "DEEPSEEK_API_KEY",   os.environ.get("DEEPSEEK_MODEL","deepseek-chat")),
        ("gemini",     "GEMINI_API_KEY",      os.environ.get("GEMINI_MODEL","gemini-1.5-flash")),
        ("anthropic",  "ANTHROPIC_API_KEY",   os.environ.get("ANTHROPIC_MODEL","claude-3-5-haiku-20241022")),
        ("ollama",     "LOCAL_LLM_URL",       os.environ.get("LOCAL_LLM_MODEL","qwen2.5:14b")),
    ]
    names = {
        "openrouter": "OpenRouter", "deepseek": "DeepSeek",
        "gemini": "Gemini", "anthropic": "Claude", "ollama": "Ollama",
    }
    if active:
        for pid, key_env, model in providers:
            if pid == active:
                val = os.environ.get(key_env, "").strip()
                if val:
                    return jsonify({"provider": pid, "name": names.get(pid, pid), "model": model, "configured": True})
    for pid, key_env, model in providers:
        val = os.environ.get(key_env, "").strip()
        if val:
            return jsonify({"provider": pid, "name": names.get(pid, pid), "model": model, "configured": True})
    return jsonify({"provider": "none", "name": "No AI", "model": "", "configured": False})

@app.route("/api/fields")
def api_fields():
    return jsonify({"fields": QB_FIELDS, "defaults": DOC_TYPE_DEFAULTS})

@app.route("/api/browse")
def api_browse():
    path   = request.args.get("path","").strip()
    folder = Path(path) if path else Path(".")
    if not folder.exists():
        return jsonify({"error": f"Not found: {folder}"}), 404
    EXTS = {".pdf",".jpg",".jpeg",".png",".tiff",".tif",".bmp",".webp"}
    items = []
    try:
        for p in sorted(folder.iterdir()):
            if p.is_dir() and not p.name.startswith("."):
                items.append({"name":p.name,"type":"dir","path":str(p)})
            elif p.is_file() and p.suffix.lower() in EXTS:
                items.append({"name":p.name,"type":"file","path":str(p),
                               "ext":p.suffix.lower(),"kb":round(p.stat().st_size/1024,1)})
    except PermissionError as e:
        return jsonify({"error":str(e)}), 403
    return jsonify({"path":str(folder),"items":items})

@app.route("/api/preview", methods=["POST"])
def api_preview():
    path = (request.get_json(force=True,silent=True) or {}).get("path","").strip()
    if not path or not Path(path).exists():
        return jsonify({"error":"not found"}), 404
    b64,mime,w,h = make_preview(path)
    if not b64: return jsonify({"error":"failed"}), 500
    return jsonify({"b64":b64,"mime":mime,"w":w,"h":h})

@app.route("/api/batch/start", methods=["POST"])
def api_batch_start():
    body    = request.get_json(force=True,silent=True) or {}
    files   = body.get("files", [])
    fields  = body.get("fields", [])
    ai_mode = body.get("ai_mode", "off")
    ai_thr  = float(body.get("ai_threshold", 0.80))
    name    = body.get("name", datetime.now().strftime("batch_%Y%m%d_%H%M%S"))
    if not files:  return jsonify({"error":"no files"}), 400
    if not fields: return jsonify({"error":"no fields selected"}), 400
    bid = str(uuid.uuid4())
    _batches[bid] = {
        "id": bid, "name": name, "status": "queued",
        "files": files, "fields": fields,
        "ai_mode": ai_mode, "ai_threshold": ai_thr,
        "total": len(files), "done": 0,
        "current_file": "", "results": [],
        "created": datetime.now().isoformat(),
    }
    _save_batches()
    threading.Thread(target=run_batch, args=(bid,), daemon=True).start()
    return jsonify({"batch_id": bid})

@app.route("/api/batch/<bid>")
def api_batch_status(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    b = _batches[bid]
    return jsonify({
        "id": b["id"], "name": b["name"], "status": b["status"],
        "total": b["total"], "done": b["done"],
        "current_file": b["current_file"],
        "pending_review": sum(1 for r in b["results"] if r["status"]=="pending"),
        "accepted": sum(1 for r in b["results"] if r["status"]=="accepted"),
        "rejected": sum(1 for r in b["results"] if r["status"]=="rejected"),
    })

@app.route("/api/batch/<bid>/results")
def api_batch_results(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    results = []
    for r in _batches[bid]["results"]:
        results.append({k:v for k,v in r.items() if k not in ("b64","words","ocr_text")})
    return jsonify(results)

@app.route("/api/batch/<bid>/result/<fid>")
def api_batch_result_detail(bid, fid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    for r in _batches[bid]["results"]:
        if r["file_id"] == fid:
            # b64 is stripped during persistence — regenerate from file if needed
            if not r.get("b64") and r.get("filepath") and Path(r["filepath"]).exists():
                b64, mime, w, h = make_preview(r["filepath"])
                if b64:
                    r["b64"] = b64
                    r["img_w"] = r.get("img_w") or w
                    r["img_h"] = r.get("img_h") or h
            return jsonify(r)
    return jsonify({"error":"not found"}), 404

@app.route("/api/batch/<bid>/review", methods=["POST"])
def api_batch_review(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    body   = request.get_json(force=True,silent=True) or {}
    fid    = body.get("file_id")
    action = body.get("action")
    fields = body.get("fields", {})
    for r in _batches[bid]["results"]:
        if r["file_id"] == fid:
            r["status"] = action
            r["fields"] = fields
            _save_batches()
            return jsonify({"ok": True})
    return jsonify({"error":"not found"}), 404

@app.route("/api/batch/<bid>/rename", methods=["POST"])
def api_batch_rename(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    body = request.get_json(force=True, silent=True) or {}
    fid  = body.get("file_id")
    name = (body.get("filename") or "").strip()
    if not name: return jsonify({"error":"empty name"}), 400
    for r in _batches[bid]["results"]:
        if r["file_id"] == fid:
            old_path = r.get("filepath", "")
            # Rename the actual file on disk
            if old_path and Path(old_path).exists():
                new_path = str(Path(old_path).parent / name)
                try:
                    Path(old_path).rename(new_path)
                    r["filepath"] = new_path
                except Exception as e:
                    return jsonify({"error": f"Could not rename file: {e}"}), 500
            r["filename"] = name
            _save_batches()
            return jsonify({"ok": True})
    return jsonify({"error":"not found"}), 404

@app.route("/api/batch/<bid>/ai_extract", methods=["POST"])
def api_batch_ai_extract(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    body  = request.get_json(force=True,silent=True) or {}
    fid   = body.get("file_id")
    for r in _batches[bid]["results"]:
        if r["file_id"] == fid:
            fields = _batches[bid]["fields"]
            ai_fields, ai_error = extract_with_ai(r.get("ocr_text",""), fields, r["filename"])
            r["ai_used"]  = ai_fields is not None
            r["ai_error"] = ai_error
            if ai_fields: r["fields"] = ai_fields
            _save_batches()
            return jsonify({"ok":True, "fields": r["fields"], "error": ai_error})
    return jsonify({"error":"not found"}), 404

@app.route("/api/batch/<bid>/export", methods=["POST"])
def api_batch_export(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    b        = _batches[bid]
    accepted = [r for r in b["results"] if r["status"]=="accepted"]
    if not accepted: return jsonify({"error":"no accepted rows"}), 400
    path, err = append_to_excel(bid, accepted, b["fields"], b["name"])
    if err: return jsonify({"error":err}), 500
    return jsonify({"ok":True, "path": path, "rows": len(accepted)})

@app.route("/api/batch/<bid>/cancel", methods=["POST"])
def api_batch_cancel(bid):
    if bid not in _batches: return jsonify({"error":"not found"}), 404
    _batches[bid]["cancelled"] = True
    return jsonify({"ok":True})

@app.route("/api/batches")
def api_batches():
    out = []
    for b in sorted(_batches.values(), key=lambda x:x["created"], reverse=True):
        out.append({
            "id":b["id"],"name":b["name"],"status":b["status"],
            "total":b["total"],"done":b["done"],
            "accepted":sum(1 for r in b["results"] if r["status"]=="accepted"),
            "created":b["created"],
        })
    return jsonify(out)

@app.route("/api/custom-fields", methods=["GET"])
def api_custom_fields_get():
    return jsonify(load_custom_fields())

@app.route("/api/custom-fields", methods=["POST"])
def api_custom_fields_post():
    fields = request.get_json(force=True, silent=True) or []
    # Validate each field has required keys
    valid = []
    for f in fields:
        if not f.get("key") or not f.get("qb"):
            continue
        valid.append({
            "key":        str(f["key"]),
            "qb":         str(f["qb"]),
            "desc":       str(f.get("desc", f["qb"])),
            "type":       str(f.get("type", "str")),
            "options":    f.get("options", []),
            "ai_extract": bool(f.get("ai_extract", False)),
            "cat":        "Custom",
        })
    save_custom_fields(valid)
    return jsonify({"ok": True, "count": len(valid)})


@app.route("/", defaults={"p": "index.html"})
@app.route("/<path:p>")
def static_files(p):
    if p.startswith("api/"):
        from flask import abort
        abort(404)
    try:
        return send_from_directory(str(STUDIO_DIR), p)
    except Exception:
        return send_from_directory(str(STUDIO_DIR), "index.html")

if __name__ == "__main__":
    port = int(os.environ.get("BATCH_PORT", 9877))
    print(f"\n  Batch OCR Studio → http://localhost:{port}\n", flush=True)
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
