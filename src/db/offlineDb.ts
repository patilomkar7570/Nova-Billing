import Dexie, { type Table } from 'dexie';
import { safeUuid } from '../../shared/uuid';
import type {
  ConflictRecord,
  CustomerRecord,
  DevicePairingConfig,
  InvoiceRecord,
  InvoiceTemplateConfig,
  PaymentRecord,
  SyncQueueOperation,
} from '../../shared/types';
import { DEFAULT_TEMPLATE_CONFIG } from '../../shared/defaultTemplate';

export interface StoredTemplateRecord extends InvoiceTemplateConfig {
  isActive: boolean;
}

export interface DeviceMetaEntry {
  key: string;
  value: unknown;
}

class RealAssetOfflineDatabase extends Dexie {
  invoices!: Table<InvoiceRecord, string>;
  customers!: Table<CustomerRecord, string>;
  payments!: Table<PaymentRecord, string>;
  templates!: Table<StoredTemplateRecord, string>;
  syncQueue!: Table<SyncQueueOperation, string>;
  conflicts!: Table<ConflictRecord, string>;
  deviceMeta!: Table<DeviceMetaEntry, string>;

  constructor() {
    super('RealAssetBillingOfflineDB');
    this.version(1).stores({
      invoices: 'id, invoiceNumber, status, customerId, updatedAt, syncStatus',
      customers: 'id, name, phone, gstin, updatedAt, syncStatus',
      payments: 'id, invoiceId, customerId, paymentDate, createdAt, syncStatus',
      templates: 'versionId, versionNumber, isActive',
      syncQueue: 'id, entityType, recordId, timestamp, nextRetryAt',
      conflicts: 'id, entityType, recordId, resolvedAt',
      deviceMeta: 'key',
    });
  }
}

export const offlineDb = new RealAssetOfflineDatabase();

/**
 * Requests persistent browser storage so OS does not evict IndexedDB under pressure.
 */
export async function ensurePersistentStorage(): Promise<{ persisted: boolean; error?: string }> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted();
      if (already) return { persisted: true };
      const granted = await navigator.storage.persist();
      return { persisted: granted };
    }
    return { persisted: false };
  } catch (err) {
    return { persisted: false, error: (err as Error).message };
  }
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await offlineDb.deviceMeta.get('deviceId');
  if (existing && typeof existing.value === 'string') {
    return existing.value;
  }
  const newId = `dev-${safeUuid()}`;
  await offlineDb.deviceMeta.put({ key: 'deviceId', value: newId });
  return newId;
}

export async function getPairingConfig(): Promise<DevicePairingConfig | null> {
  const entry = await offlineDb.deviceMeta.get('pairingConfig');
  return (entry?.value as DevicePairingConfig) ?? null;
}

export async function savePairingConfig(config: DevicePairingConfig | null): Promise<void> {
  if (!config) {
    await offlineDb.deviceMeta.delete('pairingConfig');
    return;
  }
  await offlineDb.deviceMeta.put({ key: 'pairingConfig', value: config });
}

export async function ensureLocalTemplate(): Promise<StoredTemplateRecord> {
  const active = await offlineDb.templates.filter((t) => t.isActive).first();
  if (active) return active;

  const anyTpl = await offlineDb.templates.orderBy('versionNumber').last();
  if (anyTpl) return anyTpl;

  const seed: StoredTemplateRecord = {
    ...DEFAULT_TEMPLATE_CONFIG,
    isActive: true,
  };
  await offlineDb.templates.put(seed);
  return seed;
}

export async function enqueueSyncOperation(
  op: Omit<SyncQueueOperation, 'id' | 'timestamp' | 'retryCount'>,
): Promise<SyncQueueOperation> {
  // Coalesce duplicate pending upserts for the same record so queue stays compact
  const existing = await offlineDb.syncQueue
    .where('recordId')
    .equals(op.recordId)
    .filter((item) => item.entityType === op.entityType && item.operationType === op.operationType)
    .first();

  const entry: SyncQueueOperation = {
    ...op,
    id: existing?.id || safeUuid(),
    timestamp: new Date().toISOString(),
    retryCount: 0,
    lastError: null,
    nextRetryAt: null,
  };

  try {
    await offlineDb.syncQueue.put(entry);
    return entry;
  } catch (err) {
    if ((err as Error)?.name === 'QuotaExceededError') {
      throw new Error('Device storage is full. Please free space or export a backup.');
    }
    throw err;
  }
}

export async function getPendingSyncCount(): Promise<number> {
  return offlineDb.syncQueue.count();
}

export async function getUnresolvedConflicts(): Promise<ConflictRecord[]> {
  return offlineDb.conflicts.filter((c) => !c.resolvedAt).toArray();
}

export async function getStorageStats(): Promise<{
  invoicesCount: number;
  customersCount: number;
  paymentsCount: number;
  pendingSyncCount: number;
  unresolvedConflictsCount: number;
}> {
  const [invoicesCount, customersCount, paymentsCount, pendingSyncCount, conflicts] = await Promise.all([
    offlineDb.invoices.filter((i) => !i.deletedAt).count(),
    offlineDb.customers.filter((c) => !c.deletedAt).count(),
    offlineDb.payments.count(),
    offlineDb.syncQueue.count(),
    getUnresolvedConflicts(),
  ]);
  return {
    invoicesCount,
    customersCount,
    paymentsCount,
    pendingSyncCount,
    unresolvedConflictsCount: conflicts.length,
  };
}
