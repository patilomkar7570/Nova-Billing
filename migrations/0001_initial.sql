-- RealAsset Billing D1 Schema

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

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS template_versions (
  version_id TEXT PRIMARY KEY,
  version_number INTEGER NOT NULL,
  version_note TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_template_versions_active ON template_versions(is_active, version_number DESC);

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

CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_customer_name ON invoices(customer_name);
CREATE INDEX IF NOT EXISTS idx_invoices_updated_at ON invoices(updated_at DESC);
