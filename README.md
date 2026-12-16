# Nova-Billing

**Nova-Billing** is an offline-first desktop and LAN mobile billing & invoice application built with React, TypeScript, Vite, and a local Python HTTPS/SQLite desktop server.

## Download Installers

Grab the latest pre-built installers from [**GitHub Releases**](https://github.com/patilomkar7570/Nova-Billing/releases/latest):
- **macOS (Universal — Intel & Apple Silicon via Rosetta 2):** `NovaBilling-Mac-Universal.dmg`
- **Windows (64-bit Installer):** `NovaBilling_Setup.exe`

---

## Key Features

- **Offline-First Invoicing:** Create, edit, lock, search, and manage invoices with automatic GST/discount/currency calculations and amount-in-words formatting.
- **Customizable Invoice Template Editor:** Live WYSIWYG invoice preview with custom colors, fonts, logos, signatures, payment/bank fields, and custom sections.
- **Excel / CSV Template Import & Export:** Upload an `.xlsx` or `.csv` spreadsheet in **Settings → Template Editor** to populate your editable invoice template, or export the current template as a sample CSV.
- **PDF Export & Print:** Generate A4 PDFs client-side (`html2canvas-pro` + `jsPDF`) and save or print directly from the desktop app or browser.
- **Self-Hosted LAN Mobile Sync (PWA):** Pair phones/tablets via QR code over local Wi-Fi using an automatically generated local Root CA (`ca.crt`), HTTPS server, and `.local` mDNS fallback.
- **Cross-Platform Desktop Packaging:** Builds native installers for **Windows** (`.exe` via PyInstaller + Inno Setup) and **macOS Universal** (`.dmg` via PyInstaller + `hdiutil` on GitHub Actions, supporting Intel and Apple Silicon via Rosetta 2).

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 22+
- Python 3.12+

### 1. Install Dependencies
```bash
npm install
python -m pip install pyinstaller pywebview cryptography pystray pillow
```

### 2. Run Tests & Build
```bash
npm test
npm run build
python -m unittest desktop/test_sync_server.py -v
```

### 3. Run the Desktop App
```bash
# Headless local server (open http://127.0.0.1:48787 in a browser)
python desktop/server.py --headless --http-port 48787

# Or launch with native desktop window
python desktop/server.py
```

---

## Building for macOS (from GitHub Actions)

GitHub Actions (`.github/workflows/build-mac.yml`) automatically runs on every push to `main`:
1. Installs Node & Python dependencies and runs `npm test` + `desktop/test_sync_server.py`.
2. Builds the React frontend (`npm run build`) and packages `Nova-Billing.app` into `release/NovaBilling-Mac-Universal.dmg`.
3. Mounts the `.dmg` on macOS, runs headless API/TLS smoke tests + a GUI launch check, and uploads the `.dmg` artifact.

### First-Time Launch on macOS
Because the community `.dmg` is not signed with a paid Apple Developer ID:
1. Open the `.dmg` and drag **Nova-Billing** into **Applications**.
2. **Right-click → Open** on first launch to bypass the macOS Gatekeeper warning.
3. Click **Allow** when macOS asks for **Local Network** access (required for LAN mobile sync).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite, Dexie (IndexedDB), `read-excel-file`, `jsPDF`, `html2canvas-pro`, `qrcode`
- **Desktop Backend:** Python 3, `pywebview`, SQLite, `cryptography`, `pystray`, PyInstaller
- **Testing & CI:** Vitest, Python `unittest`, GitHub Actions (`macos-15-intel`)
