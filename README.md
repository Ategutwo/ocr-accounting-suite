# OCR Accounting Suite

AI-powered OCR document processing for Kenyan accounting firms.
Batch-process invoices, receipts, and financial documents — extract structured data directly into Excel.

---

## Features

- **Batch OCR** — process folders of PDFs, JPGs, PNGs, TIFFs in one run
- **AI Extraction** — OpenRouter, DeepSeek, Gemini, Anthropic Claude, or local Ollama
- **Custom Fields** — define your own fields, extracted by AI or filled manually
- **Click-to-Fill** — click any OCR word to fill the active form field
- **Excel Export** — formatted output with totals, ready for QuickBooks import
- **Auto-Updater** — checks GitHub Releases on launch, updates silently
- **Self-Contained** — no Python or Poppler required on client machines

---

## For End Users (Installing)

1. Go to **[Releases](../../releases)** and download `OCRAccountingSuite-Setup.exe`
2. Run the installer — click through the wizard
3. The app appears in your Start Menu and Desktop
4. Future updates install automatically in the background

---

## For Developers (Local Setup)

### Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Node.js | 20+ | https://nodejs.org |
| Python | 3.11+ | https://python.org |
| Git | any | https://git-scm.com |
| Poppler | any | Only needed for dev PDF support |

### First-time setup

```powershell
# 1. Clone the repo
git clone https://github.com/GITHUB_USERNAME/ocr-accounting-suite.git
cd ocr-accounting-suite

# 2. Install Node dependencies
npm install

# 3. Install Python dependencies
pip install flask flask-cors paddlepaddle paddleocr pillow numpy pypdf openpyxl anthropic pyinstaller

# 4. Install Poppler (for PDF support in dev)
winget install oschwartz10612.poppler

# 5. Start the app
npm start
```

### Running in development

```powershell
npm start
```

This starts Electron with Vite HMR and launches both Python servers automatically.

### Building the installer locally

```powershell
# Step 1: Download Poppler into build/poppler/
powershell -ExecutionPolicy Bypass -File scripts/download-poppler.ps1

# Step 2: Bundle Python servers with PyInstaller
powershell -ExecutionPolicy Bypass -File scripts/build-python.ps1

# Step 3: Build the Electron installer
npm run make
```

The installer will be at `out/make/squirrel.windows/x64/OCRAccountingSuite-Setup.exe`

---

## Releasing a New Version

```powershell
# 1. Update version in package.json
# 2. Add release notes to CHANGELOG.md
# 3. Commit
git add .
git commit -m "chore: release v1.1.0"

# 4. Tag — this triggers the GitHub Actions build pipeline
git tag v1.1.0
git push origin main --tags
```

GitHub Actions will automatically:
- Install Python dependencies
- Bundle both servers with PyInstaller
- Download and bundle Poppler
- Build the Windows installer
- Create a GitHub Release with `.exe` and `.msi` attached
- Existing installs will detect the update on next launch

### Version naming

| Tag | Meaning | Auto-update channel |
|-----|---------|---------------------|
| `v1.2.0` | Stable release | All users |
| `v1.2.0-beta.1` | Beta release | Marked as pre-release on GitHub |
| `v1.2.0-alpha.1` | Alpha / internal | Marked as pre-release on GitHub |

---

## Project Structure

```
ocr-accounting-suite/
├── .github/
│   └── workflows/
│       └── release.yml          # CI/CD pipeline
├── build/
│   ├── icon.ico                 # App icon (Windows)
│   ├── icon.png                 # App icon (general)
│   ├── installer-loading.gif    # Installer splash animation
│   └── poppler/                 # Bundled Poppler (gitignored, downloaded by script)
├── python/
│   ├── batch_server.py          # Batch OCR + AI extraction server (port 9877)
│   ├── paddle_ocr_server.py     # PaddleOCR server (port 9876)
│   ├── batch_server.spec        # PyInstaller spec
│   └── paddle_ocr_server.spec   # PyInstaller spec
├── scripts/
│   ├── build-python.ps1         # Bundles Python servers with PyInstaller
│   └── download-poppler.ps1     # Downloads Poppler for Windows
├── src/
│   ├── main/
│   │   ├── main.ts              # Electron main process
│   │   └── preload.ts           # Electron preload / IPC bridge
│   └── renderer/                # React app
│       ├── components/
│       ├── pages/
│       ├── lib/
│       └── types/
├── CHANGELOG.md
├── package.json
└── README.md
```

---

## Configuration

### AI Providers

Go to **Settings → AI Extraction** to configure providers.
Keys are saved to `python/key.env` (never committed — in `.gitignore`).

| Provider | Cost | Best for |
|----------|------|----------|
| DeepSeek | Very cheap (~$0.001/doc) | General extraction |
| OpenRouter | Pay per model | Access to GPT-4o, Claude, Llama |
| Gemini | Free tier available | Low volume |
| Anthropic | Moderate | High accuracy |
| Ollama | Free (local) | Privacy-sensitive firms |

### Environment variables

You can override settings via environment variables or `python/key.env`:

```env
ACTIVE_BACKEND=deepseek
DEEPSEEK_API_KEY=sk-...
DEEPSEEK_MODEL=deepseek-chat

OPENROUTER_API_KEY=sk-or-v1-...
LOCAL_LLM_MODEL=deepseek/deepseek-chat

GEMINI_API_KEY=AIza...
ANTHROPIC_API_KEY=sk-ant-...

LOCAL_LLM_URL=http://localhost:11434
```

---

## Before first release: checklist

- [ ] Replace `GITHUB_USERNAME` in `package.json` and `README.md` with your actual GitHub username
- [ ] Replace `ocr-accounting-suite` with your actual repo name if different
- [ ] Add `build/icon.ico` (256×256 Windows icon)
- [ ] Add `build/icon.png` (512×512 PNG icon)
- [ ] Add `build/installer-loading.gif` (164×314 animated GIF for installer)
- [ ] Create the GitHub repo and push
- [ ] Add `GITHUB_TOKEN` is automatically available — no extra secrets needed for public repos
