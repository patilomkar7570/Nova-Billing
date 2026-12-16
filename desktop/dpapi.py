"""Windows DPAPI encrypted storage for sensitive PC-side secrets and settings."""

from __future__ import annotations

import ctypes
import ctypes.wintypes
import json
import os
import secrets
from pathlib import Path
from typing import Any


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ('cbData', ctypes.wintypes.DWORD),
        ('pbData', ctypes.POINTER(ctypes.c_byte)),
    ]


def _dpapi_protect(raw: bytes) -> bytes:
    """Encrypt bytes using the current Windows user's DPAPI key."""
    if os.name != 'nt':
        return raw
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    in_buf = ctypes.create_string_buffer(raw, len(raw))
    in_blob = _DataBlob(len(raw), ctypes.cast(in_buf, ctypes.POINTER(ctypes.c_byte)))
    out_blob = _DataBlob()
    ok = crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        'RealAssetBillingSecrets',
        None,
        None,
        None,
        0x01,  # CRYPTPROTECT_UI_FORBIDDEN
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError('CryptProtectData failed')
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


def _dpapi_unprotect(enc: bytes) -> bytes:
    """Decrypt bytes previously protected with Windows DPAPI."""
    if os.name != 'nt':
        return enc
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    in_buf = ctypes.create_string_buffer(enc, len(enc))
    in_blob = _DataBlob(len(enc), ctypes.cast(in_buf, ctypes.POINTER(ctypes.c_byte)))
    out_blob = _DataBlob()
    ok = crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        None,
        None,
        None,
        0x01,  # CRYPTPROTECT_UI_FORBIDDEN
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError('CryptUnprotectData failed')
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


def load_or_create_secrets(secrets_path: Path) -> dict[str, Any]:
    """Load DPAPI-protected PC installation secrets, creating defaults on first run."""
    secrets_path.parent.mkdir(parents=True, exist_ok=True)
    if secrets_path.exists():
        try:
            raw = _dpapi_unprotect(secrets_path.read_bytes())
            data = json.loads(raw.decode('utf-8'))
            if isinstance(data, dict) and data.get('installationId') and data.get('pcSecret'):
                return data
        except Exception:
            pass

    data = {
        'installationId': f'pc-{secrets.token_hex(8)}',
        'pcSecret': secrets.token_urlsafe(32),
        'brokerUrl': '',
        'pwaUrl': '',
        'tunnelEnabled': False,
        'minimizeToTray': False,
    }
    save_secrets(secrets_path, data)
    return data


def save_secrets(secrets_path: Path, data: dict[str, Any]) -> None:
    """Persist PC installation secrets encrypted with Windows DPAPI."""
    secrets_path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False).encode('utf-8')
    secrets_path.write_bytes(_dpapi_protect(payload))
