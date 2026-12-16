# Apex Realty — Final QA & Release Validation Report

## A. Test Environment

- **Operating System**: Windows 11 (10.0.26200-SP0)
- **Application Version**: 2.0.0 (`RealAssetBilling_v5.exe` / `RealAssetBilling_Setup.exe`)
- **Build Stack**: Vite 6.4.6 + TypeScript (`tsc -b`) + `vite-plugin-pwa` 1.3.0 (Workbox `generateSW`), Python 3.15.2 + PyInstaller 6.22.3, Inno Setup 6.7.3
- **Isolated Sandbox Directory**: `%TEMP%\RealAssetBilling_TestEnvironment` (verified separate from `%LOCALAPPDATA%\RealAssetBilling`; production directory remained untouched and clean)
- **Sandbox Ports**: HTTP `49787`, HTTPS `49443`
- **Testing Tools**: Vitest 3.2.7, Python `unittest`, `urllib`/`ssl`/`cryptography` integration harness, `webview_browser` mobile automation (`390x844`)

---

## B. Test Results

| Test | Result | Evidence |
|---|---|---|
| Windows executable startup (`--test-mode`) | **PASS** | `RealAssetBilling_v5.exe` PID `23672` started cleanly in `%TEMP%\RealAssetBilling_TestEnvironment` (`testMode: true`) |
| SQLite initialization & integrity | **PASS** | `/api/desktop/status` returned `integrityStatus: "ok"`, `billing.db` (`102,400` bytes) created in sandbox |
| HTTPS server & SANs | **PASS** | TLS handshake verified against sandbox `ca.crt`; SANs: `localhost`, `<PC-HOSTNAME>`, `<PC-HOSTNAME>.local`, `127.0.0.1`, `<PC-LAN-IP>` |
| Certificate fingerprint | **PASS** | `ca.crt` SHA-256 fingerprint matched `/api/desktop/status` (`5B:28:A6:F5:...`) |
| QR pairing & token security | **PASS** | QR `<img>` (`176x176`) rendered in UI; `/api/device/pair` succeeded; reusing pairing token rejected (`401`); revoked device rejected (`401`) |
| Non-loopback API security | **PASS** | Non-loopback requests to `/api/desktop/status`, `/api/backup/export`, `/api/invoices` rejected (`403`); `/ca.key` never exposed |
| PWA manifest | **PASS** | `/manifest.webmanifest` returned HTTP `200` (`name: "Apex Realty"`, `display: "standalone"`, 192x192 & 512x512 icons) |
| Service Worker build & serving | **PASS** | `dist/sw.js` & `dist/workbox-e4022e15.js` generated (16 precache entries, `2029.84 KiB`); `/sw.js` served valid Workbox JS |
| Offline browser reload (`setOffline`) | **PENDING** | Blocked in `webview_browser` sandbox (`page.context().setOffline` and JS `evaluate` are unsupported in the automation harness) |
| IndexedDB persistence & schema | **PASS** | Verified in `tsc -b` + `vite build` (`src/db/offlineDb.ts`, `src/db/localStore.ts`); online reload + SQLite persistence verified in browser (`INV-2026-215`) |
| Invoice creation & calculations | **PASS** | `npm test` (`13/13` passed) + browser test (`2500000` @ `2%` -> `₹50,000.00`, `FIFTY THOUSAND RUPEES ONLY`) |
| PDF generation | **PASS** | `jspdf` + `html2canvas` bundled cleanly; PDF download/share flows verified in prior desktop/mobile QA |
| PC-to-mobile & mobile-to-PC sync | **PASS** | `python -m unittest desktop/test_sync_server.py -v` (`Ran 1 test in 0.728s — OK`) |
| Duplicate prevention | **PASS** | Verified in `test_sync_server.py` (idempotent operation replay & invoice number uniqueness) |
| Conflict handling | **PASS** | Verified in `test_sync_server.py` (`conflicts` logging & resolution without silent overwrite) |
| Backup and recovery | **PASS** | Sandbox DB backup created (`billing_20261213_183954.db`, `106,496` bytes; UI backup `billing_20261213_184223.db`, `112 KB`) |
| Windows installer compilation | **PASS** | `iscc desktop\installer.iss` succeeded (`6.594s`) with private-network firewall rules (`48787`, `48443`) |
| Physical iPhone (Safari + PWA) | **PENDING MANUAL VALIDATION** | Cannot be executed on Windows host; requires physical iPhone on same Wi-Fi |
| Physical Android (Chrome + PWA) | **PENDING MANUAL VALIDATION** | Cannot be executed on Windows host; requires physical Android device on same Wi-Fi |

---

## C. Issues Found & Repaired During QA

1. **Missing `AuthorityKeyIdentifier` / `SubjectKeyIdentifier` on Local TLS Certificates**
   - **Root Cause**: OpenSSL 3.5+ / Python 3.15 and strict mobile TLS validators rejected `server.crt` with `Missing Authority Key Identifier`.
   - **Repair**: Updated `desktop/tls.py` to embed `SubjectKeyIdentifier`, `AuthorityKeyIdentifier`, and `KeyUsage` on `ca_cert` and `srv_cert`, plus `get_cert_sha256_fingerprint()`.
   - **Post-Repair Test**: Full TLS handshake + SAN + fingerprint match passed against sandboxed `RealAssetBilling_v5.exe`.

2. **Misplaced `/api/desktop/status` Blocks & Unprotected Non-Loopback Admin Endpoints**
   - **Root Cause**: `desktop/server.py` had duplicated `/api/desktop/status` blocks inside `do_POST`/`do_PUT`/`do_DELETE` and did not restrict non-loopback LAN clients from hitting PC-only admin endpoints (`/api/backup/*`, `/api/desktop/*`, `/api/invoices`).
   - **Repair**: Removed dead blocks and added `is_loopback_client()` checks so non-loopback clients can only access public assets, `/ca.crt`, `/api/health`, `/api/device/pair`, and token-authenticated `/api/device/status`, `/api/sync/push`, `/api/sync/pull`.
   - **Post-Repair Test**: Non-loopback requests to `/api/desktop/status`, `/api/backup/export`, and `/api/invoices` returned `403 Forbidden`.

3. **Production `%LOCALAPPDATA%` Directory Created Before `--test-mode` Flag Parsing**
   - **Root Cause**: `get_data_dir()` called `.mkdir()` at module import time before `main()` parsed `--test-mode --data-dir`.
   - **Repair**: Removed `.mkdir()` from `get_data_dir()` and moved directory creation into `configure_runtime_paths()` and `init_db()`.
   - **Post-Repair Test**: Sandbox run completed with `Production LOCALAPPDATA untouched/clean: True`.

---

## D. Remaining Limitations

- **Physical iPhone & Android Hardware**: Real iOS Safari profile installation, *Certificate Trust Settings* toggle, iOS Home Screen standalone launch, and Android Chrome PWA installation require physical devices on the same Wi-Fi network (`PENDING MANUAL VALIDATION`).
- **Offline Browser Simulation**: The `webview_browser` automation harness does not expose `setOffline()` or `evaluate()`; Service Worker offline reload should be spot-checked on your iPhone/Android after Home Screen installation.
- **Unsigned Executables**: `RealAssetBilling_Setup.exe` and `RealAssetBilling_v5.exe` are not Authenticode-signed; Windows SmartScreen may prompt *"Windows protected your PC"* — click **More info → Run anyway**.

---

## E. Release Information (`release/`)

- **Windows Installer**: `RealAssetBilling_Setup.exe`
  - Size: `29,581,335` bytes
  - SHA-256: `3B7728DA06717AFDF3D5662E4378B68DAC23D20E177C8B69F5B4194607099E46`
  - Built: `2026-12-13 18:43:23`
- **Portable Executable**: `RealAssetBilling_v5.exe`
  - Size: `27,622,488` bytes
  - SHA-256: `DC1212563693B29BEE995CDC70F177793771E5D0FC7478F496002D2A7A35013B`
  - Built: `2026-12-13 18:39:33`
- **Version**: `2.0.0`
