import type {
  CustomerRecord,
  InvoiceRecord,
  InvoiceTemplateConfig,
  PaymentMethod,
  PaymentRecord,
} from '../../shared/types';
import {
  allocateOfflineInvoiceNumber,
  computeInvoiceTotals,
  recalculateBrokerageLineItems,
} from '../../shared/calculations';
import { safeUuid } from '../../shared/uuid';
import {
  enqueueSyncOperation,
  ensureLocalTemplate,
  getOrCreateDeviceId,
  getPairingConfig,
  offlineDb,
  savePairingConfig,
  type StoredTemplateRecord,
} from './offlineDb';

// ============================================================================
// Customers (Offline-First IndexedDB)
// ============================================================================

export async function listLocalCustomers(q = ''): Promise<CustomerRecord[]> {
  const all = await offlineDb.customers.filter((c) => !c.deletedAt).toArray();
  all.sort((a, b) => a.name.localeCompare(b.name));
  const query = q.trim().toLowerCase();
  if (!query) return all;
  return all.filter((c) =>
    [c.name, c.phone, c.email, c.gstin, c.address].join(' ').toLowerCase().includes(query),
  );
}

export async function saveLocalCustomer(
  input: Omit<CustomerRecord, 'id' | 'version' | 'deviceId' | 'syncStatus' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    version?: number;
    createdAt?: string;
  },
): Promise<CustomerRecord> {
  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const existing = input.id ? await offlineDb.customers.get(input.id) : undefined;

  const record: CustomerRecord = {
    id: input.id || safeUuid(),
    name: input.name.trim(),
    address: input.address.trim(),
    gstin: input.gstin.trim().toUpperCase(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    notes: input.notes.trim(),
    version: existing ? existing.version + 1 : 1,
    deviceId,
    syncStatus: 'pending',
    deletedAt: null,
    createdAt: existing?.createdAt || input.createdAt || now,
    updatedAt: now,
  };

  await offlineDb.customers.put(record);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'customer',
    recordId: record.id,
    operationType: 'upsert',
    recordVersion: record.version,
    payload: record,
  });

  return record;
}

export async function deleteLocalCustomer(id: string): Promise<void> {
  const existing = await offlineDb.customers.get(id);
  if (!existing) return;
  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const updated: CustomerRecord = {
    ...existing,
    deletedAt: now,
    version: existing.version + 1,
    deviceId,
    syncStatus: 'pending',
    updatedAt: now,
  };
  await offlineDb.customers.put(updated);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'customer',
    recordId: id,
    operationType: 'delete',
    recordVersion: updated.version,
    payload: updated,
  });
}

// ============================================================================
// Payments (Immutable Transactions, Offline-First IndexedDB)
// ============================================================================

export async function listLocalPayments(invoiceId?: string): Promise<PaymentRecord[]> {
  const rows = invoiceId
    ? await offlineDb.payments.where('invoiceId').equals(invoiceId).toArray()
    : await offlineDb.payments.toArray();
  return rows.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt));
}

export async function getInvoicePaidAmount(invoiceId: string): Promise<number> {
  const payments = await offlineDb.payments.where('invoiceId').equals(invoiceId).toArray();
  return Math.round(payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100) / 100;
}

export async function recordLocalPayment(input: {
  invoiceId: string;
  invoiceNumber: string;
  customerId?: string | null;
  customerName: string;
  amount: number;
  method: PaymentMethod;
  paymentDate: string;
  referenceNo: string;
  notes: string;
}): Promise<PaymentRecord> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const payment: PaymentRecord = {
    id: safeUuid(),
    invoiceId: input.invoiceId,
    invoiceNumber: input.invoiceNumber,
    customerId: input.customerId ?? null,
    customerName: input.customerName,
    amount: Math.round(input.amount * 100) / 100,
    method: input.method,
    paymentDate: input.paymentDate || now.slice(0, 10),
    referenceNo: input.referenceNo.trim(),
    notes: input.notes.trim(),
    deviceId,
    version: 1,
    syncStatus: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  await offlineDb.payments.put(payment);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'payment',
    recordId: payment.id,
    operationType: 'upsert',
    recordVersion: 1,
    payload: payment,
  });

  // Update cached paidAmount on local invoice for fast dashboard & history rendering
  const inv = await offlineDb.invoices.get(input.invoiceId);
  if (inv) {
    const paidAmount = await getInvoicePaidAmount(input.invoiceId);
    await offlineDb.invoices.update(input.invoiceId, { paidAmount });
  }

  return payment;
}

// ============================================================================
// Invoices (Offline-First IndexedDB + Collision-Free Numbering)
// ============================================================================

export async function listLocalInvoices(q = '', status = 'active'): Promise<InvoiceRecord[]> {
  let rows = await offlineDb.invoices.filter((i) => !i.deletedAt).toArray();
  if (status === 'archived') {
    rows = rows.filter((i) => i.status === 'archived');
  } else if (status === 'draft' || status === 'final') {
    rows = rows.filter((i) => i.status === status);
  } else if (status !== 'all') {
    rows = rows.filter((i) => i.status !== 'archived');
  }

  rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const query = q.trim().toLowerCase();
  if (!query) return rows;
  return rows.filter((inv) => {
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
    return haystack.includes(query);
  });
}

export async function allocateNextLocalInvoiceNumber(prefix = 'INV-'): Promise<{
  invoiceNumber: string;
  isLocalDraft: boolean;
}> {
  const [deviceId, pairing, allInvoices] = await Promise.all([
    getOrCreateDeviceId(),
    getPairingConfig(),
    offlineDb.invoices.toArray(),
  ]);
  const existingNumbers = allInvoices.map((i) => i.invoiceNumber);
  const allocation = allocateOfflineInvoiceNumber(existingNumbers, prefix, deviceId, {
    start: pairing?.reservedRangeStart ?? null,
    end: pairing?.reservedRangeEnd ?? null,
    nextSeq: pairing?.reservedNextSeq ?? null,
  });

  if (pairing && allocation.nextReservedSeq !== undefined && allocation.nextReservedSeq !== pairing.reservedNextSeq) {
    await savePairingConfig({
      ...pairing,
      reservedNextSeq: allocation.nextReservedSeq,
    });
  }

  return {
    invoiceNumber: allocation.invoiceNumber,
    isLocalDraft: allocation.isLocalDraft,
  };
}

export async function saveLocalInvoice(invoice: InvoiceRecord): Promise<InvoiceRecord> {
  const normalizedNumber = invoice.invoiceNumber.trim();
  if (!normalizedNumber) {
    throw new Error('Invoice number is required.');
  }

  const dup = await offlineDb.invoices
    .filter((i) => !i.deletedAt && i.id !== invoice.id && i.invoiceNumber.toUpperCase() === normalizedNumber.toUpperCase())
    .first();
  if (dup) {
    throw new Error(`Invoice number "${normalizedNumber}" already exists.`);
  }

  const existing = await offlineDb.invoices.get(invoice.id);
  if (existing?.isLocked && invoice.isLocked) {
    throw new Error('This invoice is locked. Unlock it before saving edits.');
  }

  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const items = recalculateBrokerageLineItems(invoice.lineItems || [], invoice.propertyDetails?.propertyValue);
  const totals = computeInvoiceTotals(items, invoice.discount, invoice.otherCharges);
  const paidAmount = await getInvoicePaidAmount(invoice.id);

  const record: InvoiceRecord = {
    ...invoice,
    invoiceNumber: normalizedNumber,
    lineItems: items,
    totals,
    paidAmount,
    version: existing ? (existing.version || 1) + 1 : 1,
    deviceId,
    syncStatus: 'pending',
    deletedAt: null,
    createdAt: existing?.createdAt || invoice.createdAt || now,
    updatedAt: now,
  };

  await offlineDb.invoices.put(record);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'invoice',
    recordId: record.id,
    operationType: 'upsert',
    recordVersion: record.version || 1,
    payload: record,
  });

  return record;
}

export async function setLocalInvoiceLock(id: string, isLocked: boolean): Promise<InvoiceRecord> {
  const existing = await offlineDb.invoices.get(id);
  if (!existing) throw new Error('Invoice not found.');
  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const updated: InvoiceRecord = {
    ...existing,
    isLocked,
    version: (existing.version || 1) + 1,
    deviceId,
    syncStatus: 'pending',
    updatedAt: now,
  };
  await offlineDb.invoices.put(updated);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'invoice',
    recordId: id,
    operationType: 'lock',
    recordVersion: updated.version || 1,
    payload: { id, isLocked, version: updated.version, updatedAt: now },
  });
  return updated;
}

export async function setLocalInvoiceArchive(id: string, archived: boolean): Promise<InvoiceRecord> {
  const existing = await offlineDb.invoices.get(id);
  if (!existing) throw new Error('Invoice not found.');
  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const updated: InvoiceRecord = {
    ...existing,
    status: archived ? 'archived' : 'draft',
    version: (existing.version || 1) + 1,
    deviceId,
    syncStatus: 'pending',
    updatedAt: now,
  };
  await offlineDb.invoices.put(updated);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'invoice',
    recordId: id,
    operationType: 'archive',
    recordVersion: updated.version || 1,
    payload: { id, archived, version: updated.version, updatedAt: now },
  });
  return updated;
}

export async function duplicateLocalInvoice(id: string): Promise<InvoiceRecord> {
  const source = await offlineDb.invoices.get(id);
  if (!source) throw new Error('Source invoice not found.');
  const tpl = await ensureLocalTemplate();
  const alloc = await allocateNextLocalInvoiceNumber(tpl.invoiceNumberPrefix);
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const dup: InvoiceRecord = {
    ...structuredClone(source),
    id: safeUuid(),
    invoiceNumber: alloc.invoiceNumber,
    localDraftNumber: alloc.isLocalDraft,
    status: 'draft',
    isLocked: false,
    paidAmount: 0,
    meta: {
      ...source.meta,
      invoiceDate: today,
      dueDate: due,
    },
    createdAt: now,
    updatedAt: now,
  };
  return saveLocalInvoice(dup);
}

export async function deleteLocalInvoice(id: string): Promise<void> {
  const existing = await offlineDb.invoices.get(id);
  if (!existing) return;
  const deviceId = await getOrCreateDeviceId();
  const now = new Date().toISOString();
  const deleted: InvoiceRecord = {
    ...existing,
    deletedAt: now,
    version: (existing.version || 1) + 1,
    deviceId,
    syncStatus: 'pending',
    updatedAt: now,
  };
  await offlineDb.invoices.put(deleted);
  await enqueueSyncOperation({
    deviceId,
    entityType: 'invoice',
    recordId: id,
    operationType: 'delete',
    recordVersion: deleted.version || 1,
    payload: deleted,
  });
}

// ============================================================================
// Templates (Offline-First IndexedDB)
// ============================================================================

export async function listLocalTemplateVersions(): Promise<StoredTemplateRecord[]> {
  await ensureLocalTemplate();
  const all = await offlineDb.templates.orderBy('versionNumber').reverse().toArray();
  return all;
}

export async function saveLocalTemplateVersion(
  template: InvoiceTemplateConfig,
  versionNote?: string,
): Promise<StoredTemplateRecord> {
  const existing = await offlineDb.templates.toArray();
  const maxVer = existing.reduce((m, t) => Math.max(m, t.versionNumber || 0), 0);
  const nextVer = maxVer + 1;
  const versionId = `tpl-v${nextVer}-${safeUuid().slice(0, 8)}`;
  const now = new Date().toISOString();
  const deviceId = await getOrCreateDeviceId();

  const newTpl: StoredTemplateRecord = {
    ...template,
    versionId,
    versionNumber: nextVer,
    versionNote: versionNote?.trim() || `Template v${nextVer}`,
    createdAt: now,
    isActive: true,
  };

  await offlineDb.transaction('rw', offlineDb.templates, async () => {
    for (const t of existing) {
      if (t.isActive) {
        await offlineDb.templates.update(t.versionId, { isActive: false });
      }
    }
    await offlineDb.templates.put(newTpl);
  });

  await enqueueSyncOperation({
    deviceId,
    entityType: 'template',
    recordId: newTpl.versionId,
    operationType: 'upsert',
    recordVersion: nextVer,
    payload: newTpl,
  });

  return newTpl;
}

export async function activateLocalTemplateVersion(versionId: string): Promise<StoredTemplateRecord> {
  const target = await offlineDb.templates.get(versionId);
  if (!target) throw new Error('Template version not found.');
  const all = await offlineDb.templates.toArray();
  await offlineDb.transaction('rw', offlineDb.templates, async () => {
    for (const t of all) {
      await offlineDb.templates.update(t.versionId, { isActive: t.versionId === versionId });
    }
  });
  return { ...target, isActive: true };
}

// ============================================================================
// Dashboard Metrics (Computed 100% Locally Offline)
// ============================================================================

export async function getLocalDashboardMetrics(): Promise<{
  totalInvoices: number;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  pendingSyncCount: number;
  recentInvoices: InvoiceRecord[];
}> {
  const [invoices, payments, pendingSyncCount] = await Promise.all([
    offlineDb.invoices.filter((i) => !i.deletedAt && i.status !== 'archived').toArray(),
    offlineDb.payments.toArray(),
    offlineDb.syncQueue.count(),
  ]);

  const paidByInvoice = new Map<string, number>();
  for (const p of payments) {
    paidByInvoice.set(p.invoiceId, (paidByInvoice.get(p.invoiceId) || 0) + (Number(p.amount) || 0));
  }

  let totalBilled = 0;
  let totalPaid = 0;

  const enriched = invoices.map((inv) => {
    const paid = Math.round((paidByInvoice.get(inv.id) || 0) * 100) / 100;
    totalBilled += inv.totals?.totalDue || 0;
    totalPaid += paid;
    return { ...inv, paidAmount: paid };
  });

  enriched.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    totalInvoices: enriched.length,
    totalBilled: Math.round(totalBilled * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    outstandingBalance: Math.max(0, Math.round((totalBilled - totalPaid) * 100) / 100),
    pendingSyncCount,
    recentInvoices: enriched.slice(0, 5),
  };
}

// ============================================================================
// Full Local JSON Backup & Safe Restore
// ============================================================================

export async function exportLocalFullBackup(): Promise<string> {
  const [invoices, customers, payments, templates, syncQueue] = await Promise.all([
    offlineDb.invoices.toArray(),
    offlineDb.customers.toArray(),
    offlineDb.payments.toArray(),
    offlineDb.templates.toArray(),
    offlineDb.syncQueue.toArray(),
  ]);
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      invoices,
      customers,
      payments,
      templates,
      pendingSyncQueue: syncQueue,
    },
    null,
    2,
  );
}

export async function restoreLocalBackupMerge(jsonText: string): Promise<{
  invoicesAdded: number;
  customersAdded: number;
  paymentsAdded: number;
}> {
  const parsed = JSON.parse(jsonText) as {
    invoices?: InvoiceRecord[];
    customers?: CustomerRecord[];
    payments?: PaymentRecord[];
    templates?: StoredTemplateRecord[];
  };
  let invoicesAdded = 0;
  let customersAdded = 0;
  let paymentsAdded = 0;

  await offlineDb.transaction(
    'rw',
    offlineDb.invoices,
    offlineDb.customers,
    offlineDb.payments,
    offlineDb.templates,
    async () => {
      for (const c of parsed.customers || []) {
        const ex = await offlineDb.customers.get(c.id);
        if (!ex) {
          await offlineDb.customers.put(c);
          customersAdded += 1;
        }
      }
      for (const inv of parsed.invoices || []) {
        const ex = await offlineDb.invoices.get(inv.id);
        if (!ex) {
          await offlineDb.invoices.put(inv);
          invoicesAdded += 1;
        }
      }
      for (const p of parsed.payments || []) {
        const ex = await offlineDb.payments.get(p.id);
        if (!ex) {
          await offlineDb.payments.put(p);
          paymentsAdded += 1;
        }
      }
      for (const t of parsed.templates || []) {
        const ex = await offlineDb.templates.get(t.versionId);
        if (!ex) {
          await offlineDb.templates.put(t);
        }
      }
    },
  );

  return { invoicesAdded, customersAdded, paymentsAdded };
}
