# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
from PyInstaller.utils.hooks import collect_all

crypto_datas, crypto_binaries, crypto_hiddenimports = collect_all('cryptography')
webview_datas, webview_binaries, webview_hiddenimports = collect_all('webview')
mac_icon = 'app.icns' if Path('desktop/app.icns').exists() or Path('app.icns').exists() else None

a = Analysis(
    ['server.py'],
    pathex=[],
    binaries=crypto_binaries + webview_binaries,
    datas=[('../dist', 'dist'), ('tls.py', '.'), ('dpapi.py', '.'), ('app.ico', '.')] + crypto_datas + webview_datas,
    hiddenimports=crypto_hiddenimports + webview_hiddenimports + ['tls', 'dpapi', 'pystray', 'PIL', 'PIL.Image'],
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
    [],
    exclude_binaries=True,
    name='RealAssetBilling',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name='RealAssetBilling',
)

app = BUNDLE(
    coll,
    name='RealAsset Billing.app',
    icon=mac_icon,
    bundle_identifier='com.example.realassetbilling',
    info_plist={
        'CFBundleName': 'RealAsset Billing',
        'CFBundleDisplayName': 'RealAsset Billing',
        'CFBundleShortVersionString': '1.0.0',
        'CFBundleVersion': '1.0.0',
        'NSHighResolutionCapable': True,
        'LSUIElement': False,
        'NSLocalNetworkUsageDescription': 'RealAsset Billing uses your local Wi-Fi network to host the billing PWA and sync invoices with your iPhone or iPad.',
        'NSBonjourServices': ['_https._tcp', '_http._tcp'],
    },
)
