#!/usr/bin/env bash
set -euo pipefail

# Build frontend + macOS .app + .dmg installer (must be run on macOS)
npm install
npm run build

python3 -m pip install --upgrade pip
python3 -m pip install pyinstaller pywebview cryptography pystray pillow

python3 -c "from PIL import Image; Image.open('desktop/app.ico').save('desktop/app.icns', format='ICNS')"

pyinstaller --distpath release_mac --workpath desktop/build_mac --noconfirm desktop/RealAssetBilling_mac.spec

mkdir -p release dmg_stage
ls -la release_mac
cp -R release_mac/*.app dmg_stage/
ln -s /Applications dmg_stage/Applications
hdiutil create -volname "RealAsset Billing" \
  -srcfolder dmg_stage \
  -ov -format UDZO \
  "release/RealAssetBilling-Mac-Universal.dmg"

rm -rf desktop/build_mac release_mac dmg_stage
echo "Created release/RealAssetBilling-Mac-Universal.dmg"
