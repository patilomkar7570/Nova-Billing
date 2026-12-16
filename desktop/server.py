import argparse
import base64
import datetime
import hashlib
import hmac
import http.cookies
import http.server
import json
import mimetypes
import os
import re
import secrets
import socket
import socketserver
import sqlite3
import ssl
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
import webview

from tls import ensure_local_tls_certs, get_cert_sha256_fingerprint
from dpapi import load_or_create_secrets, save_secrets

try:
    import winreg
except ImportError:
    winreg = None

try:
    import pystray
    from PIL import Image as PilImage
except ImportError:
    pystray = None
    PilImage = None

SESSION_COOKIE_NAME = "tr_session"
SESSION_TTL_DAYS = 14

DEFAULT_TEMPLATE_CONFIG = {
    "versionId": "tpl-v1",
    "versionNumber": 1,
    "versionNote": "Initial Apex Realty Master Template",
    "createdAt": "2026-01-01T00:00:00.000Z",
    "business": {
        "name": "APEX REALTY",
        "tagline": "Your Business Tagline",
        "subtitle": "Real Estate Sales, Purchase & Rental Consultancy",
        "address": "123 Business Avenue, Sample City - 000000",
        "phone": "+91 90000 00000",
        "email": "billing@example.com",
        "reraNo": "RERA-000000000",
        "pan": "ABCDE1234F",
        "gstin": "",
        "logoUrl": "/logo.png",
        "logoWidthPx": 92,
        "showLogo": True,
        "signatureImageUrl": "",
        "customHeaderFields": [],
    },
    "styles": {
        "primaryColor": "#0D1B3D",
        "accentColor": "#D4AF5A",
        "surfaceHeaderBg": "#F4F4F4",
        "zebraBg": "#F2F2F2",
        "textColor": "#111827",
        "mutedTextColor": "#4B5563",
        "borderColor": "#D1D5DB",
        "fontFamily": "'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif",
        "baseFontSize": 11.5,
        "headingScale": 1,
        "pagePaddingMm": 12,
        "sectionSpacingPx": 12,
        "borderRadiusPx": 2,
        "borderWidthPx": 1,
        "headerAlignment": "left",
        "bannerAlignment": "center",
        "showGoldDividers": True,
    },
    "labels": {
        "invoiceBannerTitle": "INVOICE",
        "billToHeading": "Bill to",
        "billToAddressLabel": "Address",
        "billToGstLabel": "GST NO",
        "invoiceDetailsHeading": "INVOICE DETAILS",
        "invoiceNoLabel": "Invoice No.:",
        "invoiceDateLabel": "Invoice Date:",
        "dueDateLabel": "Due Date:",
        "paymentTermsLabel": "Payment Terms:",
        "propertySectionHeading": "PROPERTY / TRANSACTION DETAILS",
        "colNoLabel": "No.",
        "colDescriptionLabel": "Description of Service",
        "colDetailsLabel": "Details / Rate",
        "colAmountLabel": "Amount (₹)",
        "subtotalLabel": "Subtotal",
        "discountLabel": "Less: Discount",
        "otherChargesLabel": "Other Charges",
        "totalDueLabel": "TOTAL DUE (₹)",
        "amountInWordsLabel": "Amount in Words:",
        "paymentSectionHeading": "PAYMENT DETAILS",
        "forBusinessText": "For Apex Realty",
        "signatoryText": "Authorized Signatory",
        "footerText": "Thank you for choosing Apex Realty — Your Business Tagline",
    },
    "sections": [
        {"id": "sec-header", "type": "header", "title": "Business Header & Logo", "visible": True},
        {"id": "sec-banner", "type": "banner", "title": "Invoice Title Banner", "visible": True},
        {"id": "sec-bill", "type": "bill_to_and_meta", "title": "Bill To & Invoice Details", "visible": True},
        {"id": "sec-prop", "type": "property_details", "title": "Property / Transaction Details", "visible": True},
        {"id": "sec-items", "type": "line_items", "title": "Service Line Items & Totals", "visible": True},
        {"id": "sec-words", "type": "amount_in_words", "title": "Amount in Words", "visible": True},
        {"id": "sec-pay", "type": "payment_and_signature", "title": "Payment Details & Signatory", "visible": True},
        {"id": "sec-foot", "type": "footer", "title": "Footer", "visible": True},
    ],
    "propertyFields": [
        {"id": "pf-addr", "key": "propertyAddress", "label": "Property Address:", "visible": True, "column": "left", "placeholder": "Project / Society, Location"},
        {"id": "pf-val", "key": "propertyValue", "label": "Property Value:", "visible": True, "column": "left", "placeholder": "₹0", "formatAsCurrency": True},
        {"id": "pf-ref", "key": "referenceNo", "label": "Reference No.:", "visible": True, "column": "left", "placeholder": "[Agreement/sale deed ref.]"},
        {"id": "pf-deal", "key": "dealType", "label": "Deal Type:", "visible": True, "column": "right", "placeholder": "Sale / Rent / Lease"},
        {"id": "pf-tdate", "key": "transactionDate", "label": "Transaction Date:", "visible": True, "column": "right", "placeholder": "YYYY-MM-DD"},
        {"id": "pf-exec", "key": "salesExecutive", "label": "Sales Executive:", "visible": True, "column": "right", "placeholder": "Executive Name"},
    ],
    "paymentFields": [
        {"id": "pay-bank", "key": "bankName", "label": "Bank Name:", "defaultValue": "Sample National Bank", "visible": True},
        {"id": "pay-accname", "key": "accountName", "label": "Account Name:", "defaultValue": "Authorized Account Holder", "visible": True},
        {"id": "pay-accno", "key": "accountNo", "label": "Account No.:", "defaultValue": "0000000000", "visible": True},
        {"id": "pay-ifsc", "key": "ifscCode", "label": "IFSC Code:", "defaultValue": "SAMP0000001", "visible": True},
        {"id": "pay-branch", "key": "branch", "label": "Branch:", "defaultValue": "Main Branch", "visible": True},
        {"id": "pay-upi", "key": "upiId", "label": "UPI ID:", "defaultValue": "none", "visible": True},
    ],
    "defaultPaymentTerms": "Due on Receipt / 7 Days",
    "invoiceNumberPrefix": "INV-",
}

ONES = [
    "", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE",
    "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN",
    "SEVENTEEN", "EIGHTEEN", "NINETEEN",
]
TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"]


def two_digits(n: int) -> str:
    if n < 20:
        return ONES[n]
    return f"{TENS[n // 10]} {ONES[n % 10]}".strip()


def three_digits(n: int) -> str:
    if n == 0:
        return ""
    h, rem = n // 100, n % 100
    if h > 0 and rem > 0:
        return f"{ONES[h]} HUNDRED {two_digits(rem)}"
    if h > 0:
        return f"{ONES[h]} HUNDRED"
    return two_digits(rem)


def int_to_indian_words(num: int) -> str:
    if num == 0:
        return "ZERO"
    parts = []
    crores = num // 10000000
    num %= 10000000
    lakhs = num // 100000
    num %= 100000
    thousands = num // 1000
    num %= 1000
    if crores > 0:
        parts.append(f"{int_to_indian_words(crores)} CRORE")
    if lakhs > 0:
        parts.append(f"{two_digits(lakhs)} LAKH")
    if thousands > 0:
        parts.append(f"{two_digits(thousands)} THOUSAND")
    if num > 0:
        parts.append(three_digits(num))
    return " ".join(parts).strip()


def number_to_indian_rupee_words(amount: float) -> str:
    if amount <= 0:
        return "ZERO RUPEES ONLY"
    rounded = round(amount, 2)
    rupees = int(rounded)
    paise = round((rounded - rupees) * 100)
    r_words = f"{int_to_indian_words(rupees)} RUPEES" if rupees > 0 else ""
    p_words = f"{two_digits(paise)} PAISE" if paise > 0 else ""
    if r_words and p_words:
        return f"{r_words} AND {p_words} ONLY"
    return f"{r_words or p_words} ONLY"


def compute_totals(line_items: list, discount: float, other_charges: float) -> dict:
    subtotal = sum(float(item.get("amount") or 0) for item in line_items)
    safe_disc = max(0.0, float(discount or 0))
    safe_other = max(0.0, float(other_charges or 0))
    total_due = max(0.0, round(subtotal + safe_other - safe_disc, 2))
    return {
        "subtotal": round(subtotal, 2),
        "discount": round(safe_disc, 2),
        "otherCharges": round(safe_other, 2),
        "totalDue": total_due,
        "amountInWords": number_to_indian_rupee_words(total_due),
    }


def generate_next_number(existing: list[str], prefix: str = "INV-") -> str:
    clean_prefix = prefix if prefix.endswith("-") else f"{prefix}-"
    year = datetime.datetime.now().year
    if not existing:
        return f"{clean_prefix}{year}-215"
    max_seq = 0
    for num in existing:
        m = re.search(r"(\d+)$", num)
        if m:
            max_seq = max(max_seq, int(m.group(1)))
    return f"{clean_prefix}{year}-{str(max_seq + 1).zfill(3)}"


def get_bundle_dist_dir() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / "dist"
    return Path(__file__).resolve().parent.parent / "dist"


def get_data_dir() -> Path:
    if DATA_DIR_OVERRIDE is not None:
        return DATA_DIR_OVERRIDE
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "RealAssetBilling"
    base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / ".local" / "share"))
    return base / "RealAssetBilling"


DATA_DIR_OVERRIDE: Path | None = None
TEST_MODE = False
DB_PATH = get_data_dir() / "billing.db"
SECRETS_PATH = get_data_dir() / "secrets.dpapi"
DB_LOCK = threading.Lock()
LAST_INTEGRITY_STATUS = "ok"
ACTIVE_WINDOW = None


def _show_active_window() -> None:
    if ACTIVE_WINDOW is not None:
        try:
            ACTIVE_WINDOW.show()
            ACTIVE_WINDOW.restore()
        except Exception:
            pass


def configure_runtime_paths(
    data_dir: Path | None = None,
    http_port: int | None = None,
    https_port: int | None = None,
    test_mode: bool = False,
) -> None:
    global DATA_DIR_OVERRIDE, TEST_MODE, DB_PATH, SECRETS_PATH, CERT_DIR, BACKUP_DIR, HTTP_PORT, HTTPS_PORT
    TEST_MODE = test_mode
    if data_dir is not None:
        DATA_DIR_OVERRIDE = data_dir
        data_dir.mkdir(parents=True, exist_ok=True)
    active_dir = get_data_dir()
    DB_PATH = active_dir / "billing.db"
    SECRETS_PATH = active_dir / "secrets.dpapi"
    CERT_DIR = active_dir / "certs"
    BACKUP_DIR = active_dir / "backups"
    if http_port is not None:
        HTTP_PORT = http_port
    if https_port is not None:
        HTTPS_PORT = https_port


def get_app_secrets() -> dict:
    return load_or_create_secrets(SECRETS_PATH)


def create_rotated_backup(conn: sqlite3.Connection, max_keep: int = 14) -> Path:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = BACKUP_DIR / f"billing_{stamp}.db"
    bconn = sqlite3.connect(str(dest))
    try:
        conn.backup(bconn)
    finally:
        bconn.close()
    backups = sorted(BACKUP_DIR.glob("billing_*.db"), reverse=True)
    if len(backups) > max_keep:
        for old in backups[max_keep:]:
            try:
                old.unlink()
            except Exception:
                pass
    return dest


def run_startup_integrity_and_backup(conn: sqlite3.Connection) -> None:
    global LAST_INTEGRITY_STATUS
    try:
        row = conn.execute("PRAGMA integrity_check").fetchone()
        LAST_INTEGRITY_STATUS = str(row[0]) if row else "ok"
    except Exception as exc:
        LAST_INTEGRITY_STATUS = f"error: {exc}"

    try:
        has_invoices = conn.execute("SELECT 1 FROM invoices LIMIT 1").fetchone() is not None
        if not has_invoices:
            return
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        existing = sorted(BACKUP_DIR.glob("billing_*.db"), reverse=True)
        need_backup = not existing
        if existing:
            age_sec = datetime.datetime.now().timestamp() - existing[0].stat().st_mtime
            if age_sec > 86400:
                need_backup = True
        if need_backup:
            create_rotated_backup(conn)
    except Exception:
        pass


_MAC_LAUNCHAGENT_LABEL = "com.example.realassetbilling"


def _mac_launchagent_path() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{_MAC_LAUNCHAGENT_LABEL}.plist"


def get_windows_autostart() -> bool:
    if sys.platform == "darwin":
        return _mac_launchagent_path().is_file()
    if winreg is None:
        return False
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, "RealAssetBilling")
            return bool(val)
    except OSError:
        return False


def set_windows_autostart(enabled: bool) -> bool:
    if sys.platform == "darwin":
        plist_path = _mac_launchagent_path()
        try:
            if enabled:
                plist_path.parent.mkdir(parents=True, exist_ok=True)
                prog_args = (
                    [sys.executable, "--background"]
                    if getattr(sys, "frozen", False)
                    else [sys.executable, str(Path(__file__).resolve()), "--background"]
                )
                args_xml = "\n    ".join(f"<string>{a}</string>" for a in prog_args)
                plist_xml = (
                    '<?xml version="1.0" encoding="UTF-8"?>\n'
                    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
                    '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
                    '<plist version="1.0">\n'
                    '<dict>\n'
                    f'  <key>Label</key><string>{_MAC_LAUNCHAGENT_LABEL}</string>\n'
                    '  <key>ProgramArguments</key>\n'
                    '  <array>\n'
                    f'    {args_xml}\n'
                    '  </array>\n'
                    '  <key>RunAtLoad</key><true/>\n'
                    '</dict>\n'
                    '</plist>\n'
                )
                plist_path.write_text(plist_xml, encoding="utf-8")
            else:
                if plist_path.exists():
                    plist_path.unlink()
            return True
        except OSError:
            return False
    if winreg is None:
        return False
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as key:
            if enabled:
                target = (
                    f'"{sys.executable}" --background'
                    if getattr(sys, "frozen", False)
                    else f'"{sys.executable}" "{Path(__file__).resolve()}" --background'
                )
                winreg.SetValueEx(key, "RealAssetBilling", 0, winreg.REG_SZ, target)
            else:
                try:
                    winreg.DeleteValue(key, "RealAssetBilling")
                except FileNotFoundError:
                    pass
        return True
    except OSError:
        return False


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with DB_LOCK:
        conn = get_db()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                  id TEXT PRIMARY KEY,
                  email TEXT NOT NULL UNIQUE,
                  name TEXT NOT NULL,
                  password_hash TEXT NOT NULL,
                  salt TEXT NOT NULL,
                  role TEXT NOT NULL DEFAULT 'owner',
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                  token_hash TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL,
                  expires_at TEXT NOT NULL,
                  created_at TEXT NOT NULL,
                  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS template_versions (
                  version_id TEXT PRIMARY KEY,
                  version_number INTEGER NOT NULL,
                  version_note TEXT NOT NULL DEFAULT '',
                  config_json TEXT NOT NULL,
                  is_active INTEGER NOT NULL DEFAULT 0,
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS invoices (
                  id TEXT PRIMARY KEY,
                  invoice_number TEXT NOT NULL UNIQUE,
                  status TEXT NOT NULL DEFAULT 'draft',
                  is_locked INTEGER NOT NULL DEFAULT 0,
                  template_version_id TEXT NOT NULL,
                  template_snapshot_json TEXT NOT NULL,
                  customer_name TEXT NOT NULL DEFAULT '',
                  customer_json TEXT NOT NULL,
                  meta_json TEXT NOT NULL,
                  property_details_json TEXT NOT NULL,
                  line_items_json TEXT NOT NULL,
                  discount REAL NOT NULL DEFAULT 0,
                  other_charges REAL NOT NULL DEFAULT 0,
                  payment_details_json TEXT NOT NULL,
                  notes TEXT NOT NULL DEFAULT '',
                  totals_json TEXT NOT NULL,
                  total_due REAL NOT NULL DEFAULT 0,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS customers (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  address TEXT NOT NULL DEFAULT '',
                  gstin TEXT NOT NULL DEFAULT '',
                  phone TEXT NOT NULL DEFAULT '',
                  email TEXT NOT NULL DEFAULT '',
                  notes TEXT NOT NULL DEFAULT '',
                  version INTEGER NOT NULL DEFAULT 1,
                  device_id TEXT NOT NULL DEFAULT 'pc-primary',
                  deleted_at TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS payments (
                  id TEXT PRIMARY KEY,
                  invoice_id TEXT NOT NULL,
                  invoice_number TEXT NOT NULL,
                  customer_id TEXT,
                  customer_name TEXT NOT NULL DEFAULT '',
                  amount REAL NOT NULL,
                  method TEXT NOT NULL,
                  payment_date TEXT NOT NULL,
                  reference_no TEXT NOT NULL DEFAULT '',
                  notes TEXT NOT NULL DEFAULT '',
                  device_id TEXT NOT NULL DEFAULT 'pc-primary',
                  version INTEGER NOT NULL DEFAULT 1,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS devices (
                  device_id TEXT PRIMARY KEY,
                  device_name TEXT NOT NULL,
                  device_type TEXT NOT NULL,
                  token_hash TEXT NOT NULL,
                  status TEXT NOT NULL DEFAULT 'active',
                  last_sync_at TEXT,
                  reserved_range_start INTEGER,
                  reserved_range_end INTEGER,
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS pairing_tokens (
                  token TEXT PRIMARY KEY,
                  expires_at TEXT NOT NULL,
                  used INTEGER NOT NULL DEFAULT 0,
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sync_logs (
                  id TEXT PRIMARY KEY,
                  device_id TEXT NOT NULL,
                  direction TEXT NOT NULL,
                  summary TEXT NOT NULL,
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS conflicts (
                  id TEXT PRIMARY KEY,
                  entity_type TEXT NOT NULL,
                  record_id TEXT NOT NULL,
                  record_label TEXT NOT NULL,
                  local_version INTEGER NOT NULL,
                  server_version INTEGER NOT NULL,
                  local_payload_json TEXT NOT NULL,
                  server_payload_json TEXT NOT NULL,
                  detected_at TEXT NOT NULL,
                  resolved_at TEXT,
                  resolution TEXT
                );
                """
            )
            for col_sql in (
                "ALTER TABLE invoices ADD COLUMN customer_id TEXT",
                "ALTER TABLE invoices ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
                "ALTER TABLE invoices ADD COLUMN device_id TEXT NOT NULL DEFAULT 'pc-primary'",
                "ALTER TABLE invoices ADD COLUMN deleted_at TEXT",
            ):
                try:
                    conn.execute(col_sql)
                except sqlite3.OperationalError:
                    pass
            conn.commit()
            run_startup_integrity_and_backup(conn)
        finally:
            conn.close()


def hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 100_000, dklen=32)
    return dk.hex(), salt.hex()


def verify_password(password: str, stored_hash: str, stored_salt: str) -> bool:
    computed, _ = hash_password(password, stored_salt)
    return hmac.compare_digest(computed, stored_hash)


def now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_active_template(conn: sqlite3.Connection) -> dict:
    row = conn.execute(
        "SELECT config_json FROM template_versions WHERE is_active = 1 ORDER BY version_number DESC LIMIT 1"
    ).fetchone()
    if row:
        return json.loads(row["config_json"])

    tpl = dict(DEFAULT_TEMPLATE_CONFIG)
    tpl["createdAt"] = now_iso()
    conn.execute(
        "INSERT INTO template_versions (version_id, version_number, version_note, config_json, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
        (tpl["versionId"], tpl["versionNumber"], tpl["versionNote"], json.dumps(tpl), tpl["createdAt"]),
    )
    conn.commit()
    return tpl


def row_to_invoice(row: sqlite3.Row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "invoiceNumber": row["invoice_number"],
        "status": row["status"],
        "isLocked": bool(row["is_locked"]),
        "templateVersionId": row["template_version_id"],
        "templateSnapshot": json.loads(row["template_snapshot_json"]),
        "customerId": row["customer_id"] if "customer_id" in keys else None,
        "customer": json.loads(row["customer_json"]),
        "meta": json.loads(row["meta_json"]),
        "propertyDetails": json.loads(row["property_details_json"]),
        "lineItems": json.loads(row["line_items_json"]),
        "discount": float(row["discount"] or 0),
        "otherCharges": float(row["other_charges"] or 0),
        "paymentDetails": json.loads(row["payment_details_json"]),
        "notes": row["notes"] or "",
        "totals": json.loads(row["totals_json"]),
        "version": int(row["version"]) if "version" in keys and row["version"] is not None else 1,
        "deviceId": row["device_id"] if "device_id" in keys and row["device_id"] else "pc-primary",
        "deletedAt": row["deleted_at"] if "deleted_at" in keys else None,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def row_to_customer(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "address": row["address"],
        "gstin": row["gstin"],
        "phone": row["phone"],
        "email": row["email"],
        "notes": row["notes"],
        "version": int(row["version"] or 1),
        "deviceId": row["device_id"] or "pc-primary",
        "syncStatus": "synced",
        "deletedAt": row["deleted_at"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def row_to_payment(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "invoiceId": row["invoice_id"],
        "invoiceNumber": row["invoice_number"],
        "customerId": row["customer_id"],
        "customerName": row["customer_name"],
        "amount": float(row["amount"] or 0),
        "method": row["method"],
        "paymentDate": row["payment_date"],
        "referenceNo": row["reference_no"],
        "notes": row["notes"],
        "deviceId": row["device_id"] or "pc-primary",
        "version": int(row["version"] or 1),
        "syncStatus": "synced",
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def allocate_device_number_range(conn: sqlite3.Connection, span: int = 100) -> tuple[int, int]:
    max_inv = 215
    for r in conn.execute("SELECT invoice_number FROM invoices").fetchall():
        m = re.search(r"(\d+)$", r["invoice_number"] or "")
        if m:
            max_inv = max(max_inv, int(m.group(1)))
    max_dev = conn.execute("SELECT COALESCE(MAX(reserved_range_end), 0) as m FROM devices").fetchone()["m"]
    start = max(max_inv + 50, int(max_dev) + 1)
    return start, start + span - 1


HTTPS_PORT = 48443
HTTP_PORT = 48787
CERT_DIR = get_data_dir() / "certs"
BACKUP_DIR = get_data_dir() / "backups"


DIST_DIR = get_bundle_dist_dir()


class BillingHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        pass

    def handle(self) -> None:
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError, ssl.SSLError, OSError):
            pass

    def send_cors_headers(self) -> None:
        origin = self.headers.get("Origin")
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Device-Token, Authorization")

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()

    def is_loopback_client(self) -> bool:
        ip = (self.client_address[0] if self.client_address else "") or ""
        return ip in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def get_authenticated_device(self, conn: sqlite3.Connection) -> sqlite3.Row | None:
        token = (self.headers.get("X-Device-Token") or "").strip()
        if not token:
            auth = (self.headers.get("Authorization") or "").strip()
            if auth.lower().startswith("bearer "):
                token = auth[7:].strip()
        if not token:
            return None
        th = hashlib.sha256(token.encode("utf-8")).hexdigest()
        return conn.execute(
            "SELECT * FROM devices WHERE token_hash = ? AND status = 'active'",
            (th,),
        ).fetchone()

    def send_json(self, status: int, data: dict, cookies: list[str] | None = None) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(body)))
        self.send_cors_headers()
        if cookies:
            for c in cookies:
                self.send_header("Set-Cookie", c)
        self.end_headers()
        self.wfile.write(body)

    def read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def get_session_user(self, conn: sqlite3.Connection) -> dict | None:
        cookie_header = self.headers.get("Cookie", "")
        jar = http.cookies.SimpleCookie()
        try:
            jar.load(cookie_header)
        except Exception:
            return None
        morsel = jar.get(SESSION_COOKIE_NAME)
        token = morsel.value if morsel else ""
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        row = conn.execute(
            """SELECT u.id, u.email, u.name, u.role, s.expires_at
               FROM sessions s JOIN users u ON u.id = s.user_id
               WHERE s.token_hash = ?""",
            (token_hash,),
        ).fetchone()
        if not row:
            return None
        return {"id": row["id"], "email": row["email"], "name": row["name"], "role": row["role"]}

    def make_cookie(self, token: str, max_age: int) -> str:
        return f"{SESSION_COOKIE_NAME}={urllib.parse.quote(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}"

    def serve_static(self, req_path: str) -> None:
        clean = urllib.parse.unquote(req_path.split("?", 1)[0]).lstrip("/")
        target = (DIST_DIR / clean).resolve()
        if not str(target).startswith(str(DIST_DIR.resolve())) or not target.is_file():
            target = DIST_DIR / "index.html"
        if not target.is_file():
            self.send_json(404, {"error": "Frontend assets missing"})
            return
        ctype, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        if target.name in ("sw.js", "manifest.webmanifest", "index.html") or target.name.startswith("workbox-"):
            self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/onboard":
            lan_ip = get_local_ip()
            ca_path = CERT_DIR / "ca.crt"
            if not ca_path.is_file():
                ensure_local_tls_certs(CERT_DIR, lan_ip)
            fp = get_cert_sha256_fingerprint(ca_path)
            qs = urllib.parse.parse_qs(parsed.query)
            pair_q = (qs.get("pair", [""])[0] or "").strip()
            https_base = f"https://{lan_ip}:{HTTPS_PORT}" if lan_ip else f"https://localhost:{HTTPS_PORT}"
            app_target = f"{https_base}/?pair={urllib.parse.quote(pair_q)}" if pair_q else f"{https_base}/"
            html_body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Apex Realty — Mobile Setup</title>
  <style>
    body {{ margin:0; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:#F1F5F9; color:#0F172A; padding:16px; }}
    .wrap {{ max-width:460px; margin:0 auto; }}
    .hdr {{ background:#0D1B3D; color:#fff; border-radius:14px; padding:18px; margin-bottom:14px; border-bottom:3px solid #D4AF5A; }}
    .hdr h1 {{ margin:0 0 4px; font-size:18px; }}
    .hdr p {{ margin:0; font-size:12px; color:#CBD5E1; }}
    .card {{ background:#fff; border:1px solid #E2E8F0; border-radius:14px; padding:16px; margin-bottom:12px; }}
    .step {{ display:inline-block; background:#0D1B3D; color:#D4AF5A; font-size:11px; font-weight:700; padding:3px 9px; border-radius:999px; margin-bottom:8px; }}
    h2 {{ margin:0 0 8px; font-size:15px; }}
    ol {{ margin:8px 0 12px 18px; padding:0; font-size:13px; line-height:1.55; color:#334155; }}
    .fp {{ font-family:ui-monospace,monospace; font-size:11px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; padding:8px; word-break:break-all; margin:8px 0 12px; }}
    .btn {{ display:block; text-align:center; background:#0D1B3D; color:#fff; text-decoration:none; font-weight:700; font-size:14px; padding:12px 16px; border-radius:10px; }}
    .btn-gold {{ background:#D4AF5A; color:#0D1B3D; }}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <h1>Apex Realty — Phone Setup</h1>
      <p>Two quick one-time steps to install &amp; use offline on your phone.</p>
    </div>
    <div class="card">
      <span class="step">STEP 1 OF 2</span>
      <h2>Install &amp; Trust Local Certificate</h2>
      <a class="btn" href="/ca.crt">Download Trust Certificate</a>
      <div class="fp"><strong>SHA-256 Fingerprint:</strong><br/>{fp}</div>
      <ol>
        <li><strong>iPhone:</strong> Tap <strong>Allow</strong> &rarr; open <strong>Settings &rarr; Profile Downloaded &rarr; Install</strong>.</li>
        <li>Then open <strong>Settings &rarr; General &rarr; About &rarr; Certificate Trust Settings</strong> and turn <strong>ON</strong> <em>Apex Realty Local Root CA</em>.</li>
        <li><strong>Android:</strong> Open <strong>Settings &rarr; Security &rarr; Encryption &amp; credentials &rarr; Install a certificate &rarr; CA certificate</strong>.</li>
      </ol>
    </div>
    <div class="card">
      <span class="step">STEP 2 OF 2</span>
      <h2>Open App, Add to Home Screen &amp; Pair</h2>
      <ol>
        <li>After enabling trust in Step 1, tap the button below to open the secure app.</li>
        <li><strong>iPhone Safari:</strong> Tap <strong>Share</strong> (&uarr;) &rarr; <strong>Add to Home Screen</strong> &rarr; <strong>Add</strong>.</li>
        <li><strong>Android Chrome:</strong> Tap <strong>Menu (&vellip;)</strong> &rarr; <strong>Install app</strong>.</li>
        <li>Open the <strong>app</strong> from your Home Screen and tap <strong>Connect to Primary PC</strong>.</li>
      </ol>
      <a class="btn btn-gold" href="{app_target}">Done &mdash; Open App &amp; Pair &rarr;</a>
    </div>
  </div>
  <script>
    (function () {{
      var healthUrl = "{https_base}/api/health";
      var targetUrl = "{app_target}";
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () {{ ctrl.abort(); }}, 1800) : null;
      fetch(healthUrl, {{ mode: "cors", signal: ctrl ? ctrl.signal : undefined }})
        .then(function (r) {{
          if (timer) clearTimeout(timer);
          if (r.ok) window.location.replace(targetUrl);
        }})
        .catch(function () {{
          if (timer) clearTimeout(timer);
        }});
    }})();
  </script>
</body>
</html>""".encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.send_header("Content-Length", str(len(html_body)))
            self.end_headers()
            self.wfile.write(html_body)
            return

        if path == "/ca.crt":
            ca_path = CERT_DIR / "ca.crt"
            if not ca_path.is_file():
                ensure_local_tls_certs(CERT_DIR, get_local_ip())
            data = ca_path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/x-x509-ca-cert")
            self.send_header("Content-Disposition", 'attachment; filename="RealAssetBillingCA.crt"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if not path.startswith("/api/"):
            self.serve_static(path)
            return

        if path == "/api/health":
            self.send_json(200, {"ok": True, "mode": "desktop-exe", "testMode": TEST_MODE})
            return

        if not self.is_loopback_client() and path not in ("/api/device/status", "/api/sync/pull"):
            self.send_json(403, {"error": "Administrative endpoint is restricted to Primary PC."})
            return

        if path == "/api/network-info":
            lan_ip = get_local_ip()
            hostname = socket.gethostname()
            mdns_host = hostname if hostname.lower().endswith(".local") else f"{hostname}.local"
            ca_path = CERT_DIR / "ca.crt"
            if not ca_path.is_file():
                ensure_local_tls_certs(CERT_DIR, lan_ip)
            self.send_json(
                200,
                {
                    "port": HTTP_PORT,
                    "httpsPort": HTTPS_PORT,
                    "localhostUrl": f"http://localhost:{HTTP_PORT}/",
                    "lanUrl": f"https://{lan_ip}:{HTTPS_PORT}/" if lan_ip else None,
                    "lanHttpUrl": f"http://{lan_ip}:{HTTP_PORT}/" if lan_ip else None,
                    "hostnameUrl": f"https://{mdns_host}:{HTTPS_PORT}/",
                    "caCertUrl": f"http://{lan_ip}:{HTTP_PORT}/ca.crt" if lan_ip else f"http://localhost:{HTTP_PORT}/ca.crt",
                    "caFingerprint": get_cert_sha256_fingerprint(ca_path),
                },
            )
            return

        if path == "/api/desktop/status":
            cfg = get_app_secrets()
            lan_ip = get_local_ip()
            hostname = socket.gethostname()
            mdns_host = hostname if hostname.lower().endswith(".local") else f"{hostname}.local"
            ca_path = CERT_DIR / "ca.crt"
            if not ca_path.is_file():
                ensure_local_tls_certs(CERT_DIR, lan_ip)
            BACKUP_DIR.mkdir(parents=True, exist_ok=True)
            files = sorted(BACKUP_DIR.glob("billing_*.db"), reverse=True)
            latest_bkp = (
                {
                    "name": files[0].name,
                    "size": files[0].stat().st_size,
                    "modifiedAt": datetime.datetime.fromtimestamp(files[0].stat().st_mtime).isoformat(),
                }
                if files
                else None
            )
            self.send_json(
                200,
                {
                    "testMode": TEST_MODE,
                    "platform": "mac" if sys.platform == "darwin" else ("windows" if sys.platform.startswith("win") else "linux"),
                    "deviceName": hostname,
                    "integrityStatus": LAST_INTEGRITY_STATUS,
                    "autoStart": get_windows_autostart(),
                    "minimizeToTray": bool(cfg.get("minimizeToTray", True)),
                    "traySupported": pystray is not None and sys.platform != "darwin",
                    "backupDir": str(BACKUP_DIR),
                    "latestBackup": latest_bkp,
                    "httpsUrl": f"https://{lan_ip}:{HTTPS_PORT}" if lan_ip else f"https://localhost:{HTTPS_PORT}",
                    "hostnameUrl": f"https://{mdns_host}:{HTTPS_PORT}",
                    "caCertUrl": f"http://{lan_ip}:{HTTP_PORT}/ca.crt" if lan_ip else f"http://localhost:{HTTP_PORT}/ca.crt",
                    "caFingerprint": get_cert_sha256_fingerprint(ca_path),
                },
            )
            return

        with DB_LOCK:
            conn = get_db()
            try:
                if path == "/api/auth/status":
                    self.send_json(200, {"hasUsers": True, "user": {"id": "public", "email": "", "name": "Apex Realty", "role": "owner"}})
                    return

                if path == "/api/templates/active":
                    self.send_json(200, {"template": ensure_active_template(conn)})
                elif path == "/api/templates/versions":
                    ensure_active_template(conn)
                    rows = conn.execute("SELECT config_json, is_active FROM template_versions ORDER BY version_number DESC").fetchall()
                    versions = [{**json.loads(r["config_json"]), "isActive": bool(r["is_active"])} for r in rows]
                    self.send_json(200, {"versions": versions})
                elif path == "/api/invoices/next-number":
                    tpl = ensure_active_template(conn)
                    rows = conn.execute("SELECT invoice_number FROM invoices").fetchall()
                    next_num = generate_next_number([r["invoice_number"] for r in rows], tpl["invoiceNumberPrefix"])
                    self.send_json(200, {"nextNumber": next_num})
                elif path == "/api/invoices":
                    qs = urllib.parse.parse_qs(parsed.query)
                    q = (qs.get("q", [""])[0] or "").strip().lower()
                    status = (qs.get("status", ["active"])[0] or "active").strip().lower()
                    if status == "archived":
                        rows = conn.execute("SELECT * FROM invoices WHERE status = 'archived' ORDER BY updated_at DESC").fetchall()
                    elif status in ("draft", "final"):
                        rows = conn.execute("SELECT * FROM invoices WHERE status = ? ORDER BY updated_at DESC", (status,)).fetchall()
                    else:
                        rows = conn.execute("SELECT * FROM invoices WHERE status != 'archived' ORDER BY updated_at DESC").fetchall()
                    invoices = [row_to_invoice(r) for r in rows]
                    if q:
                        invoices = [
                            inv for inv in invoices
                            if q in " ".join([
                                inv["invoiceNumber"],
                                inv["customer"].get("name", ""),
                                inv["customer"].get("address", ""),
                                *inv["propertyDetails"].values(),
                                *(f"{li.get('description', '')} {li.get('detailsRate', '')}" for li in inv["lineItems"]),
                            ]).lower()
                        ]
                    self.send_json(200, {"invoices": invoices})
                elif path.startswith("/api/invoices/"):
                    inv_id = urllib.parse.unquote(path.split("/api/invoices/", 1)[1])
                    row = conn.execute("SELECT * FROM invoices WHERE id = ?", (inv_id,)).fetchone()
                    if not row:
                        self.send_json(404, {"error": "Invoice not found."})
                    else:
                        self.send_json(200, {"invoice": row_to_invoice(row)})
                elif path == "/api/customers":
                    qs = urllib.parse.parse_qs(parsed.query)
                    q = (qs.get("q", [""])[0] or "").strip().lower()
                    rows = conn.execute("SELECT * FROM customers WHERE deleted_at IS NULL ORDER BY name ASC").fetchall()
                    customers = [row_to_customer(r) for r in rows]
                    if q:
                        customers = [
                            c for c in customers
                            if q in " ".join([c["name"], c["phone"], c["email"], c["gstin"], c["address"]]).lower()
                        ]
                    self.send_json(200, {"customers": customers})
                elif path == "/api/payments":
                    qs = urllib.parse.parse_qs(parsed.query)
                    inv_id = (qs.get("invoiceId", [""])[0] or "").strip()
                    if inv_id:
                        rows = conn.execute(
                            "SELECT * FROM payments WHERE invoice_id = ? ORDER BY payment_date DESC, created_at DESC",
                            (inv_id,),
                        ).fetchall()
                    else:
                        rows = conn.execute("SELECT * FROM payments ORDER BY payment_date DESC, created_at DESC").fetchall()
                    self.send_json(200, {"payments": [row_to_payment(r) for r in rows]})
                elif path == "/api/devices":
                    rows = conn.execute("SELECT * FROM devices ORDER BY created_at DESC").fetchall()
                    devices = [
                        {
                            "deviceId": r["device_id"],
                            "deviceName": r["device_name"],
                            "deviceType": r["device_type"],
                            "status": r["status"],
                            "lastSyncAt": r["last_sync_at"],
                            "reservedRangeStart": r["reserved_range_start"],
                            "reservedRangeEnd": r["reserved_range_end"],
                            "createdAt": r["created_at"],
                        }
                        for r in rows
                    ]
                    self.send_json(200, {"devices": devices})
                elif path == "/api/device/status":
                    dev = self.get_authenticated_device(conn)
                    if not dev:
                        self.send_json(401, {"error": "Device not authorized or revoked."})
                        return
                    self.send_json(
                        200,
                        {
                            "status": dev["status"],
                            "deviceId": dev["device_id"],
                            "deviceName": dev["device_name"],
                            "lastSyncAt": dev["last_sync_at"],
                            "serverTime": now_iso(),
                        },
                    )
                elif path == "/api/sync/pull":
                    dev = self.get_authenticated_device(conn)
                    if not dev:
                        self.send_json(401, {"error": "Device not authorized or revoked."})
                        return
                    qs = urllib.parse.parse_qs(parsed.query)
                    since = (qs.get("since", [""])[0] or "").strip()
                    if since:
                        inv_rows = conn.execute("SELECT * FROM invoices WHERE updated_at > ? ORDER BY updated_at ASC", (since,)).fetchall()
                        cust_rows = conn.execute("SELECT * FROM customers WHERE updated_at > ? ORDER BY updated_at ASC", (since,)).fetchall()
                        pay_rows = conn.execute("SELECT * FROM payments WHERE updated_at > ? ORDER BY updated_at ASC", (since,)).fetchall()
                        tpl_rows = conn.execute("SELECT config_json, is_active FROM template_versions WHERE created_at > ?", (since,)).fetchall()
                    else:
                        inv_rows = conn.execute("SELECT * FROM invoices ORDER BY updated_at ASC").fetchall()
                        cust_rows = conn.execute("SELECT * FROM customers ORDER BY updated_at ASC").fetchall()
                        pay_rows = conn.execute("SELECT * FROM payments ORDER BY updated_at ASC").fetchall()
                        tpl_rows = conn.execute("SELECT config_json, is_active FROM template_versions ORDER BY version_number ASC").fetchall()
                    server_time = now_iso()
                    conn.execute("UPDATE devices SET last_sync_at = ? WHERE device_id = ?", (server_time, dev["device_id"]))
                    conn.commit()
                    self.send_json(
                        200,
                        {
                            "invoices": [row_to_invoice(r) for r in inv_rows],
                            "customers": [row_to_customer(r) for r in cust_rows],
                            "payments": [row_to_payment(r) for r in pay_rows],
                            "templates": [{**json.loads(r["config_json"]), "isActive": bool(r["is_active"])} for r in tpl_rows],
                            "serverTime": server_time,
                        },
                    )
                elif path == "/api/conflicts":
                    rows = conn.execute("SELECT * FROM conflicts ORDER BY detected_at DESC").fetchall()
                    conflicts = [
                        {
                            "id": r["id"],
                            "entityType": r["entity_type"],
                            "recordId": r["record_id"],
                            "recordLabel": r["record_label"],
                            "localVersion": r["local_version"],
                            "serverVersion": r["server_version"],
                            "localPayload": json.loads(r["local_payload_json"]),
                            "serverPayload": json.loads(r["server_payload_json"]),
                            "detectedAt": r["detected_at"],
                            "resolvedAt": r["resolved_at"],
                            "resolution": r["resolution"],
                        }
                        for r in rows
                    ]
                    self.send_json(200, {"conflicts": conflicts})
                elif path == "/api/backup/list":
                    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
                    files = sorted(BACKUP_DIR.glob("billing_*.db"), reverse=True)
                    self.send_json(
                        200,
                        {
                            "backupDir": str(BACKUP_DIR),
                            "backups": [
                                {"name": f.name, "size": f.stat().st_size, "modifiedAt": datetime.datetime.fromtimestamp(f.stat().st_mtime).isoformat()}
                                for f in files[:25]
                            ],
                        },
                    )
                elif path == "/api/backup/export":
                    inv_rows = conn.execute("SELECT * FROM invoices").fetchall()
                    cust_rows = conn.execute("SELECT * FROM customers").fetchall()
                    pay_rows = conn.execute("SELECT * FROM payments").fetchall()
                    tpl_rows = conn.execute("SELECT config_json, is_active FROM template_versions").fetchall()
                    self.send_json(
                        200,
                        {
                            "schemaVersion": 1,
                            "exportedAt": now_iso(),
                            "invoices": [row_to_invoice(r) for r in inv_rows],
                            "customers": [row_to_customer(r) for r in cust_rows],
                            "payments": [row_to_payment(r) for r in pay_rows],
                            "templates": [{**json.loads(r["config_json"]), "isActive": bool(r["is_active"])} for r in tpl_rows],
                        },
                    )
                else:
                    self.send_json(404, {"error": "Not found"})
            finally:
                conn.close()

    def do_POST(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        if not self.is_loopback_client() and path not in ("/api/device/pair", "/api/sync/push"):
            self.send_json(403, {"error": "Administrative endpoint is restricted to Primary PC."})
            return

        with DB_LOCK:
            conn = get_db()
            try:
                if path == "/api/auth/setup":
                    if conn.execute("SELECT COUNT(*) as c FROM users").fetchone()["c"] > 0:
                        self.send_json(403, {"error": "Owner account already exists."})
                        return
                    body = self.read_json()
                    email = (body.get("email") or "").strip().lower()
                    name = (body.get("name") or "Admin User").strip()
                    password = body.get("password") or ""
                    if len(password) < 6:
                        self.send_json(400, {"error": "Password must be at least 6 characters."})
                        return
                    uid = str(uuid.uuid4())
                    pw_hash, salt = hash_password(password)
                    conn.execute(
                        "INSERT INTO users (id, email, name, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?, 'owner', ?)",
                        (uid, email, name, pw_hash, salt, now_iso()),
                    )
                    ensure_active_template(conn)
                    token = secrets.token_hex(32)
                    th = hashlib.sha256(token.encode("utf-8")).hexdigest()
                    exp = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=SESSION_TTL_DAYS)).isoformat().replace("+00:00", "Z")
                    conn.execute("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", (th, uid, exp, now_iso()))
                    conn.commit()
                    self.send_json(200, {"user": {"id": uid, "email": email, "name": name, "role": "owner"}}, [self.make_cookie(token, SESSION_TTL_DAYS * 86400)])
                    return

                if path == "/api/auth/login":
                    body = self.read_json()
                    email = (body.get("email") or "").strip().lower()
                    password = body.get("password") or ""
                    row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
                    if not row or not verify_password(password, row["password_hash"], row["salt"]):
                        self.send_json(401, {"error": "Invalid email or password."})
                        return
                    token = secrets.token_hex(32)
                    th = hashlib.sha256(token.encode("utf-8")).hexdigest()
                    exp = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=SESSION_TTL_DAYS)).isoformat().replace("+00:00", "Z")
                    conn.execute("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", (th, row["id"], exp, now_iso()))
                    conn.commit()
                    self.send_json(200, {"user": {"id": row["id"], "email": row["email"], "name": row["name"], "role": row["role"]}}, [self.make_cookie(token, SESSION_TTL_DAYS * 86400)])
                    return

                if path == "/api/auth/logout":
                    self.send_json(200, {"ok": True}, [self.make_cookie("", 0)])
                    return

                # Public-facing desktop app: no authentication gate required

                if path == "/api/auth/change-password":
                    body = self.read_json()
                    row = conn.execute("SELECT password_hash, salt FROM users WHERE id = ?", (user["id"],)).fetchone()
                    if not row or not verify_password(body.get("currentPassword", ""), row["password_hash"], row["salt"]):
                        self.send_json(400, {"error": "Current password is incorrect."})
                        return
                    new_pw = body.get("newPassword", "")
                    if len(new_pw) < 6:
                        self.send_json(400, {"error": "New password must be at least 6 characters."})
                        return
                    pw_hash, salt = hash_password(new_pw)
                    conn.execute("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?", (pw_hash, salt, user["id"]))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                    return

                if path == "/api/templates/versions":
                    body = self.read_json()
                    tpl = body.get("template")
                    max_ver = conn.execute("SELECT COALESCE(MAX(version_number), 0) as m FROM template_versions").fetchone()["m"]
                    next_ver = max_ver + 1
                    vid = f"tpl-v{next_ver}-{uuid.uuid4().hex[:8]}"
                    ts = now_iso()
                    tpl["versionId"] = vid
                    tpl["versionNumber"] = next_ver
                    tpl["versionNote"] = (body.get("versionNote") or f"Template v{next_ver}").strip()
                    tpl["createdAt"] = ts
                    conn.execute("UPDATE template_versions SET is_active = 0")
                    conn.execute(
                        "INSERT INTO template_versions (version_id, version_number, version_note, config_json, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
                        (vid, next_ver, tpl["versionNote"], json.dumps(tpl), ts),
                    )
                    conn.commit()
                    self.send_json(201, {"template": tpl})
                    return

                if path.startswith("/api/templates/versions/") and path.endswith("/activate"):
                    vid = urllib.parse.unquote(path.split("/api/templates/versions/", 1)[1].rsplit("/activate", 1)[0])
                    row = conn.execute("SELECT config_json FROM template_versions WHERE version_id = ?", (vid,)).fetchone()
                    if not row:
                        self.send_json(404, {"error": "Template version not found."})
                        return
                    conn.execute("UPDATE template_versions SET is_active = 0")
                    conn.execute("UPDATE template_versions SET is_active = 1 WHERE version_id = ?", (vid,))
                    conn.commit()
                    self.send_json(200, {"template": json.loads(row["config_json"])})
                    return

                if path == "/api/invoices":
                    body = self.read_json()
                    inv = body.get("invoice", {})
                    num = (inv.get("invoiceNumber") or "").strip()
                    if not num:
                        self.send_json(400, {"error": "Invoice number is required."})
                        return
                    if conn.execute("SELECT id FROM invoices WHERE UPPER(invoice_number) = UPPER(?)", (num,)).fetchone():
                        self.send_json(409, {"error": f'Invoice number "{num}" already exists.'})
                        return
                    inv_id = inv.get("id") or str(uuid.uuid4())
                    ts = now_iso()
                    snap = inv.get("templateSnapshot") or ensure_active_template(conn)
                    totals = compute_totals(inv.get("lineItems", []), inv.get("discount", 0), inv.get("otherCharges", 0))
                    record = {
                        **inv,
                        "id": inv_id,
                        "invoiceNumber": num,
                        "templateVersionId": snap["versionId"],
                        "templateSnapshot": snap,
                        "totals": totals,
                        "createdAt": inv.get("createdAt") or ts,
                        "updatedAt": ts,
                    }
                    conn.execute(
                        """INSERT INTO invoices (
                          id, invoice_number, status, is_locked, template_version_id, template_snapshot_json,
                          customer_name, customer_json, meta_json, property_details_json, line_items_json,
                          discount, other_charges, payment_details_json, notes, totals_json, total_due, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            record["id"], record["invoiceNumber"], record.get("status", "draft"),
                            1 if record.get("isLocked") else 0, record["templateVersionId"], json.dumps(snap),
                            record.get("customer", {}).get("name", ""), json.dumps(record.get("customer", {})),
                            json.dumps(record.get("meta", {})), json.dumps(record.get("propertyDetails", {})),
                            json.dumps(record.get("lineItems", [])), float(record.get("discount", 0) or 0),
                            float(record.get("otherCharges", 0) or 0), json.dumps(record.get("paymentDetails", {})),
                            record.get("notes", ""), json.dumps(totals), totals["totalDue"],
                            record["createdAt"], record["updatedAt"],
                        ),
                    )
                    conn.commit()
                    self.send_json(201, {"invoice": record})
                    return

                if path.startswith("/api/invoices/") and path.endswith("/lock"):
                    inv_id = urllib.parse.unquote(path.split("/api/invoices/", 1)[1].rsplit("/lock", 1)[0])
                    body = self.read_json()
                    conn.execute("UPDATE invoices SET is_locked = ?, updated_at = ? WHERE id = ?", (1 if body.get("isLocked") else 0, now_iso(), inv_id))
                    conn.commit()
                    row = conn.execute("SELECT * FROM invoices WHERE id = ?", (inv_id,)).fetchone()
                    self.send_json(200, {"invoice": row_to_invoice(row)})
                    return

                if path.startswith("/api/invoices/") and path.endswith("/archive"):
                    inv_id = urllib.parse.unquote(path.split("/api/invoices/", 1)[1].rsplit("/archive", 1)[0])
                    body = self.read_json()
                    status = "archived" if body.get("archived") else "draft"
                    conn.execute("UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?", (status, now_iso(), inv_id))
                    conn.commit()
                    row = conn.execute("SELECT * FROM invoices WHERE id = ?", (inv_id,)).fetchone()
                    self.send_json(200, {"invoice": row_to_invoice(row)})
                    return

                if path.startswith("/api/invoices/") and path.endswith("/duplicate"):
                    inv_id = urllib.parse.unquote(path.split("/api/invoices/", 1)[1].rsplit("/duplicate", 1)[0])
                    row = conn.execute("SELECT * FROM invoices WHERE id = ?", (inv_id,)).fetchone()
                    if not row:
                        self.send_json(404, {"error": "Source invoice not found."})
                        return
                    src = row_to_invoice(row)
                    tpl = ensure_active_template(conn)
                    nums = [r["invoice_number"] for r in conn.execute("SELECT invoice_number FROM invoices").fetchall()]
                    new_num = generate_next_number(nums, tpl["invoiceNumberPrefix"])
                    ts = now_iso()
                    today = datetime.date.today().isoformat()
                    due = (datetime.date.today() + datetime.timedelta(days=7)).isoformat()
                    dup = {
                        **src,
                        "id": str(uuid.uuid4()),
                        "invoiceNumber": new_num,
                        "status": "draft",
                        "isLocked": False,
                        "meta": {**src["meta"], "invoiceDate": today, "dueDate": due},
                        "createdAt": ts,
                        "updatedAt": ts,
                    }
                    conn.execute(
                        """INSERT INTO invoices (
                          id, invoice_number, status, is_locked, template_version_id, template_snapshot_json,
                          customer_name, customer_json, meta_json, property_details_json, line_items_json,
                          discount, other_charges, payment_details_json, notes, totals_json, total_due, created_at, updated_at
                        ) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            dup["id"], dup["invoiceNumber"], "draft", dup["templateVersionId"],
                            json.dumps(dup["templateSnapshot"]), dup["customer"].get("name", ""),
                            json.dumps(dup["customer"]), json.dumps(dup["meta"]),
                            json.dumps(dup["propertyDetails"]), json.dumps(dup["lineItems"]),
                            float(dup.get("discount", 0) or 0), float(dup.get("otherCharges", 0) or 0),
                            json.dumps(dup["paymentDetails"]), dup.get("notes", ""),
                            json.dumps(dup["totals"]), dup["totals"]["totalDue"], dup["createdAt"], dup["updatedAt"],
                        ),
                    )
                    conn.commit()
                    self.send_json(201, {"invoice": dup})
                    return

                if path == "/api/customers":
                    body = self.read_json()
                    c = body.get("customer", body)
                    cid = c.get("id") or str(uuid.uuid4())
                    ts = now_iso()
                    ex = conn.execute("SELECT version, created_at FROM customers WHERE id = ?", (cid,)).fetchone()
                    ver = (int(ex["version"]) + 1) if ex else 1
                    created = ex["created_at"] if ex else (c.get("createdAt") or ts)
                    record = {
                        "id": cid,
                        "name": (c.get("name") or "").strip(),
                        "address": (c.get("address") or "").strip(),
                        "gstin": (c.get("gstin") or "").strip().upper(),
                        "phone": (c.get("phone") or "").strip(),
                        "email": (c.get("email") or "").strip(),
                        "notes": (c.get("notes") or "").strip(),
                        "version": ver,
                        "deviceId": c.get("deviceId") or "pc-primary",
                        "syncStatus": "synced",
                        "deletedAt": None,
                        "createdAt": created,
                        "updatedAt": ts,
                    }
                    conn.execute(
                        """INSERT OR REPLACE INTO customers
                           (id, name, address, gstin, phone, email, notes, version, device_id, deleted_at, created_at, updated_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)""",
                        (
                            record["id"], record["name"], record["address"], record["gstin"],
                            record["phone"], record["email"], record["notes"], ver,
                            record["deviceId"], created, ts,
                        ),
                    )
                    conn.commit()
                    self.send_json(201, {"customer": record})
                    return

                if path == "/api/payments":
                    body = self.read_json()
                    p = body.get("payment", body)
                    amt = float(p.get("amount") or 0)
                    if amt <= 0:
                        self.send_json(400, {"error": "Payment amount must be greater than zero."})
                        return
                    pid = p.get("id") or str(uuid.uuid4())
                    ts = now_iso()
                    ex = conn.execute("SELECT * FROM payments WHERE id = ?", (pid,)).fetchone()
                    if ex:
                        self.send_json(200, {"payment": row_to_payment(ex)})
                        return
                    record = {
                        "id": pid,
                        "invoiceId": p.get("invoiceId") or "",
                        "invoiceNumber": p.get("invoiceNumber") or "",
                        "customerId": p.get("customerId"),
                        "customerName": p.get("customerName") or "",
                        "amount": round(amt, 2),
                        "method": p.get("method") or "Bank Transfer",
                        "paymentDate": p.get("paymentDate") or datetime.date.today().isoformat(),
                        "referenceNo": (p.get("referenceNo") or "").strip(),
                        "notes": (p.get("notes") or "").strip(),
                        "deviceId": p.get("deviceId") or "pc-primary",
                        "version": 1,
                        "syncStatus": "synced",
                        "createdAt": p.get("createdAt") or ts,
                        "updatedAt": ts,
                    }
                    conn.execute(
                        """INSERT INTO payments
                           (id, invoice_id, invoice_number, customer_id, customer_name, amount, method, payment_date, reference_no, notes, device_id, version, created_at, updated_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
                        (
                            record["id"], record["invoiceId"], record["invoiceNumber"], record["customerId"],
                            record["customerName"], record["amount"], record["method"], record["paymentDate"],
                            record["referenceNo"], record["notes"], record["deviceId"], record["createdAt"], record["updatedAt"],
                        ),
                    )
                    conn.commit()
                    self.send_json(201, {"payment": record})
                    return

                if path == "/api/device/pairing-token":
                    token = secrets.token_urlsafe(18)
                    ts = now_iso()
                    exp = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=10)).isoformat().replace("+00:00", "Z")
                    conn.execute("DELETE FROM pairing_tokens WHERE used = 1 OR expires_at < ?", (ts,))
                    conn.execute("INSERT INTO pairing_tokens (token, expires_at, used, created_at) VALUES (?, ?, 0, ?)", (token, exp, ts))
                    conn.commit()
                    lan_ip = get_local_ip()
                    hostname = socket.gethostname()
                    mdns_host = hostname if hostname.lower().endswith(".local") else f"{hostname}.local"
                    https_url = f"https://{lan_ip}:{HTTPS_PORT}" if lan_ip else f"https://localhost:{HTTPS_PORT}"
                    http_url = f"http://{lan_ip}:{HTTP_PORT}" if lan_ip else f"http://localhost:{HTTP_PORT}"
                    ca_path = CERT_DIR / "ca.crt"
                    if not ca_path.is_file():
                        ensure_local_tls_certs(CERT_DIR, lan_ip)
                    self.send_json(
                        201,
                        {
                            "pairingToken": token,
                            "expiresAt": exp,
                            "httpsUrl": https_url,
                            "httpUrl": http_url,
                            "hostnameUrl": f"https://{mdns_host}:{HTTPS_PORT}",
                            "caCertUrl": f"{http_url}/ca.crt",
                            "caFingerprint": get_cert_sha256_fingerprint(ca_path),
                        },
                    )
                    return

                if path == "/api/device/pair":
                    body = self.read_json()
                    ptoken = (body.get("pairingToken") or "").strip()
                    dev_id = (body.get("deviceId") or str(uuid.uuid4())).strip()
                    dev_name = (body.get("deviceName") or "Mobile Device").strip()
                    dev_type = (body.get("deviceType") or "mobile").strip()
                    ts = now_iso()
                    prow = conn.execute("SELECT * FROM pairing_tokens WHERE token = ? AND used = 0", (ptoken,)).fetchone()
                    if not prow or prow["expires_at"] <= ts:
                        self.send_json(401, {"error": "Pairing code is invalid or expired. Generate a new QR code on your PC."})
                        return
                    conn.execute("UPDATE pairing_tokens SET used = 1 WHERE token = ?", (ptoken,))
                    ex_dev = conn.execute("SELECT * FROM devices WHERE device_id = ?", (dev_id,)).fetchone()
                    if ex_dev and ex_dev["reserved_range_start"] is not None:
                        r_start, r_end = int(ex_dev["reserved_range_start"]), int(ex_dev["reserved_range_end"])
                    else:
                        r_start, r_end = allocate_device_number_range(conn, 100)
                    raw_dev_token = secrets.token_hex(32)
                    tok_hash = hashlib.sha256(raw_dev_token.encode("utf-8")).hexdigest()
                    conn.execute(
                        """INSERT OR REPLACE INTO devices
                           (device_id, device_name, device_type, token_hash, status, last_sync_at, reserved_range_start, reserved_range_end, created_at)
                           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)""",
                        (dev_id, dev_name, dev_type, tok_hash, ts, r_start, r_end, ex_dev["created_at"] if ex_dev else ts),
                    )
                    conn.commit()
                    self.send_json(
                        200,
                        {
                            "deviceId": dev_id,
                            "deviceToken": raw_dev_token,
                            "reservedRangeStart": r_start,
                            "reservedRangeEnd": r_end,
                            "activeTemplate": ensure_active_template(conn),
                        },
                    )
                    return

                if path.startswith("/api/devices/") and path.endswith("/revoke"):
                    did = urllib.parse.unquote(path.split("/api/devices/", 1)[1].rsplit("/revoke", 1)[0])
                    conn.execute("UPDATE devices SET status = 'revoked' WHERE device_id = ?", (did,))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                    return

                if path.startswith("/api/devices/") and path.endswith("/activate"):
                    did = urllib.parse.unquote(path.split("/api/devices/", 1)[1].rsplit("/activate", 1)[0])
                    conn.execute("UPDATE devices SET status = 'active' WHERE device_id = ?", (did,))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                    return

                if path == "/api/sync/push":
                    dev = self.get_authenticated_device(conn)
                    if not dev:
                        self.send_json(401, {"error": "Device not authorized or revoked."})
                        return
                    body = self.read_json()
                    ops = body.get("operations") or []
                    acknowledged_ids: list[str] = []
                    number_mappings: dict[str, str] = {}
                    conflicts_out: list[dict] = []
                    ts = now_iso()

                    for op in ops:
                        op_id = op.get("id")
                        etype = op.get("entityType")
                        otype = op.get("operationType")
                        rid = op.get("recordId")
                        payload = op.get("payload") or {}
                        rec_ver = int(op.get("recordVersion") or 1)

                        if etype == "payment":
                            ex = conn.execute("SELECT id FROM payments WHERE id = ?", (rid,)).fetchone()
                            if not ex:
                                conn.execute(
                                    """INSERT INTO payments
                                       (id, invoice_id, invoice_number, customer_id, customer_name, amount, method, payment_date, reference_no, notes, device_id, version, created_at, updated_at)
                                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
                                    (
                                        rid, payload.get("invoiceId", ""), payload.get("invoiceNumber", ""),
                                        payload.get("customerId"), payload.get("customerName", ""),
                                        float(payload.get("amount") or 0), payload.get("method", "Bank Transfer"),
                                        payload.get("paymentDate", ts[:10]), payload.get("referenceNo", ""),
                                        payload.get("notes", ""), dev["device_id"],
                                        payload.get("createdAt") or ts, payload.get("updatedAt") or ts,
                                    ),
                                )
                            acknowledged_ids.append(op_id)
                            continue

                        if etype == "customer":
                            if otype == "delete":
                                conn.execute("UPDATE customers SET deleted_at = ?, updated_at = ? WHERE id = ?", (ts, ts, rid))
                            else:
                                ex = conn.execute("SELECT * FROM customers WHERE id = ?", (rid,)).fetchone()
                                if ex and int(ex["version"] or 1) >= rec_ver and (ex["device_id"] or "") != dev["device_id"] and (ex["updated_at"] or "") > (payload.get("updatedAt") or ""):
                                    cid = str(uuid.uuid4())
                                    c_rec = {
                                        "id": cid,
                                        "entityType": "customer",
                                        "recordId": rid,
                                        "recordLabel": payload.get("name") or ex["name"],
                                        "localVersion": rec_ver,
                                        "serverVersion": int(ex["version"] or 1),
                                        "localPayload": payload,
                                        "serverPayload": row_to_customer(ex),
                                        "detectedAt": ts,
                                    }
                                    conn.execute(
                                        """INSERT INTO conflicts (id, entity_type, record_id, record_label, local_version, server_version, local_payload_json, server_payload_json, detected_at)
                                           VALUES (?, 'customer', ?, ?, ?, ?, ?, ?, ?)""",
                                        (cid, rid, c_rec["recordLabel"], rec_ver, c_rec["serverVersion"], json.dumps(payload), json.dumps(c_rec["serverPayload"]), ts),
                                    )
                                    conflicts_out.append(c_rec)
                                else:
                                    conn.execute(
                                        """INSERT OR REPLACE INTO customers
                                           (id, name, address, gstin, phone, email, notes, version, device_id, deleted_at, created_at, updated_at)
                                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                                        (
                                            rid, payload.get("name", ""), payload.get("address", ""), payload.get("gstin", ""),
                                            payload.get("phone", ""), payload.get("email", ""), payload.get("notes", ""),
                                            rec_ver, dev["device_id"], payload.get("deletedAt"),
                                            payload.get("createdAt") or ts, payload.get("updatedAt") or ts,
                                        ),
                                    )
                            acknowledged_ids.append(op_id)
                            continue

                        if etype == "template":
                            ex = conn.execute("SELECT version_id FROM template_versions WHERE version_id = ?", (rid,)).fetchone()
                            if not ex:
                                conn.execute(
                                    "INSERT INTO template_versions (version_id, version_number, version_note, config_json, is_active, created_at) VALUES (?, ?, ?, ?, 0, ?)",
                                    (rid, int(payload.get("versionNumber") or 1), payload.get("versionNote", "Mobile template"), json.dumps(payload), payload.get("createdAt") or ts),
                                )
                            acknowledged_ids.append(op_id)
                            continue

                        if etype == "invoice":
                            if otype == "delete":
                                conn.execute("UPDATE invoices SET deleted_at = ?, updated_at = ? WHERE id = ?", (ts, ts, rid))
                                acknowledged_ids.append(op_id)
                                continue
                            if otype == "lock":
                                conn.execute("UPDATE invoices SET is_locked = ?, version = ?, updated_at = ? WHERE id = ?", (1 if payload.get("isLocked") else 0, rec_ver, ts, rid))
                                acknowledged_ids.append(op_id)
                                continue
                            if otype == "archive":
                                conn.execute("UPDATE invoices SET status = ?, version = ?, updated_at = ? WHERE id = ?", ("archived" if payload.get("archived") else "draft", rec_ver, ts, rid))
                                acknowledged_ids.append(op_id)
                                continue

                            ex = conn.execute("SELECT * FROM invoices WHERE id = ?", (rid,)).fetchone()
                            if ex:
                                ex_inv = row_to_invoice(ex)
                                # Financial conflict check: never silently overwrite a locked/issued invoice or newer server edit from another device
                                if ex_inv["isLocked"] or (
                                    int(ex_inv.get("version") or 1) >= rec_ver
                                    and (ex_inv.get("deviceId") or "") != dev["device_id"]
                                    and (ex_inv.get("updatedAt") or "") > (payload.get("updatedAt") or "")
                                ):
                                    cid = str(uuid.uuid4())
                                    c_rec = {
                                        "id": cid,
                                        "entityType": "invoice",
                                        "recordId": rid,
                                        "recordLabel": payload.get("invoiceNumber") or ex_inv["invoiceNumber"],
                                        "localVersion": rec_ver,
                                        "serverVersion": int(ex_inv.get("version") or 1),
                                        "localPayload": payload,
                                        "serverPayload": ex_inv,
                                        "detectedAt": ts,
                                    }
                                    conn.execute(
                                        """INSERT INTO conflicts (id, entity_type, record_id, record_label, local_version, server_version, local_payload_json, server_payload_json, detected_at)
                                           VALUES (?, 'invoice', ?, ?, ?, ?, ?, ?, ?)""",
                                        (cid, rid, c_rec["recordLabel"], rec_ver, c_rec["serverVersion"], json.dumps(payload), json.dumps(ex_inv), ts),
                                    )
                                    conflicts_out.append(c_rec)
                                    acknowledged_ids.append(op_id)
                                    continue

                            inv_num = (payload.get("invoiceNumber") or "").strip()
                            if payload.get("localDraftNumber"):
                                tpl = ensure_active_template(conn)
                                existing_nums = [r["invoice_number"] for r in conn.execute("SELECT invoice_number FROM invoices").fetchall()]
                                inv_num = generate_next_number(existing_nums, tpl["invoiceNumberPrefix"])
                                number_mappings[rid] = inv_num
                            elif not ex:
                                dup = conn.execute("SELECT id FROM invoices WHERE UPPER(invoice_number) = UPPER(?) AND id != ?", (inv_num, rid)).fetchone()
                                if dup:
                                    tpl = ensure_active_template(conn)
                                    existing_nums = [r["invoice_number"] for r in conn.execute("SELECT invoice_number FROM invoices").fetchall()]
                                    inv_num = generate_next_number(existing_nums, tpl["invoiceNumberPrefix"])
                                    number_mappings[rid] = inv_num

                            totals = compute_totals(payload.get("lineItems", []), payload.get("discount", 0), payload.get("otherCharges", 0))
                            snap = payload.get("templateSnapshot") or ensure_active_template(conn)
                            conn.execute(
                                """INSERT OR REPLACE INTO invoices (
                                  id, invoice_number, status, is_locked, template_version_id, template_snapshot_json,
                                  customer_id, customer_name, customer_json, meta_json, property_details_json, line_items_json,
                                  discount, other_charges, payment_details_json, notes, totals_json, total_due, version, device_id, deleted_at, created_at, updated_at
                                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                                (
                                    rid, inv_num, payload.get("status", "draft"), 1 if payload.get("isLocked") else 0,
                                    snap["versionId"], json.dumps(snap), payload.get("customerId"),
                                    (payload.get("customer") or {}).get("name", ""), json.dumps(payload.get("customer") or {}),
                                    json.dumps(payload.get("meta") or {}), json.dumps(payload.get("propertyDetails") or {}),
                                    json.dumps(payload.get("lineItems") or []), float(payload.get("discount") or 0),
                                    float(payload.get("otherCharges") or 0), json.dumps(payload.get("paymentDetails") or {}),
                                    payload.get("notes") or "", json.dumps(totals), totals["totalDue"],
                                    rec_ver, dev["device_id"], payload.get("deletedAt"),
                                    payload.get("createdAt") or ts, payload.get("updatedAt") or ts,
                                ),
                            )
                            acknowledged_ids.append(op_id)

                    conn.execute(
                        "INSERT INTO sync_logs (id, device_id, direction, summary, created_at) VALUES (?, ?, 'push', ?, ?)",
                        (str(uuid.uuid4()), dev["device_id"], f"ack={len(acknowledged_ids)}, conflicts={len(conflicts_out)}", ts),
                    )
                    conn.execute("UPDATE devices SET last_sync_at = ? WHERE device_id = ?", (ts, dev["device_id"]))
                    conn.commit()
                    self.send_json(
                        200,
                        {
                            "ok": True,
                            "acknowledgedIds": acknowledged_ids,
                            "numberMappings": number_mappings,
                            "conflicts": conflicts_out,
                            "serverTime": ts,
                        },
                    )
                    return

                if path.startswith("/api/conflicts/") and path.endswith("/resolve"):
                    cid = urllib.parse.unquote(path.split("/api/conflicts/", 1)[1].rsplit("/resolve", 1)[0])
                    body = self.read_json()
                    resolution = body.get("resolution") or "keep_server"
                    crow = conn.execute("SELECT * FROM conflicts WHERE id = ?", (cid,)).fetchone()
                    if not crow:
                        self.send_json(404, {"error": "Conflict not found."})
                        return
                    ts = now_iso()
                    local_payload = json.loads(crow["local_payload_json"])
                    if crow["entity_type"] == "invoice":
                        if resolution == "keep_local":
                            snap = local_payload.get("templateSnapshot") or ensure_active_template(conn)
                            totals = compute_totals(local_payload.get("lineItems", []), local_payload.get("discount", 0), local_payload.get("otherCharges", 0))
                            new_ver = max(int(crow["local_version"]), int(crow["server_version"])) + 1
                            conn.execute(
                                """UPDATE invoices SET
                                  status = ?, is_locked = ?, customer_id = ?, customer_name = ?, customer_json = ?,
                                  meta_json = ?, property_details_json = ?, line_items_json = ?,
                                  discount = ?, other_charges = ?, payment_details_json = ?, notes = ?,
                                  totals_json = ?, total_due = ?, version = ?, updated_at = ?
                                 WHERE id = ?""",
                                (
                                    local_payload.get("status", "draft"), 1 if local_payload.get("isLocked") else 0,
                                    local_payload.get("customerId"), (local_payload.get("customer") or {}).get("name", ""),
                                    json.dumps(local_payload.get("customer") or {}), json.dumps(local_payload.get("meta") or {}),
                                    json.dumps(local_payload.get("propertyDetails") or {}), json.dumps(local_payload.get("lineItems") or []),
                                    float(local_payload.get("discount") or 0), float(local_payload.get("otherCharges") or 0),
                                    json.dumps(local_payload.get("paymentDetails") or {}), local_payload.get("notes") or "",
                                    json.dumps(totals), totals["totalDue"], new_ver, ts, crow["record_id"],
                                ),
                            )
                        elif resolution == "create_copy":
                            tpl = ensure_active_template(conn)
                            nums = [r["invoice_number"] for r in conn.execute("SELECT invoice_number FROM invoices").fetchall()]
                            new_num = generate_next_number(nums, tpl["invoiceNumberPrefix"])
                            snap = local_payload.get("templateSnapshot") or tpl
                            totals = compute_totals(local_payload.get("lineItems", []), local_payload.get("discount", 0), local_payload.get("otherCharges", 0))
                            conn.execute(
                                """INSERT INTO invoices (
                                  id, invoice_number, status, is_locked, template_version_id, template_snapshot_json,
                                  customer_id, customer_name, customer_json, meta_json, property_details_json, line_items_json,
                                  discount, other_charges, payment_details_json, notes, totals_json, total_due, version, device_id, created_at, updated_at
                                ) VALUES (?, ?, 'draft', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'pc-primary', ?, ?)""",
                                (
                                    str(uuid.uuid4()), new_num, snap["versionId"], json.dumps(snap),
                                    local_payload.get("customerId"), (local_payload.get("customer") or {}).get("name", ""),
                                    json.dumps(local_payload.get("customer") or {}), json.dumps(local_payload.get("meta") or {}),
                                    json.dumps(local_payload.get("propertyDetails") or {}), json.dumps(local_payload.get("lineItems") or []),
                                    float(local_payload.get("discount") or 0), float(local_payload.get("otherCharges") or 0),
                                    json.dumps(local_payload.get("paymentDetails") or {}), local_payload.get("notes") or "",
                                    json.dumps(totals), totals["totalDue"], ts, ts,
                                ),
                            )
                    conn.execute("UPDATE conflicts SET resolved_at = ?, resolution = ? WHERE id = ?", (ts, resolution, cid))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                    return

                if path == "/api/desktop/show-window":
                    _show_active_window()
                    self.send_json(200, {"ok": True})
                    return

                if path == "/api/desktop/settings":
                    body = self.read_json()
                    cfg = get_app_secrets()
                    if "minimizeToTray" in body:
                        cfg["minimizeToTray"] = bool(body.get("minimizeToTray"))
                    save_secrets(SECRETS_PATH, cfg)
                    if "autoStart" in body:
                        set_windows_autostart(bool(body.get("autoStart")))
                    self.send_json(200, {"ok": True})
                    return

                if path == "/api/backup/create-file":
                    dest = create_rotated_backup(conn)
                    self.send_json(201, {"fileName": dest.name, "path": str(dest), "size": dest.stat().st_size})
                    return

                if path == "/api/backup/restore":
                    body = self.read_json()
                    inv_added = 0
                    cust_added = 0
                    pay_added = 0
                    for c in body.get("customers") or []:
                        if not conn.execute("SELECT id FROM customers WHERE id = ?", (c["id"],)).fetchone():
                            conn.execute(
                                """INSERT INTO customers (id, name, address, gstin, phone, email, notes, version, device_id, deleted_at, created_at, updated_at)
                                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                                (c["id"], c.get("name", ""), c.get("address", ""), c.get("gstin", ""), c.get("phone", ""), c.get("email", ""), c.get("notes", ""), int(c.get("version") or 1), c.get("deviceId", "pc-primary"), c.get("deletedAt"), c.get("createdAt") or now_iso(), c.get("updatedAt") or now_iso()),
                            )
                            cust_added += 1
                    for inv in body.get("invoices") or []:
                        if not conn.execute("SELECT id FROM invoices WHERE id = ?", (inv["id"],)).fetchone():
                            snap = inv.get("templateSnapshot") or ensure_active_template(conn)
                            totals = inv.get("totals") or compute_totals(inv.get("lineItems", []), inv.get("discount", 0), inv.get("otherCharges", 0))
                            conn.execute(
                                """INSERT INTO invoices (
                                  id, invoice_number, status, is_locked, template_version_id, template_snapshot_json,
                                  customer_id, customer_name, customer_json, meta_json, property_details_json, line_items_json,
                                  discount, other_charges, payment_details_json, notes, totals_json, total_due, version, device_id, deleted_at, created_at, updated_at
                                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                                (
                                    inv["id"], inv["invoiceNumber"], inv.get("status", "draft"), 1 if inv.get("isLocked") else 0,
                                    snap["versionId"], json.dumps(snap), inv.get("customerId"),
                                    (inv.get("customer") or {}).get("name", ""), json.dumps(inv.get("customer") or {}),
                                    json.dumps(inv.get("meta") or {}), json.dumps(inv.get("propertyDetails") or {}),
                                    json.dumps(inv.get("lineItems") or []), float(inv.get("discount") or 0),
                                    float(inv.get("otherCharges") or 0), json.dumps(inv.get("paymentDetails") or {}),
                                    inv.get("notes") or "", json.dumps(totals), float(totals.get("totalDue") or 0),
                                    int(inv.get("version") or 1), inv.get("deviceId", "pc-primary"), inv.get("deletedAt"),
                                    inv.get("createdAt") or now_iso(), inv.get("updatedAt") or now_iso(),
                                ),
                            )
                            inv_added += 1
                    for p in body.get("payments") or []:
                        if not conn.execute("SELECT id FROM payments WHERE id = ?", (p["id"],)).fetchone():
                            conn.execute(
                                """INSERT INTO payments (id, invoice_id, invoice_number, customer_id, customer_name, amount, method, payment_date, reference_no, notes, device_id, version, created_at, updated_at)
                                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)""",
                                (p["id"], p["invoiceId"], p["invoiceNumber"], p.get("customerId"), p.get("customerName", ""), float(p.get("amount") or 0), p.get("method", "Bank Transfer"), p.get("paymentDate", now_iso()[:10]), p.get("referenceNo", ""), p.get("notes", ""), p.get("deviceId", "pc-primary"), p.get("createdAt") or now_iso(), p.get("updatedAt") or now_iso()),
                            )
                            pay_added += 1
                    conn.commit()
                    self.send_json(200, {"invoicesAdded": inv_added, "customersAdded": cust_added, "paymentsAdded": pay_added})
                    return

                self.send_json(404, {"error": "Not found"})
            finally:
                conn.close()

    def do_PUT(self) -> None:
        if not self.is_loopback_client():
            self.send_json(403, {"error": "Administrative endpoint is restricted to Primary PC."})
            return
        path = urllib.parse.urlparse(self.path).path
        if not path.startswith("/api/invoices/"):
            self.send_json(404, {"error": "Not found"})
            return
        inv_id = urllib.parse.unquote(path.split("/api/invoices/", 1)[1])

        with DB_LOCK:
            conn = get_db()
            try:
                # Public-facing desktop app: no authentication gate required
                existing_row = conn.execute("SELECT * FROM invoices WHERE id = ?", (inv_id,)).fetchone()
                if not existing_row:
                    self.send_json(404, {"error": "Invoice not found."})
                    return
                existing = row_to_invoice(existing_row)
                if existing["isLocked"]:
                    self.send_json(423, {"error": "This invoice is locked. Unlock it before saving edits."})
                    return
                body = self.read_json()
                inv = body.get("invoice", {})
                num = (inv.get("invoiceNumber") or "").strip()
                if num.upper() != existing["invoiceNumber"].upper():
                    if conn.execute("SELECT id FROM invoices WHERE UPPER(invoice_number) = UPPER(?) AND id != ?", (num, inv_id)).fetchone():
                        self.send_json(409, {"error": f'Invoice number "{num}" already exists.'})
                        return
                totals = compute_totals(inv.get("lineItems", []), inv.get("discount", 0), inv.get("otherCharges", 0))
                ts = now_iso()
                snap = inv.get("templateSnapshot") or existing["templateSnapshot"]
                updated = {
                    **inv,
                    "id": inv_id,
                    "invoiceNumber": num,
                    "templateVersionId": inv.get("templateVersionId") or existing["templateVersionId"],
                    "templateSnapshot": snap,
                    "totals": totals,
                    "createdAt": existing["createdAt"],
                    "updatedAt": ts,
                }
                conn.execute(
                    """UPDATE invoices SET
                      invoice_number = ?, status = ?, is_locked = ?, template_version_id = ?, template_snapshot_json = ?,
                      customer_name = ?, customer_json = ?, meta_json = ?, property_details_json = ?, line_items_json = ?,
                      discount = ?, other_charges = ?, payment_details_json = ?, notes = ?, totals_json = ?, total_due = ?, updated_at = ?
                     WHERE id = ?""",
                    (
                        updated["invoiceNumber"], updated.get("status", "draft"),
                        1 if updated.get("isLocked") else 0, updated["templateVersionId"], json.dumps(snap),
                        updated.get("customer", {}).get("name", ""), json.dumps(updated.get("customer", {})),
                        json.dumps(updated.get("meta", {})), json.dumps(updated.get("propertyDetails", {})),
                        json.dumps(updated.get("lineItems", [])), float(updated.get("discount", 0) or 0),
                        float(updated.get("otherCharges", 0) or 0), json.dumps(updated.get("paymentDetails", {})),
                        updated.get("notes", ""), json.dumps(totals), totals["totalDue"], ts, inv_id,
                    ),
                )
                conn.commit()
                self.send_json(200, {"invoice": updated})
            finally:
                conn.close()

    def do_DELETE(self) -> None:
        if not self.is_loopback_client():
            self.send_json(403, {"error": "Administrative endpoint is restricted to Primary PC."})
            return
        path = urllib.parse.urlparse(self.path).path

        with DB_LOCK:
            conn = get_db()
            try:
                if path.startswith("/api/customers/"):
                    cid = urllib.parse.unquote(path.split("/api/customers/", 1)[1])
                    conn.execute("UPDATE customers SET deleted_at = ?, updated_at = ? WHERE id = ?", (now_iso(), now_iso(), cid))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                    return
                if path.startswith("/api/invoices/"):
                    inv_id = urllib.parse.unquote(path.split("/api/invoices/", 1)[1])
                    row = conn.execute("SELECT id FROM invoices WHERE id = ?", (inv_id,)).fetchone()
                    if not row:
                        self.send_json(404, {"error": "Invoice not found."})
                        return
                    conn.execute("DELETE FROM invoices WHERE id = ?", (inv_id,))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                    return
                self.send_json(404, {"error": "Not found"})
            finally:
                conn.close()


class ReusableTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, request, client_address) -> None:
        _, exc, _ = sys.exc_info()
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ssl.SSLError, OSError)):
            return
        super().handle_error(request, client_address)


class ReusableHTTPSServer(ReusableTCPServer):
    """Threaded HTTPS server that performs TLS handshakes per worker thread instead of blocking accept()."""

    def __init__(self, server_address: tuple[str, int], RequestHandlerClass, ssl_context: ssl.SSLContext):
        self.ssl_context = ssl_context
        super().__init__(server_address, RequestHandlerClass)

    def process_request_thread(self, request, client_address) -> None:
        try:
            request.settimeout(15)
            wrapped = self.ssl_context.wrap_socket(request, server_side=True, do_handshake_on_connect=False)
            wrapped.do_handshake()
            wrapped.settimeout(30)
        except (ssl.SSLError, OSError):
            try:
                request.close()
            except Exception:
                pass
            return
        super().process_request_thread(wrapped, client_address)


class DesktopApi:
    def __init__(self) -> None:
        self._window: webview.Window | None = None
        self._maximized = False
        self._restore_bounds: tuple[int, int, int, int] | None = None
        self.force_quit = False

    def attach(self, window: webview.Window) -> None:
        self._window = window

    def minimize(self) -> None:
        if self._window:
            self._window.minimize()

    def toggle_maximize(self) -> bool:
        if not self._window:
            return False
        form = getattr(self._window, "native", None)
        if form is not None and sys.platform == "win32":
            import webview.platforms.winforms as wf

            result_holder = [self._maximized]

            def _toggle() -> None:
                if not self._maximized:
                    self._restore_bounds = (
                        form.Location.X,
                        form.Location.Y,
                        form.Size.Width,
                        form.Size.Height,
                    )
                    wa = wf.WinForms.Screen.FromControl(form).WorkingArea
                    form.WindowState = wf.WinForms.FormWindowState.Normal
                    form.Location = wf.Point(wa.X, wa.Y)
                    form.Size = wf.Size(wa.Width, wa.Height)
                    self._maximized = True
                else:
                    form.WindowState = wf.WinForms.FormWindowState.Normal
                    if self._restore_bounds:
                        rx, ry, rw, rh = self._restore_bounds
                        form.Location = wf.Point(rx, ry)
                        form.Size = wf.Size(rw, rh)
                    self._maximized = False
                result_holder[0] = self._maximized

            if form.InvokeRequired:
                form.Invoke(wf.Func[wf.Type](_toggle))
            else:
                _toggle()
            return result_holder[0]

        if self._maximized:
            self._window.restore()
            self._maximized = False
        else:
            self._window.maximize()
            self._maximized = True
        return self._maximized

    def close(self) -> None:
        if self._window:
            cfg = get_app_secrets()
            if not self.force_quit and cfg.get("minimizeToTray", False) and pystray is not None and sys.platform != "darwin":
                self._window.hide()
            else:
                self.force_quit = True
                self._window.destroy()

    def save_pdf_file(self, filename: str, base64_data: str) -> bool:
        if not self._window:
            return False
        result = self._window.create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename=filename,
            file_types=("PDF Files (*.pdf)",),
        )
        if not result:
            return False
        target = result[0] if isinstance(result, (list, tuple)) else result
        if not target:
            return False
        Path(target).write_bytes(base64.b64decode(base64_data))
        return True

    def print_page(self) -> bool:
        if not self._window:
            return False
        form = getattr(self._window, "native", None)
        if form is not None and sys.platform == "win32":
            try:
                import webview.platforms.winforms as wf

                printed = [False]

                def _show_print() -> None:
                    wv = getattr(form, "webview", None)
                    if wv is None:
                        browser = getattr(form, "browser", None)
                        wv = getattr(browser, "webview", None) if browser is not None else None
                    core = getattr(wv, "CoreWebView2", None) if wv is not None else None
                    if core is not None:
                        core.ShowPrintUI()
                        printed[0] = True

                if form.InvokeRequired:
                    form.Invoke(wf.Func[wf.Type](_show_print))
                else:
                    _show_print()
                return printed[0]
            except Exception:
                return False
        return False


def get_local_ip() -> str | None:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        try:
            ip = socket.gethostbyname(socket.gethostname())
            if ip and not ip.startswith("127."):
                return ip
        except Exception:
            pass
        return None


def compute_initial_window_size() -> tuple[int, int]:
    try:
        screens = webview.screens
        if screens:
            s = screens[0]
            w = max(380, min(1280, int(s.width * 0.9)))
            h = max(560, min(840, int(s.height * 0.88)))
            return w, h
    except Exception:
        pass
    return 1200, 800


def _find_app_icon_path() -> Path | None:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        p = Path(sys._MEIPASS) / "app.ico"
        if p.exists():
            return p
    p = Path(__file__).resolve().parent / "app.ico"
    return p if p.exists() else None


def main() -> None:
    global ACTIVE_WINDOW
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--test-mode", action="store_true")
    parser.add_argument("--data-dir", type=str, default=None)
    parser.add_argument("--http-port", type=int, default=None)
    parser.add_argument("--https-port", type=int, default=None)
    parser.add_argument("--headless", action="store_true")
    parser.add_argument("--background", action="store_true")
    args, _ = parser.parse_known_args()

    if args.test_mode or args.data_dir or args.http_port or args.https_port:
        dd = Path(args.data_dir) if args.data_dir else None
        if args.test_mode and dd is None:
            dd = Path(os.environ.get("TEMP") or "/tmp") / "RealAssetBilling_TestEnvironment"
        configure_runtime_paths(
            data_dir=dd,
            http_port=args.http_port or (49787 if args.test_mode else None),
            https_port=args.https_port or (49443 if args.test_mode else None),
            test_mode=bool(args.test_mode),
        )

    init_db()
    if not args.test_mode and not args.background:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{HTTP_PORT}/api/health", timeout=1.2) as r:
                if r.status == 200:
                    req = urllib.request.Request(
                        f"http://127.0.0.1:{HTTP_PORT}/api/desktop/show-window",
                        method="POST",
                        data=b"{}",
                        headers={"Content-Type": "application/json"},
                    )
                    urllib.request.urlopen(req, timeout=2).read()
                    return
        except Exception:
            pass

    try:
        server = ReusableTCPServer(("0.0.0.0", HTTP_PORT), BillingHandler)
    except OSError:
        server = ReusableTCPServer(("0.0.0.0", 0), BillingHandler)
    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/"

    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()

    https_server = None
    try:
        _, srv_cert, srv_key = ensure_local_tls_certs(CERT_DIR, get_local_ip())
        chain_path = CERT_DIR / "server_chain.pem"
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(chain_path if chain_path.is_file() else srv_cert), keyfile=str(srv_key))
        https_server = ReusableHTTPSServer(("0.0.0.0", HTTPS_PORT), BillingHandler, ctx)
        ht = threading.Thread(target=https_server.serve_forever, daemon=True)
        ht.start()
    except Exception:
        https_server = None

    if args.test_mode and args.headless:
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass
        finally:
            server.shutdown()
            if https_server:
                https_server.shutdown()
        return

    init_w, init_h = compute_initial_window_size()
    api = DesktopApi()
    win_title = (
        "Apex Realty — TEST MODE"
        if TEST_MODE
        else "Apex Realty — Invoice & Billing"
    )
    window = webview.create_window(
        win_title,
        url,
        js_api=api,
        width=init_w,
        height=init_h,
        min_size=(360, 560),
        frameless=True,
        easy_drag=False,
        hidden=bool(args.background),
    )
    api.attach(window)
    ACTIVE_WINDOW = window

    def _on_closing() -> bool:
        cfg = get_app_secrets()
        if not api.force_quit and cfg.get("minimizeToTray", False) and pystray is not None and sys.platform != "darwin":
            window.hide()
            return False
        return True

    window.events.closing += _on_closing

    tray_icon = None
    if pystray is not None and PilImage is not None and sys.platform != "darwin":
        try:
            ico_path = _find_app_icon_path()
            tray_img = PilImage.open(ico_path) if ico_path else PilImage.new("RGB", (64, 64), (13, 27, 61))

            def _tray_open(icon, item) -> None:
                window.show()
                window.restore()

            def _tray_hide(icon, item) -> None:
                window.hide()

            def _tray_quit(icon, item) -> None:
                api.force_quit = True
                try:
                    icon.stop()
                except Exception:
                    pass
                try:
                    window.destroy()
                except Exception:
                    os._exit(0)

            tray_menu = pystray.Menu(
                pystray.MenuItem("Open Apex Realty", _tray_open, default=True),
                pystray.MenuItem("Minimize to Tray", _tray_hide),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem("Quit Background Service", _tray_quit),
            )
            tray_icon = pystray.Icon("RealAssetBilling", tray_img, "RealAsset Billing", tray_menu)
            threading.Thread(target=tray_icon.run, daemon=True).start()
        except Exception:
            tray_icon = None

    try:
        webview.start(private_mode=False)
    finally:
        if tray_icon is not None:
            try:
                tray_icon.stop()
            except Exception:
                pass
        server.shutdown()
        if https_server:
            https_server.shutdown()


if __name__ == "__main__":
    main()
