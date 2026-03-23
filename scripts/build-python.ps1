<#
.SYNOPSIS
    Bundles both Python servers into standalone .exe files using PyInstaller.
    Run this from the project root before `npm run make`.

.USAGE
    powershell -ExecutionPolicy Bypass -File scripts/build-python.ps1
#>

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PythonDir   = Join-Path $ProjectRoot "python"
$OutputDir   = Join-Path $PythonDir "dist"

Write-Host ""
Write-Host "=======================================" -ForegroundColor Cyan
Write-Host "  OCR Accounting Suite - Python Build  " -ForegroundColor Cyan
Write-Host "=======================================" -ForegroundColor Cyan
Write-Host ""

# Check PyInstaller is installed
try {
    python -m PyInstaller --version | Out-Null
    Write-Host "[OK] PyInstaller found" -ForegroundColor Green
} catch {
    Write-Host "[ERROR] PyInstaller not found. Run: pip install pyinstaller" -ForegroundColor Red
    exit 1
}

Set-Location $PythonDir

# Build batch_server
Write-Host ""
Write-Host "Building batch_server.exe..." -ForegroundColor Yellow
python -m PyInstaller batch_server.spec --clean --noconfirm
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] batch_server build failed" -ForegroundColor Red
    exit 1
}
Write-Host "[OK] batch_server.exe built" -ForegroundColor Green

# Build paddle_ocr_server
Write-Host ""
Write-Host "Building paddle_ocr_server.exe (this takes several minutes)..." -ForegroundColor Yellow
python -m PyInstaller paddle_ocr_server.spec --clean --noconfirm
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] paddle_ocr_server build failed" -ForegroundColor Red
    exit 1
}
Write-Host "[OK] paddle_ocr_server.exe built" -ForegroundColor Green

# Copy exes to python/ root so Electron picks them up via extraResource
Write-Host ""
Write-Host "Copying executables to python/..." -ForegroundColor Yellow
Copy-Item "$OutputDir/batch_server/batch_server.exe"             "$PythonDir/batch_server.exe"         -Force
Copy-Item "$OutputDir/paddle_ocr_server/paddle_ocr_server.exe"   "$PythonDir/paddle_ocr_server.exe"    -Force

Write-Host ""
Write-Host "=======================================" -ForegroundColor Green
Write-Host "  Python build complete!               " -ForegroundColor Green
Write-Host "  Now run: npm run make                " -ForegroundColor Green
Write-Host "=======================================" -ForegroundColor Green
