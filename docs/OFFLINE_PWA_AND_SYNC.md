# Apex Realty — Offline-First Mobile PWA & Sync Guide

## 1. Architecture Overview

- **Primary PC (`RealAssetBilling_v5.exe`)**:
  - Hosts the local SQLite database at `%LOCALAPPDATA%\RealAssetBilling\billing.db`.
  - Runs local HTTP (`0.0.0.0:48787`) and local HTTPS (`0.0.0.0:48443`) using a locally generated Root CA (`%LOCALAPPDATA%\RealAssetBilling\certs\ca.crt`).
  - Acts as the central authority for device pairing, invoice number range reservations, two-way sync, conflict logging, and database backups.
- **Mobile PWA (iOS & Android)**:
  - Stores all business records locally in **IndexedDB** (`RealAssetBillingOfflineDB` via Dexie.js): invoices, customers, payments, templates, conflicts, and a persistent sync queue.
  - Works **100% offline** (Airplane Mode, PC powered off, no Wi-Fi/mobile data) including invoice creation, customer registration, payment recording, and A4 PDF generation/sharing.

---

## 2. Installing on iPhone & Android (Local HTTPS + PWA)

Service Workers and persistent IndexedDB require a trusted HTTPS context:

1. Start `RealAssetBilling_v5.exe` on your PC.
2. Open **Template & Settings → Devices & Sync** on the PC and click **Add Device (QR Code)**.
3. On your phone (connected to the same Wi-Fi), download the Root CA certificate from the shown `http://<PC-IP>:48787/ca.crt` link:
   - **iPhone / iPad**: Tap Allow → open **Settings → Profile Downloaded → Install** → then **Settings → General → About → Certificate Trust Settings** and enable full trust for *Apex Realty Local Root CA*.
   - **Android**: Download `RealAssetBillingCA.crt` → **Settings → Security → Encryption & credentials → Install a certificate → CA certificate**.
4. Open the PC's `https://<PC-IP>:48443/` URL on your phone:
   - **iOS Safari**: Tap **Share → Add to Home Screen**.
   - **Android Chrome**: Tap **Menu (⋮) → Install app / Add to Home screen**.

---

## 3. Device Pairing & Two-Way Synchronisation

1. In the installed mobile PWA, open **Settings → Devices & Sync → Connect to Primary PC**.
2. Paste the scanned QR JSON (or enter the PC's `https://` URL and the 10-minute **Pairing Token**).
3. The PC issues a unique `deviceToken` (stored as SHA-256 hash in `devices`) and reserves a collision-free **100-number invoice range** for that phone.
4. **Offline Invoice Numbering**:
   - Mobile uses its PC-reserved number range when offline.
   - If the reserved range is exhausted offline, mobile assigns a device-scoped draft ID (`DRAFT-<DEV>-NNN`) and upgrades it to the next official sequential `INV-YYYY-NNN` upon syncing to the PC.
5. **Conflict Resolution**:
   - Locked/issued invoices and concurrent edits across devices are never silently overwritten; they are logged in `conflicts` so you can choose **Keep PC Version**, **Keep Mobile Version**, or **Save Both (Create Copy)**.
   - Payment records are immutable and deduplicated by UUID.

---

## 4. Backup & Recovery

- **PC Database Backup**: In **Template & Settings → Devices & Sync**, click **Create DB Backup** to save a timestamped SQLite snapshot in `%LOCALAPPDATA%\RealAssetBilling\backups\billing_YYYYMMDD_HHMMSS.db`, or use **Export JSON Backup** / **Restore JSON**.
- **Mobile Backup**: In **Settings → Devices & Sync**, use **Export Backup** to save all local IndexedDB records (including any unsynchronised pending records) as a JSON file.
