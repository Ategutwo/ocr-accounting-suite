#!/usr/bin/env python3
"""
OCR Visual Studio - PaddleOCR v3 inference API (pip install paddleocr)
Uses the correct API: from paddleocr import PaddleOCR; ocr.predict()
"""
import os, json, base64, uuid, threading, time
import subprocess, io, shutil, tempfile, hashlib
from pathlib import Path
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

BASE_DIR    = Path(__file__).parent
STUDIO_DIR  = BASE_DIR / "ocr_studio"
RESULTS_DIR = BASE_DIR / "ocr_studio_results"
CACHE_DIR   = BASE_DIR / "ocr_studio_cache"
for d in (RESULTS_DIR, CACHE_DIR):
    d.mkdir(exist_ok=True)

app = Flask(__name__, static_folder=str(STUDIO_DIR), static_url_path="")
CORS(app)

jobs    = {}
_ocr    = None
_engine = "PaddleOCR"

# ── engine ────────────────────────────────────────────────────────────────────
def load_ocr():
    global _ocr, _engine
    if _ocr:
        return _ocr
    print("[OCR] Loading PaddleOCR...", flush=True)
    from paddleocr import PaddleOCR
    # Disable all document preprocessing pipelines:
    # - use_doc_orientation_classify=False  (no rotation ML model)
    # - use_doc_unwarping=False             (no UVDoc dewarping)
    # - use_textline_orientation=False      (no textline flip)
    # We handle orientation ourselves deterministically.
    # These flags prevent internal image transforms that shift box coordinates.
    _ocr = PaddleOCR(
        lang="en",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
    )
    _engine = "PP-OCRv5"
    print("[OCR] Ready (no internal transforms)", flush=True)
    return _ocr

# ── orientation ───────────────────────────────────────────────────────────────
def fix_exif(img):
    from PIL import Image
    try:
        exif = img._getexif() or {}
        v = exif.get(274, 1)
        if   v == 2: img = img.transpose(Image.FLIP_LEFT_RIGHT)
        elif v == 3: img = img.rotate(180, expand=True)
        elif v == 4: img = img.rotate(180, expand=True).transpose(Image.FLIP_LEFT_RIGHT)
        elif v == 5: img = img.rotate(90,  expand=True).transpose(Image.FLIP_LEFT_RIGHT)
        elif v == 6: img = img.rotate(-90, expand=True)
        elif v == 7: img = img.rotate(-90, expand=True).transpose(Image.FLIP_LEFT_RIGHT)
        elif v == 8: img = img.rotate(90,  expand=True)
    except Exception:
        pass
    return img.convert("RGB")

def pdf_page_rotation(pdf_path, page_index):
    try:
        try:
            from pypdf import PdfReader
        except ImportError:
            from PyPDF2 import PdfReader
        r = PdfReader(str(pdf_path))
        if page_index < len(r.pages):
            return int(r.pages[page_index].get("/Rotate", 0) or 0) % 360
    except Exception:
        pass
    return 0

def orient_pdf_page(img, pdf_path, page_index):
    """Fix PDF page orientation: /Rotate metadata + landscape heuristic."""
    rot = pdf_page_rotation(pdf_path, page_index)
    if rot == 90:  img = img.rotate(-90, expand=True)
    elif rot == 180: img = img.rotate(180, expand=True)
    elif rot == 270: img = img.rotate(90,  expand=True)
    # If still landscape after metadata fix, rotate to portrait
    w, h = img.size
    if w > h:
        print(f"[PDF] p{page_index+1} landscape {w}x{h} → portrait", flush=True)
        img = img.rotate(90, expand=True)
    return img.convert("RGB")

# ── image utils ───────────────────────────────────────────────────────────────
def pil_to_b64(img, fmt="PNG"):
    buf = io.BytesIO()
    img.convert("RGB").save(buf, fmt, optimize=False)
    return base64.b64encode(buf.getvalue()).decode()

def file_hash(path):
    st = Path(path).stat()
    return hashlib.md5(f"{path}_{st.st_size}_{st.st_mtime}".encode()).hexdigest()[:16]

def make_thumb(path):
    ck = "th_" + file_hash(path)
    cf = CACHE_DIR / f"{ck}.txt"
    if cf.exists(): return cf.read_text()
    try:
        from PIL import Image
        ext = Path(path).suffix.lower()
        if ext == ".pdf":
            pages, tmp = pdf_to_pngs(path, 72)
            img = orient_pdf_page(Image.open(pages[0]), path, 0)
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            img = fix_exif(Image.open(path))
        img.thumbnail((220, 300))
        b64 = pil_to_b64(img, "JPEG")
        cf.write_text(b64)
        return b64
    except Exception as e:
        print(f"[THUMB] {e}", flush=True)
        return None

def make_preview(path):
    ck = "pv_" + file_hash(path)
    cf = CACHE_DIR / f"{ck}.txt"
    df = CACHE_DIR / f"{ck}_dim.json"
    if cf.exists() and df.exists():
        dims = json.loads(df.read_text())
        return cf.read_text(), "image/jpeg", dims["w"], dims["h"]
    try:
        from PIL import Image
        ext = Path(path).suffix.lower()
        if ext == ".pdf":
            pages, tmp = pdf_to_pngs(path, 150)
            img = orient_pdf_page(Image.open(pages[0]), path, 0)
            shutil.rmtree(tmp, ignore_errors=True)
        else:
            img = fix_exif(Image.open(path))
        MAX = 1600
        w, h = img.size
        if max(w,h) > MAX:
            s = MAX/max(w,h)
            img = img.resize((int(w*s), int(h*s)), resample=1)
        w, h = img.size
        b64 = pil_to_b64(img, "JPEG")
        cf.write_text(b64)
        df.write_text(json.dumps({"w":w,"h":h}))
        return b64, "image/jpeg", w, h
    except Exception as e:
        print(f"[PREVIEW] {e}", flush=True)
        return None, None, 0, 0

# ── PDF ───────────────────────────────────────────────────────────────────────
def find_pdftoppm():
    if exe := shutil.which("pdftoppm"): return exe
    for p in [r"C:\Program Files\poppler\bin\pdftoppm.exe",
              r"C:\tools\poppler\bin\pdftoppm.exe"]:
        if Path(p).exists(): return p
    base = Path(os.environ.get("LOCALAPPDATA","")) / "Microsoft/WinGet/Packages"
    if base.exists():
        for m in base.rglob("pdftoppm.EXE"): return str(m)
    return None

def pdf_to_pngs(pdf_path, dpi=200):
    tmp = Path(tempfile.mkdtemp())
    exe = find_pdftoppm()
    if not exe:
        raise RuntimeError("pdftoppm not found. Run: winget install oschwartz10612.poppler")
    r = subprocess.run([exe, "-r", str(dpi), "-png", str(pdf_path), str(tmp/"p")],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"pdftoppm: {r.stderr.decode(errors='replace')}")
    pages = sorted(tmp.glob("p-*.png")) or sorted(tmp.glob("p*.png"))
    if not pages:
        raise RuntimeError("pdftoppm produced no pages")
    return pages, tmp

# ── OCR ───────────────────────────────────────────────────────────────────────
def run_ocr_on_image(ocr, pil_img):
    """
    Run PaddleOCR on a PIL image.
    Returns (words, w, h, b64_png).

    PaddleOCR predict() result structure (v3 inference API):
      result is a list of page results.
      Each page result has .boxes, .txts, .scores  (old API)
      OR accessed via res.json['res'] with rec_texts/rec_polys (new API)
      We try both and take whichever works.

    Boxes from PaddleOCR are PIXEL coordinates in the image passed to predict().
    We normalise them as x/W, y/H so frontend can scale to any display size.
    """
    import numpy as np
    img = pil_img.convert("RGB")
    W, H = img.size
    arr  = np.array(img)

    print(f"[OCR] predict() on {W}x{H}", flush=True)
    raw = ocr.predict(arr)

    words = []

    # The predict() API returns a generator — consume it
    for page in raw:
        # ── Try new v3 API: page.json ──────────────────────────────────────
        parsed = False
        try:
            data = page.json if hasattr(page, "json") else {}
            if isinstance(data, dict):
                inner = data.get("res", data)
                texts  = inner.get("rec_texts",  [])
                scores = inner.get("rec_scores", [])
                polys  = inner.get("rec_polys",  inner.get("dt_polys", []))
                if texts and polys:
                    for i, text in enumerate(texts):
                        text = str(text).strip()
                        if not text or i >= len(polys): continue
                        conf = float(scores[i]) if i < len(scores) else 1.0
                        pts  = polys[i]
                        xs   = [float(p[0]) for p in pts]
                        ys   = [float(p[1]) for p in pts]
                        words.append({
                            "text": text, "conf": round(conf,3),
                            "box": {
                                "x": round(min(xs)/W, 5),
                                "y": round(min(ys)/H, 5),
                                "w": round((max(xs)-min(xs))/W, 5),
                                "h": round((max(ys)-min(ys))/H, 5),
                            }
                        })
                    parsed = True
                    print(f"[OCR] v3 json API: {len(words)} words", flush=True)
        except Exception as e:
            print(f"[OCR] v3 json failed: {e}", flush=True)

        # ── Try legacy API: page is list of [[box], (text, score)] ─────────
        if not parsed:
            try:
                items = list(page) if hasattr(page, '__iter__') else []
                for item in items:
                    if not item: continue
                    box_pts, (text, conf) = item[0], item[1]
                    text = str(text).strip()
                    if not text: continue
                    xs = [float(p[0]) for p in box_pts]
                    ys = [float(p[1]) for p in box_pts]
                    words.append({
                        "text": text, "conf": round(float(conf),3),
                        "box": {
                            "x": round(min(xs)/W, 5),
                            "y": round(min(ys)/H, 5),
                            "w": round((max(xs)-min(xs))/W, 5),
                            "h": round((max(ys)-min(ys))/H, 5),
                        }
                    })
                if words:
                    parsed = True
                    print(f"[OCR] legacy API: {len(words)} words", flush=True)
            except Exception as e:
                print(f"[OCR] legacy API failed: {e}", flush=True)

    print(f"[OCR] total {len(words)} words from {W}x{H} image", flush=True)

    # Send the EXACT image OCR ran on as PNG (lossless) so box coords match display
    b64 = pil_to_b64(img, "PNG")
    return words, W, H, b64

# ── job ───────────────────────────────────────────────────────────────────────
def run_job(job_id, filepath):
    def log(pct, msg, status="running"):
        jobs[job_id].update({"status":status,"progress":pct,"message":msg})
        jobs[job_id]["log"].append({"t":round(time.time(),3),"pct":pct,"msg":msg})
        print(f"  [{pct:3d}%] {msg}", flush=True)

    tmp_dir = None
    try:
        from PIL import Image
        fp  = Path(filepath)
        is_pdf = fp.suffix.lower() == ".pdf"
        log(5, f"Loading: {fp.name}")

        if is_pdf:
            log(10, "Rasterizing PDF at 200 DPI...")
            page_paths, tmp_dir = pdf_to_pngs(fp, 200)
            pil_pages = []
            for i, pp in enumerate(page_paths):
                img = orient_pdf_page(Image.open(pp), fp, i)
                pil_pages.append(img)
            log(18, f"{len(pil_pages)} page(s) oriented")
        else:
            pil_pages = [fix_exif(Image.open(fp))]

        log(20, "Loading OCR engine...")
        ocr = load_ocr()
        log(26, f"Engine ready")

        all_pages   = []
        total_words = 0

        for i, pil_img in enumerate(pil_pages):
            pct = 30 + int(i / len(pil_pages) * 60)
            log(pct, f"Scanning page {i+1}/{len(pil_pages)}...")
            words, w, h, b64 = run_ocr_on_image(ocr, pil_img)
            total_words += len(words)
            all_pages.append({
                "page": i+1, "w": w, "h": h, "b64": b64, "ext": "png",
                "words": words,
                "text": " ".join(ww["text"] for ww in words),
                "count": len(words),
            })
            log(pct+8, f"Page {i+1}: {len(words)} words ({w}x{h}px)")

        conf_avg = round(
            sum(ww["conf"] for pg in all_pages for ww in pg["words"]) / max(1,total_words), 3
        )
        data = {
            "job_id": job_id, "filename": fp.name, "filepath": str(fp),
            "processed": datetime.now().isoformat(), "engine": _engine,
            "pages": len(all_pages), "words": total_words, "conf": conf_avg,
            "full_text": "\n\n".join(pg["text"] for pg in all_pages),
            "page_data": all_pages,
        }
        (RESULTS_DIR / f"{job_id}.json").write_text(
            json.dumps(data, ensure_ascii=False), encoding="utf-8"
        )
        jobs[job_id]["result"] = data
        log(100, f"Done — {total_words} words, {conf_avg:.0%} conf", "done")

    except Exception as e:
        import traceback; traceback.print_exc()
        jobs[job_id].update({"status":"error","error":str(e)})
        jobs[job_id]["log"].append({"t":round(time.time(),3),"pct":0,"msg":f"ERROR: {e}"})
    finally:
        if tmp_dir: shutil.rmtree(tmp_dir, ignore_errors=True)

# ── routes ────────────────────────────────────────────────────────────────────
@app.route("/api/ping")
def api_ping():
    return jsonify({"ok":True,"engine":_engine})

@app.route("/api/preview", methods=["GET","POST"])
def api_preview():
    if request.method=="POST":
        path=(request.get_json(force=True,silent=True) or {}).get("path","").strip()
    else:
        path=request.args.get("path","").strip()
    if not path or not Path(path).exists():
        return jsonify({"error":f"Not found: {path}"}), 404
    b64,mime,w,h=make_preview(path)
    if not b64: return jsonify({"error":"Preview failed"}), 500
    return jsonify({"b64":b64,"mime":mime,"w":w,"h":h})

@app.route("/api/scan", methods=["POST"])
def api_scan():
    body=request.get_json(silent=True,force=True) or {}
    path=body.get("path","").strip()
    if not path: return jsonify({"error":"No path"}), 400
    if not Path(path).exists(): return jsonify({"error":f"Not found: {path}"}), 400
    jid=str(uuid.uuid4())
    jobs[jid]={"status":"queued","progress":0,"message":"Queued",
               "log":[],"result":None,"error":None,"filename":Path(path).name}
    threading.Thread(target=run_job,args=(jid,path),daemon=True).start()
    return jsonify({"job_id":jid})

@app.route("/api/job/<jid>")
def api_job(jid):
    if jid not in jobs: return jsonify({"error":"not found"}), 404
    return jsonify({k:v for k,v in jobs[jid].items() if k!="result"})

@app.route("/api/result/<jid>")
def api_result(jid):
    if jid in jobs and jobs[jid].get("result"):
        return jsonify(jobs[jid]["result"])
    rf=RESULTS_DIR/f"{jid}.json"
    if rf.exists(): return jsonify(json.loads(rf.read_text(encoding="utf-8")))
    return jsonify({"error":"not found"}), 404

@app.route("/api/browse")
def api_browse():
    path=request.args.get("path","").strip()
    folder=Path(path) if path else Path(".")
    if not folder.exists(): return jsonify({"error":f"Not found: {folder}"}), 404
    EXTS={".pdf",".jpg",".jpeg",".png",".tiff",".tif",".bmp",".webp"}
    items=[]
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

@app.route("/api/thumb", methods=["GET","POST"])
def api_thumb():
    if request.method=="POST":
        path=(request.get_json(force=True,silent=True) or {}).get("path","").strip()
    else:
        path=request.args.get("path","").strip()
    if not path or not Path(path).exists():
        return jsonify({"error":"not found"}), 404
    b64=make_thumb(path)
    return (jsonify({"b64":b64}),200) if b64 else (jsonify({"error":"failed"}),500)

@app.route("/api/history")
def api_history():
    out=[]
    for rf in sorted(RESULTS_DIR.glob("*.json"),key=lambda x:x.stat().st_mtime,reverse=True):
        try:
            d=json.loads(rf.read_text(encoding="utf-8"))
            out.append({k:d[k] for k in ("job_id","filename","processed","pages","words","conf","engine") if k in d})
        except Exception:
            pass
    return jsonify(out)

@app.route("/")
def root():
    return send_from_directory(str(STUDIO_DIR),"index.html")

if __name__=="__main__":
    import sys
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("OCR_PORT", 9876))
    print(f"\n  OCR Visual Studio → http://localhost:{port}\n",flush=True)
    app.run(host="127.0.0.1",port=port,debug=False,threaded=True)
