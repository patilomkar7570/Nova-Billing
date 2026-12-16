import type {
  AuthUser,
  ConflictRecord,
  CustomerRecord,
  InvoiceRecord,
  InvoiceTemplateConfig,
  PairedDeviceInfo,
  PaymentMethod,
  PaymentRecord,
} from '../../shared/types';
import {
  activateLocalTemplateVersion,
  allocateNextLocalInvoiceNumber,
  deleteLocalCustomer,
  deleteLocalInvoice,
  duplicateLocalInvoice,
  listLocalCustomers,
  listLocalInvoices,
  listLocalPayments,
  listLocalTemplateVersions,
  recordLocalPayment,
  saveLocalCustomer,
  saveLocalInvoice,
  saveLocalTemplateVersion,
  setLocalInvoiceArchive,
  setLocalInvoiceLock,
} from '../db/localStore';
import { ensureLocalTemplate, offlineDb } from '../db/offlineDb';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function isPrimaryPcHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (Boolean((window as unknown as { pywebview?: unknown }).pywebview)) return true;
  // Local Wrangler/Vite dev on loopback also acts as direct server host
  return ['localhost', '127.0.0.1'].includes(window.location.hostname) && window.location.protocol === 'http:';
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export const api = {
  // Auth (retained for compatibility)
  authStatus: () => request<{ hasUsers: boolean; user: AuthUser | null }>('/api/auth/status'),
  setupOwner: (payload: { email: string; name: string; password: string }) =>
    request<{ user: AuthUser }>('/api/auth/setup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    request<{ user: AuthUser }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),

  // Templates
  getActiveTemplate: async () => {
    if (!isPrimaryPcHost()) {
      return { template: await ensureLocalTemplate() };
    }
    return request<{ template: InvoiceTemplateConfig }>('/api/templates/active');
  },
  getTemplateVersions: async () => {
    if (!isPrimaryPcHost()) {
      return { versions: await listLocalTemplateVersions() };
    }
    return request<{ versions: Array<InvoiceTemplateConfig & { isActive: boolean }> }>('/api/templates/versions');
  },
  saveTemplateVersion: async (template: InvoiceTemplateConfig, versionNote?: string) => {
    if (!isPrimaryPcHost()) {
      return { template: await saveLocalTemplateVersion(template, versionNote) };
    }
    return request<{ template: InvoiceTemplateConfig }>('/api/templates/versions', {
      method: 'POST',
      body: JSON.stringify({ template, versionNote }),
    });
  },
  activateTemplateVersion: async (versionId: string) => {
    if (!isPrimaryPcHost()) {
      return { template: await activateLocalTemplateVersion(versionId) };
    }
    return request<{ template: InvoiceTemplateConfig }>(`/api/templates/versions/${encodeURIComponent(versionId)}/activate`, {
      method: 'POST',
    });
  },

  // Invoices (Offline-First on Mobile PWA, Direct SQLite on Primary PC)
  getNetworkInfo: () =>
    request<{
      port: number;
      httpsPort?: number;
      localhostUrl: string;
      lanUrl: string | null;
      lanHttpUrl?: string | null;
      hostnameUrl?: string;
      caCertUrl?: string;
      caFingerprint?: string;
    }>('/api/network-info'),

  getNextInvoiceNumber: async () => {
    if (!isPrimaryPcHost()) {
      const tpl = await ensureLocalTemplate();
      const alloc = await allocateNextLocalInvoiceNumber(tpl.invoiceNumberPrefix);
      return { nextNumber: alloc.invoiceNumber, isLocalDraft: alloc.isLocalDraft };
    }
    return request<{ nextNumber: string; isLocalDraft?: boolean }>('/api/invoices/next-number');
  },
  listInvoices: async (q = '', status = 'active') => {
    if (!isPrimaryPcHost()) {
      return { invoices: await listLocalInvoices(q, status) };
    }
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    return request<{ invoices: InvoiceRecord[] }>(`/api/invoices?${params.toString()}`);
  },
  getInvoice: async (id: string) => {
    if (!isPrimaryPcHost()) {
      const invoice = await offlineDb.invoices.get(id);
      if (!invoice) throw new ApiError('Invoice not found.', 404);
      return { invoice };
    }
    return request<{ invoice: InvoiceRecord }>(`/api/invoices/${encodeURIComponent(id)}`);
  },
  createInvoice: async (invoice: InvoiceRecord) => {
    if (!isPrimaryPcHost()) {
      return { invoice: await saveLocalInvoice(invoice) };
    }
    return request<{ invoice: InvoiceRecord }>('/api/invoices', { method: 'POST', body: JSON.stringify({ invoice }) });
  },
  updateInvoice: async (id: string, invoice: InvoiceRecord) => {
    if (!isPrimaryPcHost()) {
      return { invoice: await saveLocalInvoice({ ...invoice, id }) };
    }
    return request<{ invoice: InvoiceRecord }>(`/api/invoices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ invoice }),
    });
  },
  lockInvoice: async (id: string, isLocked: boolean) => {
    if (!isPrimaryPcHost()) {
      return { invoice: await setLocalInvoiceLock(id, isLocked) };
    }
    return request<{ invoice: InvoiceRecord }>(`/api/invoices/${encodeURIComponent(id)}/lock`, {
      method: 'POST',
      body: JSON.stringify({ isLocked }),
    });
  },
  archiveInvoice: async (id: string, archived: boolean) => {
    if (!isPrimaryPcHost()) {
      return { invoice: await setLocalInvoiceArchive(id, archived) };
    }
    return request<{ invoice: InvoiceRecord }>(`/api/invoices/${encodeURIComponent(id)}/archive`, {
      method: 'POST',
      body: JSON.stringify({ archived }),
    });
  },
  duplicateInvoice: async (id: string) => {
    if (!isPrimaryPcHost()) {
      return { invoice: await duplicateLocalInvoice(id) };
    }
    return request<{ invoice: InvoiceRecord }>(`/api/invoices/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    });
  },
  deleteInvoice: async (id: string) => {
    if (!isPrimaryPcHost()) {
      await deleteLocalInvoice(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/invoices/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // Customers (Offline-First on Mobile, SQLite on PC)
  listCustomers: async (q = '') => {
    if (!isPrimaryPcHost()) {
      return { customers: await listLocalCustomers(q) };
    }
    return request<{ customers: CustomerRecord[] }>(`/api/customers?q=${encodeURIComponent(q)}`);
  },
  saveCustomer: async (
    customer: Omit<CustomerRecord, 'id' | 'version' | 'deviceId' | 'syncStatus' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
  ) => {
    if (!isPrimaryPcHost()) {
      return { customer: await saveLocalCustomer(customer) };
    }
    return request<{ customer: CustomerRecord }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ customer }),
    });
  },
  deleteCustomer: async (id: string) => {
    if (!isPrimaryPcHost()) {
      await deleteLocalCustomer(id);
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/customers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // Payments (Offline-First on Mobile, SQLite on PC)
  listPayments: async (invoiceId?: string) => {
    if (!isPrimaryPcHost()) {
      return { payments: await listLocalPayments(invoiceId) };
    }
    const qs = invoiceId ? `?invoiceId=${encodeURIComponent(invoiceId)}` : '';
    return request<{ payments: PaymentRecord[] }>(`/api/payments${qs}`);
  },
  recordPayment: async (payment: {
    invoiceId: string;
    invoiceNumber: string;
    customerId?: string | null;
    customerName: string;
    amount: number;
    method: PaymentMethod;
    paymentDate: string;
    referenceNo: string;
    notes: string;
  }) => {
    if (!isPrimaryPcHost()) {
      return { payment: await recordLocalPayment(payment) };
    }
    return request<{ payment: PaymentRecord }>('/api/payments', {
      method: 'POST',
      body: JSON.stringify({ payment }),
    });
  },

  // Device Pairing & Management (PC Host)
  createPairingToken: () =>
    request<{
      pairingToken: string;
      expiresAt: string;
      httpsUrl: string;
      httpUrl: string;
      hostnameUrl: string;
      caCertUrl: string;
      caFingerprint?: string;
    }>('/api/device/pairing-token', { method: 'POST' }),
  getDesktopStatus: () =>
    request<{
      platform?: 'windows' | 'mac' | 'linux';
      deviceName?: string;
      integrityStatus: string;
      autoStart: boolean;
      minimizeToTray: boolean;
      traySupported: boolean;
      backupDir: string;
      latestBackup: { name: string; size: number; modifiedAt: string } | null;
      httpsUrl: string;
      hostnameUrl: string;
      caCertUrl: string;
      caFingerprint: string;
    }>('/api/desktop/status'),
  updateDesktopSettings: (settings: {
    minimizeToTray?: boolean;
    autoStart?: boolean;
  }) =>
    request<{ ok: boolean }>('/api/desktop/settings', {
      method: 'POST',
      body: JSON.stringify(settings),
    }),
  listDevices: () => request<{ devices: PairedDeviceInfo[] }>('/api/devices'),
  revokeDevice: (deviceId: string) =>
    request<{ ok: boolean }>(`/api/devices/${encodeURIComponent(deviceId)}/revoke`, { method: 'POST' }),
  activateDevice: (deviceId: string) =>
    request<{ ok: boolean }>(`/api/devices/${encodeURIComponent(deviceId)}/activate`, { method: 'POST' }),

  // Conflicts & Backups (PC Host)
  listConflicts: () => request<{ conflicts: ConflictRecord[] }>('/api/conflicts'),
  resolveConflict: (id: string, resolution: 'keep_local' | 'keep_server' | 'create_copy') =>
    request<{ ok: boolean }>(`/api/conflicts/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution }),
    }),
  createDbBackupFile: () =>
    request<{ fileName: string; path: string; size: number }>('/api/backup/create-file', { method: 'POST' }),
  listDbBackups: () =>
    request<{ backupDir: string; backups: Array<{ name: string; size: number; modifiedAt: string }> }>(
      '/api/backup/list',
    ),
  exportFullBackup: () => request<Record<string, unknown>>('/api/backup/export'),
  restoreFullBackup: (payload: unknown) =>
    request<{ invoicesAdded: number; customersAdded: number; paymentsAdded: number }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
