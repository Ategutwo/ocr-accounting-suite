# Changelog

All notable changes to OCR Accounting Suite will be documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [1.0.0] - 2025-03-23

### Added
- Batch OCR processing for Supplier Invoices, Receipts, Credit Notes and more
- AI-powered field extraction via OpenRouter, DeepSeek, Gemini, Anthropic Claude, or local Ollama
- TOON-encoded prompt format for efficient token usage
- Custom fields — define your own fields (AI-extracted or manual) per batch or globally
- Click-to-fill — click any OCR word to fill the active form field
- Right-click any word to copy it directly
- Inline file rename during review
- Excel export with auto-formatting, totals row, and alternating row colours
- Persistent batch history with re-review capability
- Auto-updater — checks GitHub Releases on launch, installs silently on quit
- Bundled Python servers — no Python installation required by end users
- Bundled Poppler — PDF support out of the box
- Settings: AI provider configuration, model selection, connection testing
- Settings: Custom field management with AI-extract toggle

---

## How to release a new version

```bash
# 1. Update version in package.json
# 2. Add a new section to this CHANGELOG
# 3. Commit everything
git add .
git commit -m "chore: release v1.1.0"

# 4. Tag and push — this triggers the GitHub Actions build
git tag v1.1.0
git push origin main --tags
```

The CI pipeline will:
- Bundle both Python servers with PyInstaller
- Bundle Poppler for Windows
- Build the Squirrel Windows installer (.exe + .msi)
- Create a GitHub Release with the installers attached
- Existing installs will auto-update on next launch
