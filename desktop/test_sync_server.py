import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402


class SyncServerTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = tempfile.TemporaryDirectory()
        server.DB_PATH = Path(cls.tmp_dir.name) / "test_billing.db"
        server.BACKUP_DIR = Path(cls.tmp_dir.name) / "backups"
        server.CERT_DIR = Path(cls.tmp_dir.name) / "certs"
        server.init_db()
        cls.httpd = server.ReusableTCPServer(("127.0.0.1", 0), server.BillingHandler)
        cls.port = cls.httpd.server_address[1]
        cls.base = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.tmp_dir.cleanup()

    def req(self, method: str, path: str, body: dict | None = None, headers: dict | None = None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        hdrs = {"Content-Type": "application/json", **(headers or {})}
        r = urllib.request.Request(f"{self.base}{path}", data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(r) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode("utf-8"))

    def test_pairing_sync_dedup_conflict_and_backup(self) -> None:
        # 1. Create pairing token & pair mobile device
        st, ptok = self.req("POST", "/api/device/pairing-token", {})
        self.assertEqual(st, 201)
        st, paired = self.req(
            "POST",
            "/api/device/pair",
            {
                "pairingToken": ptok["pairingToken"],
                "deviceId": "dev-mobile-1",
                "deviceName": "Test iPhone",
                "deviceType": "ios",
            },
        )
        self.assertEqual(st, 200)
        dev_headers = {"X-Device-Token": paired["deviceToken"]}

        # 2. Pairing token cannot be reused
        st_reuse, _ = self.req(
            "POST",
            "/api/device/pair",
            {"pairingToken": ptok["pairingToken"], "deviceId": "dev-mobile-2"},
        )
        self.assertEqual(st_reuse, 401)

        # 3. Push customer, draft invoice (allocates official number), and payment (idempotent!)
        inv_id = "inv-mobile-001"
        pay_id = "pay-mobile-001"
        ops = [
            {
                "id": "op-1",
                "deviceId": "dev-mobile-1",
                "entityType": "customer",
                "recordId": "cust-1",
                "operationType": "upsert",
                "recordVersion": 1,
                "payload": {"id": "cust-1", "name": "Mobile Client", "address": "Pune", "gstin": "", "phone": "9999999999", "email": "", "notes": ""},
            },
            {
                "id": "op-2",
                "deviceId": "dev-mobile-1",
                "entityType": "invoice",
                "recordId": inv_id,
                "operationType": "upsert",
                "recordVersion": 1,
                "payload": {
                    "id": inv_id,
                    "invoiceNumber": "DRAFT-M1-001",
                    "localDraftNumber": True,
                    "status": "final",
                    "isLocked": True,
                    "customerId": "cust-1",
                    "customer": {"name": "Mobile Client", "address": "Pune", "gstin": ""},
                    "meta": {"invoiceDate": "2026-12-12", "dueDate": "2026-12-19", "paymentTerms": "7 Days"},
                    "propertyDetails": {},
                    "lineItems": [{"id": "li-1", "description": "Brokerage", "detailsRate": "2%", "amount": 50000}],
                    "discount": 0,
                    "otherCharges": 0,
                    "paymentDetails": {},
                    "notes": "",
                },
            },
            {
                "id": "op-3",
                "deviceId": "dev-mobile-1",
                "entityType": "payment",
                "recordId": pay_id,
                "operationType": "upsert",
                "recordVersion": 1,
                "payload": {
                    "id": pay_id,
                    "invoiceId": inv_id,
                    "invoiceNumber": "INV-2026-215",
                    "customerId": "cust-1",
                    "customerName": "Mobile Client",
                    "amount": 25000,
                    "method": "UPI",
                    "paymentDate": "2026-12-12",
                    "referenceNo": "UTR123",
                    "notes": "",
                },
            },
        ]
        st, push1 = self.req("POST", "/api/sync/push", {"deviceId": "dev-mobile-1", "operations": ops}, dev_headers)
        self.assertEqual(st, 200)
        self.assertEqual(len(push1["acknowledgedIds"]), 3)
        self.assertIn(inv_id, push1["numberMappings"])

        # 4. Re-pushing the exact same payment must NOT duplicate it
        st, push2 = self.req("POST", "/api/sync/push", {"deviceId": "dev-mobile-1", "operations": [ops[2]]}, dev_headers)
        self.assertEqual(st, 200)
        _, pays = self.req("GET", f"/api/payments?invoiceId={inv_id}")
        self.assertEqual(len(pays["payments"]), 1)

        # 5. Editing a locked invoice from another device triggers a conflict (never silently overwrites!)
        st, push_conf = self.req(
            "POST",
            "/api/sync/push",
            {
                "deviceId": "dev-mobile-1",
                "operations": [
                    {
                        "id": "op-4",
                        "deviceId": "dev-mobile-1",
                        "entityType": "invoice",
                        "recordId": inv_id,
                        "operationType": "upsert",
                        "recordVersion": 2,
                        "payload": {
                            "id": inv_id,
                            "invoiceNumber": push1["numberMappings"][inv_id],
                            "status": "draft",
                            "isLocked": False,
                            "customer": {"name": "Modified Offline", "address": "Pune", "gstin": ""},
                            "meta": {},
                            "propertyDetails": {},
                            "lineItems": [{"id": "li-1", "description": "Brokerage", "detailsRate": "2%", "amount": 99999}],
                        },
                    }
                ],
            },
            dev_headers,
        )
        self.assertEqual(st, 200)
        self.assertEqual(len(push_conf["conflicts"]), 1)

        # 6. Revoking device blocks sync
        self.req("POST", "/api/devices/dev-mobile-1/revoke", {})
        st_revoked, _ = self.req("GET", "/api/device/status", headers=dev_headers)
        self.assertEqual(st_revoked, 401)

        # 7. Create DB Backup file
        st_bkp, bkp = self.req("POST", "/api/backup/create-file", {})
        self.assertEqual(st_bkp, 201)
        self.assertTrue(Path(bkp["path"]).is_file())


if __name__ == "__main__":
    unittest.main()
