# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for batch_server.py
# Run: pyinstaller batch_server.spec

import sys
from pathlib import Path

block_cipher = None

a = Analysis(
    ['batch_server.py'],
    pathex=[str(Path('.').absolute())],
    binaries=[],
    datas=[],
    hiddenimports=[
        'flask', 'flask_cors', 'werkzeug',
        'openpyxl', 'openpyxl.styles', 'openpyxl.utils',
        'PIL', 'PIL.Image', 'PIL.ExifTags',
        'pypdf',
        'numpy',
        'json', 'uuid', 'threading', 'hashlib',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['paddleocr', 'paddle', 'cv2', 'matplotlib', 'tkinter'],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='batch_server',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=None,
    onefile=True,
)
