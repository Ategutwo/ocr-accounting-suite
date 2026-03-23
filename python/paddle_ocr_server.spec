# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for paddle_ocr_server.py
# Note: PaddleOCR + Paddle are large — this exe will be ~800MB+
# Models are downloaded at first launch and cached in AppData

import sys
from pathlib import Path

block_cipher = None

# Collect all PaddleOCR data files (model configs, etc.)
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs
paddle_datas = collect_data_files('paddleocr')
paddle_datas += collect_data_files('paddle')

a = Analysis(
    ['paddle_ocr_server.py'],
    pathex=[str(Path('.').absolute())],
    binaries=collect_dynamic_libs('paddle'),
    datas=paddle_datas,
    hiddenimports=[
        'flask', 'flask_cors', 'werkzeug',
        'paddleocr', 'paddleocr.paddleocr',
        'paddle', 'paddle.fluid',
        'PIL', 'PIL.Image',
        'numpy', 'cv2',
        'shapely', 'skimage',
        'lmdb', 'rapidfuzz',
        'imghdr',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['tkinter', 'matplotlib'],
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
    name='paddle_ocr_server',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=['paddle*.dll', '*mkl*.dll'],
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
