# Build Assets

Place the following files in this directory before building:

## Required

| File | Size | Format | Notes |
|------|------|--------|-------|
| `icon.ico` | 256×256 | Windows ICO | Multi-size ICO recommended (16,32,48,64,128,256px). Use https://convertico.com |
| `icon.png` | 512×512 | PNG | Used by Electron packager |
| `installer-loading.gif` | 164×314 | Animated GIF | Shown during Squirrel install. Can be static. |

## Auto-downloaded (not committed)

| Directory | Contents | How to get |
|-----------|----------|------------|
| `poppler/` | Poppler for Windows binaries | Run `scripts/download-poppler.ps1` |

## Quick icon generation

If you don't have a custom icon yet, you can generate a placeholder:

```powershell
# Using ImageMagick (if installed)
magick -size 256x256 xc:#06080c -fill "#00d4ff" -draw "text 60,150 'OCR'" build/icon.png
magick build/icon.png build/icon.ico
```

Or use any online PNG→ICO converter and place the result here.
