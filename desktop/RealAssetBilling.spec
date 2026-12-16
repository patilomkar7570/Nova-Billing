# -*- mode: python ; coding: utf-8 -*-
import os
import sys
from PyInstaller.utils.hooks import collect_all

crypto_datas, crypto_binaries, crypto_hiddenimports = collect_all('cryptography')
py_dir = os.path.dirname(sys.executable)
extra_binaries = []
for rel in ['python3.dll', os.path.join('abi3t-compat', 'python3t.dll')]:
    candidate = os.path.join(py_dir, rel)
    if os.path.exists(candidate):
        extra_binaries.append((candidate, '.'))

a = Analysis(
    ['server.py'],
    pathex=[],
    binaries=crypto_binaries + extra_binaries,
    datas=[('../dist', 'dist'), ('tls.py', '.'), ('dpapi.py', '.'), ('app.ico', '.')] + crypto_datas,
    hiddenimports=crypto_hiddenimports + ['tls', 'dpapi', 'pystray', 'pystray._win32', 'PIL', 'PIL.Image'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='RealAssetBilling',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['app.ico'],
)
