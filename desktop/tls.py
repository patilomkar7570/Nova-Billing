import datetime
import ipaddress
import socket
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID


def ensure_local_tls_certs(cert_dir: Path, lan_ip: str | None) -> tuple[Path, Path, Path]:
    """
    Generates a persistent local Root CA (ca.crt, ca.key) and a server TLS
    certificate (server.crt, server.key) with SANs for localhost, <host>.local,
    127.0.0.1, and the current LAN IP.
    """
    cert_dir.mkdir(parents=True, exist_ok=True)
    ca_cert_path = cert_dir / "ca.crt"
    ca_key_path = cert_dir / "ca.key"
    srv_cert_path = cert_dir / "server.crt"
    srv_key_path = cert_dir / "server.key"
    meta_path = cert_dir / "san_ip.txt"

    now = datetime.datetime.now(datetime.timezone.utc)

    # 1. Load or create Root CA
    if ca_cert_path.is_file() and ca_key_path.is_file():
        ca_cert = x509.load_pem_x509_certificate(ca_cert_path.read_bytes())
        ca_key = serialization.load_pem_private_key(ca_key_path.read_bytes(), password=None)
    else:
        ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        ca_name = x509.Name(
            [
                x509.NameAttribute(NameOID.COUNTRY_NAME, "IN"),
                x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Apex Realty"),
                x509.NameAttribute(NameOID.COMMON_NAME, "Apex Realty Local Root CA"),
            ]
        )
        ca_cert = (
            x509.CertificateBuilder()
            .subject_name(ca_name)
            .issuer_name(ca_name)
            .public_key(ca_key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=3650))
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(ca_key.public_key()), critical=False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=True,
                    key_encipherment=False,
                    content_commitment=False,
                    data_encipherment=False,
                    key_agreement=False,
                    key_cert_sign=True,
                    crl_sign=True,
                    encipher_only=False,
                    decipher_only=False,
                ),
                critical=True,
            )
            .sign(ca_key, hashes.SHA256())
        )
        ca_key_path.write_bytes(
            ca_key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
        ca_cert_path.write_bytes(ca_cert.public_bytes(serialization.Encoding.PEM))

    # 2. Regenerate server cert if missing, expiring within 30 days, or LAN IP/hostname changed
    hostname = socket.gethostname()
    current_meta = f"{lan_ip or ''}|{hostname}"
    prev_meta = meta_path.read_text(encoding="utf-8").strip() if meta_path.is_file() else None
    cert_valid = False
    if srv_cert_path.is_file() and srv_key_path.is_file() and prev_meta == current_meta:
        try:
            existing_srv = x509.load_pem_x509_certificate(srv_cert_path.read_bytes())
            lifetime_days = (existing_srv.not_valid_after_utc - existing_srv.not_valid_before_utc).days
            cert_valid = (
                lifetime_days <= 390
                and existing_srv.not_valid_after_utc > (now + datetime.timedelta(days=30))
            )
        except Exception:
            cert_valid = False
    if cert_valid:
        chain_path = cert_dir / "server_chain.pem"
        if not chain_path.is_file():
            chain_path.write_bytes(srv_cert_path.read_bytes() + b"\n" + ca_cert_path.read_bytes())
        return ca_cert_path, srv_cert_path, srv_key_path

    srv_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    mdns_host = hostname if hostname.lower().endswith(".local") else f"{hostname}.local"
    san_list: list[x509.GeneralName] = [
        x509.DNSName("localhost"),
        x509.DNSName(hostname),
        x509.DNSName(mdns_host),
        x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
    ]
    if lan_ip:
        try:
            san_list.append(x509.IPAddress(ipaddress.ip_address(lan_ip)))
        except ValueError:
            pass

    srv_name = x509.Name(
        [
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Apex Realty"),
            x509.NameAttribute(NameOID.COMMON_NAME, lan_ip or "localhost"),
        ]
    )
    srv_cert = (
        x509.CertificateBuilder()
        .subject_name(srv_name)
        .issuer_name(ca_cert.subject)
        .public_key(srv_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=365))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(srv_key.public_key()), critical=False)
        .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                key_encipherment=True,
                content_commitment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(x509.SubjectAlternativeName(san_list), critical=False)
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),
            critical=False,
        )
        .sign(ca_key, hashes.SHA256())
    )

    srv_key_path.write_bytes(
        srv_key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    srv_pem = srv_cert.public_bytes(serialization.Encoding.PEM)
    ca_pem = ca_cert_path.read_bytes()
    srv_cert_path.write_bytes(srv_pem)
    (cert_dir / "server_chain.pem").write_bytes(srv_pem + b"\n" + ca_pem)
    meta_path.write_text(current_meta, encoding="utf-8")

    return ca_cert_path, srv_cert_path, srv_key_path


def get_cert_sha256_fingerprint(cert_path: Path) -> str:
    """Return colon-separated uppercase SHA-256 fingerprint for certificate verification."""
    if not cert_path.is_file():
        return ""
    cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
    digest = cert.fingerprint(hashes.SHA256()).hex().upper()
    return ":".join(digest[i : i + 2] for i in range(0, len(digest), 2))
