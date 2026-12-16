import { Hono } from 'hono';
import type { AuthUser, InvoiceRecord, InvoiceStatus, InvoiceTemplateConfig } from '../shared/types';
import { DEFAULT_TEMPLATE_CONFIG } from '../shared/defaultTemplate';
import { computeInvoiceTotals, generateNextInvoiceNumber, recalculateBrokerageLineItems } from '../shared/calculations';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSession,
  getSessionUser,
  hashPassword,
  parseCookies,
  SESSION_COOKIE_NAME,
  sha256Hex,
  verifyPassword,
} from './auth';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
}

type Variables = {
  user: AuthUser;
};

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

async function ensureActiveTemplate(db: D1Database): Promise<InvoiceTemplateConfig> {
  const active = await db
    .prepare('SELECT config_json FROM template_versions WHERE is_active = 1 ORDER BY version_number DESC LIMIT 1')
    .first<{ config_json: string }>();

  if (active) {
    return JSON.parse(active.config_json) as InvoiceTemplateConfig;
  }

  const anyTpl = await db
    .prepare('SELECT config_json FROM template_versions ORDER BY version_number DESC LIMIT 1')
    .first<{ config_json: string }>();

  if (anyTpl) {
    return JSON.parse(anyTpl.config_json) as InvoiceTemplateConfig;
  }

  const initial: InvoiceTemplateConfig = {
    ...DEFAULT_TEMPLATE_CONFIG,
    versionId: 'tpl-v1',
    versionNumber: 1,
    createdAt: new Date().toISOString(),
  };

  await db
    .prepare(
      'INSERT INTO template_versions (version_id, version_number, version_note, config_json, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
    )
    .bind(initial.versionId, initial.versionNumber, initial.versionNote, JSON.stringify(initial), initial.createdAt)
    .run();

  return initial;
}

function rowToInvoiceRecord(row: Record<string, unknown>): InvoiceRecord {
  return {
    id: String(row.id),
    invoiceNumber: String(row.invoice_number),
    status: String(row.status) as InvoiceStatus,
    isLocked: Number(row.is_locked) === 1,
    templateVersionId: String(row.template_version_id),
    templateSnapshot: JSON.parse(String(row.template_snapshot_json)) as InvoiceTemplateConfig,
    customer: JSON.parse(String(row.customer_json)),
    meta: JSON.parse(String(row.meta_json)),
    propertyDetails: JSON.parse(String(row.property_details_json)),
    lineItems: JSON.parse(String(row.line_items_json)),
    discount: Number(row.discount || 0),
    otherCharges: Number(row.other_charges || 0),
    paymentDetails: JSON.parse(String(row.payment_details_json)),
    notes: String(row.notes || ''),
    totals: JSON.parse(String(row.totals_json)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function insertInvoiceRecord(db: D1Database, record: InvoiceRecord): Promise<void> {
  await db
    .prepare(
      `INSERT INTO invoices (
        id, invoice_number, status, is_locked, template_version_id, template_snapshot_json,
        customer_name, customer_json, meta_json, property_details_json, line_items_json,
        discount, other_charges, payment_details_json, notes, totals_json, total_due, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      record.id,
      record.invoiceNumber,
      record.status || 'draft',
      record.isLocked ? 1 : 0,
      record.templateVersionId,
      JSON.stringify(record.templateSnapshot),
      record.customer?.name || '',
      JSON.stringify(record.customer || {}),
      JSON.stringify(record.meta || {}),
      JSON.stringify(record.propertyDetails || {}),
      JSON.stringify(record.lineItems),
      record.discount || 0,
      record.otherCharges || 0,
      JSON.stringify(record.paymentDetails || {}),
      record.notes || '',
      JSON.stringify(record.totals),
      record.totals.totalDue,
      record.createdAt,
      record.updatedAt,
    )
    .run();
}

// ============================================================================
// Health & Auth Routes (Public)
// ============================================================================

app.get('/api/health', (c) => c.json({ ok: true, service: 'realasset-billing' }));

app.get('/api/network-info', (c) => {
  const u = new URL(c.req.url);
  return c.json({
    port: Number(u.port || 8787),
    localhostUrl: `${u.origin}/`,
    lanUrl: null,
  });
});

app.get('/api/auth/status', async (c) => {
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first<{ cnt: number }>();
  const hasUsers = (countRow?.cnt ?? 0) > 0;
  const user = await getSessionUser(c.env.DB, c.req.raw);
  return c.json({ hasUsers, user });
});

app.post('/api/auth/setup', async (c) => {
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first<{ cnt: number }>();
  if ((countRow?.cnt ?? 0) > 0) {
    return c.json({ error: 'Owner account already exists. Please sign in.' }, 403);
  }

  const body = await c.req.json<{ email?: string; name?: string; password?: string }>();
  const email = (body.email || '').trim().toLowerCase();
  const name = (body.name || 'Admin User').trim();
  const password = body.password || '';

  if (!email || !email.includes('@')) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters.' }, 400);
  }

  const userId = crypto.randomUUID();
  const { hash, salt } = await hashPassword(password);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    'INSERT INTO users (id, email, name, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(userId, email, name, hash, salt, 'owner', now)
    .run();

  await ensureActiveTemplate(c.env.DB);
  const token = await createSession(c.env.DB, userId);

  c.header('Set-Cookie', buildSessionCookie(token, c.req.url));
  return c.json({
    user: { id: userId, email, name, role: 'owner' as const },
  });
});

app.post('/api/auth/login', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required.' }, 400);
  }

  const userRow = await c.env.DB.prepare(
    'SELECT id, email, name, password_hash, salt, role FROM users WHERE email = ?',
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      salt: string;
      role: 'owner' | 'staff';
    }>();

  if (!userRow) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  const valid = await verifyPassword(password, userRow.password_hash, userRow.salt);
  if (!valid) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  const token = await createSession(c.env.DB, userRow.id);
  c.header('Set-Cookie', buildSessionCookie(token, c.req.url));

  return c.json({
    user: {
      id: userRow.id,
      email: userRow.email,
      name: userRow.name,
      role: userRow.role,
    },
  });
});

app.post('/api/auth/logout', async (c) => {
  const cookies = parseCookies(c.req.header('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  c.header('Set-Cookie', buildClearSessionCookie(c.req.url));
  return c.json({ ok: true });
});

// ============================================================================
// Public API (No Authentication Gate)
// ============================================================================

app.post('/api/auth/change-password', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ currentPassword?: string; newPassword?: string }>();
  const currentPassword = body.currentPassword || '';
  const newPassword = body.newPassword || '';

  if (newPassword.length < 6) {
    return c.json({ error: 'New password must be at least 6 characters.' }, 400);
  }

  const row = await c.env.DB.prepare('SELECT password_hash, salt FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ password_hash: string; salt: string }>();

  if (!row || !(await verifyPassword(currentPassword, row.password_hash, row.salt))) {
    return c.json({ error: 'Current password is incorrect.' }, 400);
  }

  const { hash, salt } = await hashPassword(newPassword);
  await c.env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
    .bind(hash, salt, user.id)
    .run();

  return c.json({ ok: true });
});

// ============================================================================
// Template & Versioning Routes
// ============================================================================

app.get('/api/templates/active', async (c) => {
  const template = await ensureActiveTemplate(c.env.DB);
  return c.json({ template });
});

app.get('/api/templates/versions', async (c) => {
  await ensureActiveTemplate(c.env.DB);
  const { results } = await c.env.DB.prepare(
    'SELECT version_id, version_number, version_note, config_json, is_active, created_at FROM template_versions ORDER BY version_number DESC',
  ).all<{
    version_id: string;
    version_number: number;
    version_note: string;
    config_json: string;
    is_active: number;
    created_at: string;
  }>();

  const versions = (results || []).map((r) => ({
    ...(JSON.parse(r.config_json) as InvoiceTemplateConfig),
    isActive: r.is_active === 1,
  }));

  return c.json({ versions });
});

app.post('/api/templates/versions', async (c) => {
  const body = await c.req.json<{ template: InvoiceTemplateConfig; versionNote?: string }>();
  if (!body.template) {
    return c.json({ error: 'Template payload is required.' }, 400);
  }

  const maxRow = await c.env.DB.prepare('SELECT COALESCE(MAX(version_number), 0) as max_ver FROM template_versions').first<{
    max_ver: number;
  }>();
  const nextVersionNumber = (maxRow?.max_ver ?? 0) + 1;
  const versionId = `tpl-v${nextVersionNumber}-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const newConfig: InvoiceTemplateConfig = {
    ...body.template,
    versionId,
    versionNumber: nextVersionNumber,
    versionNote: body.versionNote?.trim() || `Template v${nextVersionNumber}`,
    createdAt: now,
  };

  await c.env.DB.prepare('UPDATE template_versions SET is_active = 0').run();
  await c.env.DB.prepare(
    'INSERT INTO template_versions (version_id, version_number, version_note, config_json, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
  )
    .bind(versionId, nextVersionNumber, newConfig.versionNote, JSON.stringify(newConfig), now)
    .run();

  return c.json({ template: newConfig }, 201);
});

app.post('/api/templates/versions/:versionId/activate', async (c) => {
  const versionId = c.req.param('versionId');
  const existing = await c.env.DB.prepare('SELECT config_json FROM template_versions WHERE version_id = ?')
    .bind(versionId)
    .first<{ config_json: string }>();

  if (!existing) {
    return c.json({ error: 'Template version not found.' }, 404);
  }

  await c.env.DB.prepare('UPDATE template_versions SET is_active = 0').run();
  await c.env.DB.prepare('UPDATE template_versions SET is_active = 1 WHERE version_id = ?').bind(versionId).run();

  return c.json({ template: JSON.parse(existing.config_json) as InvoiceTemplateConfig });
});

// ============================================================================
// Invoice Routes
// ============================================================================

app.get('/api/invoices/next-number', async (c) => {
  const tpl = await ensureActiveTemplate(c.env.DB);
  const { results } = await c.env.DB.prepare('SELECT invoice_number FROM invoices').all<{ invoice_number: string }>();
  const existingNumbers = (results || []).map((r) => r.invoice_number);
  const nextNumber =
    existingNumbers.length === 0
      ? `${tpl.invoiceNumberPrefix.endsWith('-') ? tpl.invoiceNumberPrefix : `${tpl.invoiceNumberPrefix}-`}${new Date().getFullYear()}-215`
      : generateNextInvoiceNumber(existingNumbers, tpl.invoiceNumberPrefix);

  return c.json({ nextNumber });
});

app.get('/api/invoices', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const status = (c.req.query('status') || 'active').trim().toLowerCase();

  let sql = 'SELECT * FROM invoices';
  const params: string[] = [];

  if (status === 'archived') {
    sql += ' WHERE status = ?';
    params.push('archived');
  } else if (status === 'draft' || status === 'final') {
    sql += ' WHERE status = ?';
    params.push(status);
  } else {
    // 'active' or 'all': non-archived by default
    sql += " WHERE status != 'archived'";
  }

  sql += ' ORDER BY updated_at DESC';

  const stmt = c.env.DB.prepare(sql);
  const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

  let invoices = (results || []).map((r) => rowToInvoiceRecord(r as Record<string, unknown>));

  if (q) {
    invoices = invoices.filter((inv) => {
      const haystack = [
        inv.invoiceNumber,
        inv.customer.name,
        inv.customer.address,
        inv.customer.gstin,
        ...Object.values(inv.propertyDetails || {}),
        ...inv.lineItems.map((li) => `${li.description} ${li.detailsRate}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  return c.json({ invoices });
});

app.get('/api/invoices/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  if (!row) {
    return c.json({ error: 'Invoice not found.' }, 404);
  }
  return c.json({ invoice: rowToInvoiceRecord(row as Record<string, unknown>) });
});

app.post('/api/invoices', async (c) => {
  const body = await c.req.json<{ invoice: InvoiceRecord }>();
  const inv = body.invoice;
  if (!inv || !inv.invoiceNumber?.trim()) {
    return c.json({ error: 'Invoice number is required.' }, 400);
  }

  const normalizedNumber = inv.invoiceNumber.trim();
  const dup = await c.env.DB.prepare('SELECT id FROM invoices WHERE UPPER(invoice_number) = UPPER(?)')
    .bind(normalizedNumber)
    .first<{ id: string }>();

  if (dup) {
    return c.json({ error: `Invoice number "${normalizedNumber}" already exists.` }, 409);
  }

  const id = inv.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const items = recalculateBrokerageLineItems(inv.lineItems || [], inv.propertyDetails?.propertyValue);
  const totals = computeInvoiceTotals(items, inv.discount, inv.otherCharges);
  const templateSnapshot = inv.templateSnapshot || (await ensureActiveTemplate(c.env.DB));

  const record: InvoiceRecord = {
    ...inv,
    id,
    invoiceNumber: normalizedNumber,
    lineItems: items,
    totals,
    templateVersionId: templateSnapshot.versionId,
    templateSnapshot,
    createdAt: inv.createdAt || now,
    updatedAt: now,
  };

  await insertInvoiceRecord(c.env.DB, record);

  return c.json({ invoice: record }, 201);
});

app.put('/api/invoices/:id', async (c) => {
  const id = c.req.param('id');
  const existingRow = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  if (!existingRow) {
    return c.json({ error: 'Invoice not found.' }, 404);
  }

  const existing = rowToInvoiceRecord(existingRow as Record<string, unknown>);
  if (existing.isLocked) {
    return c.json({ error: 'This invoice is locked. Unlock it before saving edits.' }, 423);
  }

  const body = await c.req.json<{ invoice: InvoiceRecord }>();
  const inv = body.invoice;
  const normalizedNumber = (inv.invoiceNumber || '').trim();
  if (!normalizedNumber) {
    return c.json({ error: 'Invoice number is required.' }, 400);
  }

  if (normalizedNumber.toUpperCase() !== existing.invoiceNumber.toUpperCase()) {
    const dup = await c.env.DB.prepare('SELECT id FROM invoices WHERE UPPER(invoice_number) = UPPER(?) AND id != ?')
      .bind(normalizedNumber, id)
      .first<{ id: string }>();
    if (dup) {
      return c.json({ error: `Invoice number "${normalizedNumber}" already exists.` }, 409);
    }
  }

  const now = new Date().toISOString();
  const items = recalculateBrokerageLineItems(inv.lineItems || [], inv.propertyDetails?.propertyValue);
  const totals = computeInvoiceTotals(items, inv.discount, inv.otherCharges);

  const updated: InvoiceRecord = {
    ...inv,
    id,
    invoiceNumber: normalizedNumber,
    lineItems: items,
    totals,
    // Preserve original template snapshot unless explicitly replaced
    templateVersionId: inv.templateVersionId || existing.templateVersionId,
    templateSnapshot: inv.templateSnapshot || existing.templateSnapshot,
    createdAt: existing.createdAt,
    updatedAt: now,
  };

  await c.env.DB.prepare(
    `UPDATE invoices SET
      invoice_number = ?, status = ?, is_locked = ?, template_version_id = ?, template_snapshot_json = ?,
      customer_name = ?, customer_json = ?, meta_json = ?, property_details_json = ?, line_items_json = ?,
      discount = ?, other_charges = ?, payment_details_json = ?, notes = ?, totals_json = ?, total_due = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      updated.invoiceNumber,
      updated.status,
      updated.isLocked ? 1 : 0,
      updated.templateVersionId,
      JSON.stringify(updated.templateSnapshot),
      updated.customer?.name || '',
      JSON.stringify(updated.customer || {}),
      JSON.stringify(updated.meta || {}),
      JSON.stringify(updated.propertyDetails || {}),
      JSON.stringify(updated.lineItems),
      updated.discount || 0,
      updated.otherCharges || 0,
      JSON.stringify(updated.paymentDetails || {}),
      updated.notes || '',
      JSON.stringify(updated.totals),
      updated.totals.totalDue,
      updated.updatedAt,
      id,
    )
    .run();

  return c.json({ invoice: updated });
});

app.post('/api/invoices/:id/lock', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ isLocked: boolean }>();
  const existing = await c.env.DB.prepare('SELECT id FROM invoices WHERE id = ?').bind(id).first();
  if (!existing) {
    return c.json({ error: 'Invoice not found.' }, 404);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare('UPDATE invoices SET is_locked = ?, updated_at = ? WHERE id = ?')
    .bind(body.isLocked ? 1 : 0, now, id)
    .run();

  const updatedRow = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  return c.json({ invoice: rowToInvoiceRecord(updatedRow as Record<string, unknown>) });
});

app.post('/api/invoices/:id/archive', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ archived: boolean }>();
  const existingRow = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  if (!existingRow) {
    return c.json({ error: 'Invoice not found.' }, 404);
  }

  const newStatus: InvoiceStatus = body.archived ? 'archived' : 'draft';
  const now = new Date().toISOString();
  await c.env.DB.prepare('UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?')
    .bind(newStatus, now, id)
    .run();

  const updatedRow = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  return c.json({ invoice: rowToInvoiceRecord(updatedRow as Record<string, unknown>) });
});

app.post('/api/invoices/:id/duplicate', async (c) => {
  const id = c.req.param('id');
  const existingRow = await c.env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
  if (!existingRow) {
    return c.json({ error: 'Source invoice not found.' }, 404);
  }

  const source = rowToInvoiceRecord(existingRow as Record<string, unknown>);
  const activeTpl = await ensureActiveTemplate(c.env.DB);
  const { results } = await c.env.DB.prepare('SELECT invoice_number FROM invoices').all<{ invoice_number: string }>();
  const newNumber = generateNextInvoiceNumber(
    (results || []).map((r) => r.invoice_number),
    activeTpl.invoiceNumberPrefix,
  );

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const duplicate: InvoiceRecord = {
    ...structuredClone(source),
    id: crypto.randomUUID(),
    invoiceNumber: newNumber,
    status: 'draft',
    isLocked: false,
    meta: {
      ...source.meta,
      invoiceDate: today,
      dueDate: due,
    },
    createdAt: now,
    updatedAt: now,
  };

  await insertInvoiceRecord(c.env.DB, duplicate);

  return c.json({ invoice: duplicate }, 201);
});

app.delete('/api/invoices/:id', async (c) => {
  const id = c.req.param('id');
  const existingRow = await c.env.DB.prepare('SELECT id FROM invoices WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();

  if (!existingRow) {
    return c.json({ error: 'Invoice not found.' }, 404);
  }

  await c.env.DB.prepare('DELETE FROM invoices WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Fallback to static assets in production Workers deployment
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.notFound();
});

export default app;
