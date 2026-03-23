<#
.SYNOPSIS
    Downloads pre-built Poppler for Windows and places it in build/poppler/
    so it gets bundled into the installer via extraResource.

.USAGE
    powershell -ExecutionPolicy Bypass -File scripts/download-poppler.ps1
#>

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BuildDir    = Join-Path $ProjectRoot "build"
$PopplerDir  = Join-Path $BuildDir "poppler"
$TempZip     = Join-Path $env:TEMP "poppler-windows.zip"

# Latest stable Poppler for Windows from github.com/oschwartz10612/poppler-windows
$PopplerUrl  = "https://github.com/oschwartz10612/poppler-windows/releases/download/v24.07.0-0/Release-24.07.0-0.zip"

if (Test-Path "$PopplerDir\bin\pdftoppm.exe") {
    Write-Host "[OK] Poppler already present at build/poppler/" -ForegroundColor Green
    exit 0
}

Write-Host "Downloading Poppler for Windows..." -ForegroundColor Yellow
Invoke-WebRequest -Uri $PopplerUrl -OutFile $TempZip -UseBasicParsing

Write-Host "Extracting..." -ForegroundColor Yellow
$TempExtract = Join-Path $env:TEMP "poppler-extract"
Expand-Archive -Path $TempZip -DestinationPath $TempExtract -Force

# Find the bin folder inside the extracted archive
$BinFolder = Get-ChildItem -Path $TempExtract -Recurse -Filter "pdftoppm.exe" | Select-Object -First 1 -ExpandProperty DirectoryName

if (-not $BinFolder) {
    Write-Host "[ERROR] Could not find pdftoppm.exe in extracted archive" -ForegroundColor Red
    exit 1
}

$SourceRoot = Split-Path -Parent $BinFolder

New-Item -ItemType Directory -Force -Path $PopplerDir | Out-Null
Copy-Item "$SourceRoot\*" $PopplerDir -Recurse -Force

# Clean up
Remove-Item $TempZip -Force -ErrorAction SilentlyContinue
Remove-Item $TempExtract -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "[OK] Poppler installed to build/poppler/" -ForegroundColor Green
Write-Host "     pdftoppm: $PopplerDir\bin\pdftoppm.exe" -ForegroundColor Gray
