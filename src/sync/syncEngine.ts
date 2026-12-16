import type {
  ConflictRecord,
  ConnectionState,
  CustomerRecord,
  DevicePairingConfig,
  InvoiceRecord,
  InvoiceTemplateConfig,
  PaymentRecord,
} from '../../shared/types';
import {
  getOrCreateDeviceId,
  getPairingConfig,
  getPendingSyncCount,
  offlineDb,
  savePairingConfig,
} from '../db/offlineDb';
import { safeUuid } from '../../shared/uuid';

export interface SyncRunResult {
  state: ConnectionState;
  pushed: number;
  pulledInvoices: number;
  pulledCustomers: number;
  pulledPayments: number;
  conflicts: ConflictRecord[];
  error?: string;
}

function detectDeviceType(): 'ios' | 'android' | 'desktop' | 'web' {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if ((window as unknown as { pywebview?: unknown }).pywebview) return 'desktop';
  return 'web';
}

export async function pairWithPrimaryPc(params: {
  pcUrl: string;
  pcHostname?: string;
  pairingToken: string;
  deviceName?: string;
}): Promise<DevicePairingConfig> {
  const cleanUrl = params.pcUrl.trim().replace(/\/+$/, '');
  const cleanHost = params.pcHostname?.trim().replace(/\/+$/, '') || '';
  const deviceId = await getOrCreateDeviceId();
  const deviceType = detectDeviceType();
  const deviceName =
    params.deviceName?.trim() ||
    (deviceType === 'ios' ? 'iPhone / iPad' : deviceType === 'android' ? 'Android Phone' : 'Mobile Browser');

  const candidates = [cleanUrl, cleanHost].filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);
  if (candidates.length === 0) {
    throw new Error('Primary PC URL is required.');
  }

  let res: Response | null = null;
  let usedUrl = cleanUrl;
  let lastErr: unknown = null;
  for (const base of candidates) {
    try {
      res = await fetch(`${base}/api/device/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingToken: params.pairingToken.trim(),
          deviceId,
          deviceName,
          deviceType,
        }),
        signal: AbortSignal.timeout(5000),
      });
      usedUrl = base;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!res) {
    throw lastErr instanceof Error ? lastErr : new Error('Could not reach Primary PC on local Wi-Fi.');
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    deviceId: string;
    deviceToken: string;
    reservedRangeStart: number;
    reservedRangeEnd: number;
    activeTemplate?: InvoiceTemplateConfig;
  };

  if (!res.ok) {
    throw new Error(data.error || `Pairing failed (${res.status})`);
  }

  const config: DevicePairingConfig = {
    deviceId: data.deviceId,
    deviceName,
    deviceType,
    pcUrl: usedUrl,
    pcHostname: cleanHost || undefined,
    deviceToken: data.deviceToken,
    pairedAt: new Date().toISOString(),
    lastSyncAt: null,
    syncCursor: null,
    reservedRangeStart: data.reservedRangeStart,
    reservedRangeEnd: data.reservedRangeEnd,
    reservedNextSeq: data.reservedRangeStart,
  };

  await savePairingConfig(config);

  if (data.activeTemplate) {
    const existing = await offlineDb.templates.toArray();
    for (const t of existing) {
      if (t.isActive) await offlineDb.templates.update(t.versionId, { isActive: false });
    }
    await offlineDb.templates.put({ ...data.activeTemplate, isActive: true });
  }

  return config;
}

export async function resolveReachableEndpoint(
  pairing: DevicePairingConfig,
): Promise<{ status: 'online' | 'offline' | 'revoked'; baseUrl: string }> {
  if (!navigator.onLine) return { status: 'offline', baseUrl: pairing.pcUrl };

  const candidates = [
    pairing.pcUrl?.replace(/\/+$/, ''),
    pairing.pcHostname?.replace(/\/+$/, ''),
    window.location.origin.startsWith('https://') ? window.location.origin : '',
  ].filter((u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx);

  for (const url of candidates) {
    try {
      const res = await fetch(`${url}/api/device/status`, {
        headers: {
          'X-Device-Token': pairing.deviceToken,
          Authorization: `Bearer ${pairing.deviceToken}`,
        },
        signal: AbortSignal.timeout(2500),
      });
      if (res.status === 401 || res.status === 403) {
        return { status: 'revoked', baseUrl: url };
      }
      if (res.ok) {
        return { status: 'online', baseUrl: url };
      }
    } catch {
      // Try mDNS hostname fallback if DHCP IP changed
    }
  }
  return { status: 'offline', baseUrl: pairing.pcUrl };
}

export async function checkPcReachable(pairing: DevicePairingConfig): Promise<'online' | 'offline' | 'revoked'> {
  const res = await resolveReachableEndpoint(pairing);
  return res.status;
}

export async function runTwoWaySync(force = false): Promise<SyncRunResult> {
  const pairing = await getPairingConfig();
  const pendingCount = await getPendingSyncCount();

  if (!pairing) {
    return {
      state: pendingCount > 0 ? 'pending' : 'offline',
      pushed: 0,
      pulledInvoices: 0,
      pulledCustomers: 0,
      pulledPayments: 0,
      conflicts: [],
    };
  }

  if (!navigator.onLine) {
    return {
      state: pendingCount > 0 ? 'pending' : 'offline',
      pushed: 0,
      pulledInvoices: 0,
      pulledCustomers: 0,
      pulledPayments: 0,
      conflicts: [],
    };
  }

  const resolved = await resolveReachableEndpoint(pairing);
  const reachability = resolved.status;
  const activeBaseUrl = resolved.baseUrl;
  if (reachability === 'revoked') {
    return {
      state: 'error',
      pushed: 0,
      pulledInvoices: 0,
      pulledCustomers: 0,
      pulledPayments: 0,
      conflicts: [],
      error: 'Device access was revoked by the PC administrator. Re-pair to continue syncing.',
    };
  }
  if (reachability === 'offline') {
    return {
      state: pendingCount > 0 ? 'pending' : 'offline',
      pushed: 0,
      pulledInvoices: 0,
      pulledCustomers: 0,
      pulledPayments: 0,
      conflicts: [],
    };
  }

  const now = new Date().toISOString();
  let pushedCount = 0;
  const detectedConflicts: ConflictRecord[] = [];

  try {
    // 1. UPLOAD (Push pending operations)
    const allOps = await offlineDb.syncQueue.orderBy('timestamp').toArray();
    const readyOps = force
      ? allOps
      : allOps.filter((op) => !op.nextRetryAt || op.nextRetryAt <= now);

    if (readyOps.length > 0) {
      const pushRes = await fetch(`${activeBaseUrl}/api/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Token': pairing.deviceToken,
          Authorization: `Bearer ${pairing.deviceToken}`,
        },
        body: JSON.stringify({
          deviceId: pairing.deviceId,
          operations: readyOps,
        }),
      });

      const pushData = (await pushRes.json().catch(() => ({}))) as {
        error?: string;
        acknowledgedIds?: string[];
        numberMappings?: Record<string, string>;
        conflicts?: ConflictRecord[];
      };

      if (!pushRes.ok) {
        throw new Error(pushData.error || `Sync push failed (${pushRes.status})`);
      }

      const ackSet = new Set(pushData.acknowledgedIds || []);
      const numberMappings = pushData.numberMappings || {};

      for (const op of readyOps) {
        if (ackSet.has(op.id)) {
          await offlineDb.syncQueue.delete(op.id);
          pushedCount += 1;

          if (op.entityType === 'invoice') {
            const officialNum = numberMappings[op.recordId];
            await offlineDb.invoices.update(op.recordId, {
              syncStatus: 'synced',
              ...(officialNum ? { invoiceNumber: officialNum, localDraftNumber: false } : {}),
            });
          } else if (op.entityType === 'customer') {
            await offlineDb.customers.update(op.recordId, { syncStatus: 'synced' });
          } else if (op.entityType === 'payment') {
            await offlineDb.payments.update(op.recordId, { syncStatus: 'synced' });
          }
        }
      }

      for (const c of pushData.conflicts || []) {
        await offlineDb.conflicts.put(c);
        detectedConflicts.push(c);
      }
    }

    // 2. DOWNLOAD (Pull server changes since syncCursor)
    const pullUrl = `${activeBaseUrl}/api/sync/pull?since=${encodeURIComponent(pairing.syncCursor || '')}`;
    const pullRes = await fetch(pullUrl, {
      headers: {
        'X-Device-Token': pairing.deviceToken,
        Authorization: `Bearer ${pairing.deviceToken}`,
      },
    });

    if (!pullRes.ok) {
      throw new Error(`Sync pull failed (${pullRes.status})`);
    }

    const pullData = (await pullRes.json()) as {
      invoices: InvoiceRecord[];
      customers: CustomerRecord[];
      payments: PaymentRecord[];
      templates: Array<InvoiceTemplateConfig & { isActive: boolean }>;
      serverTime: string;
    };

    const remainingQueue = await offlineDb.syncQueue.toArray();
    const pendingRecordIds = new Set(remainingQueue.map((q) => q.recordId));

    let pulledCustomers = 0;
    for (const c of pullData.customers || []) {
      if (pendingRecordIds.has(c.id)) continue;
      await offlineDb.customers.put({ ...c, syncStatus: 'synced' });
      pulledCustomers += 1;
    }

    let pulledPayments = 0;
    for (const p of pullData.payments || []) {
      await offlineDb.payments.put({ ...p, syncStatus: 'synced' });
      pulledPayments += 1;
    }

    let pulledInvoices = 0;
    for (const inv of pullData.invoices || []) {
      if (pendingRecordIds.has(inv.id)) continue;
      const localPaid = await offlineDb.payments.where('invoiceId').equals(inv.id).toArray();
      const paidAmount = Math.round(localPaid.reduce((s, p) => s + p.amount, 0) * 100) / 100;
      await offlineDb.invoices.put({ ...inv, paidAmount, syncStatus: 'synced' });
      pulledInvoices += 1;
    }

    for (const t of pullData.templates || []) {
      await offlineDb.templates.put(t);
    }

    await savePairingConfig({
      ...pairing,
      syncCursor: pullData.serverTime,
      lastSyncAt: pullData.serverTime,
    });

    const leftPending = await getPendingSyncCount();
    return {
      state: leftPending > 0 ? 'pending' : 'online',
      pushed: pushedCount,
      pulledInvoices,
      pulledCustomers,
      pulledPayments,
      conflicts: detectedConflicts,
    };
  } catch (err) {
    // Exponential backoff on failed sync operations
    const allOps = await offlineDb.syncQueue.toArray();
    const msg = (err as Error).message || 'Synchronisation failed';
    for (const op of allOps) {
      const nextRetry = op.retryCount + 1;
      const delayMs = Math.min(5 * 60 * 1000, Math.pow(2, nextRetry) * 2000);
      await offlineDb.syncQueue.update(op.id, {
        retryCount: nextRetry,
        lastError: msg,
        nextRetryAt: new Date(Date.now() + delayMs).toISOString(),
      });
    }
    return {
      state: 'error',
      pushed: pushedCount,
      pulledInvoices: 0,
      pulledCustomers: 0,
      pulledPayments: 0,
      conflicts: detectedConflicts,
      error: msg,
    };
  }
}

export async function resolveConflictOnDevice(
  conflictId: string,
  resolution: 'keep_local' | 'keep_server' | 'create_copy',
): Promise<void> {
  const conflict = await offlineDb.conflicts.get(conflictId);
  if (!conflict) return;
  const now = new Date().toISOString();

  if (conflict.entityType === 'invoice') {
    const serverInv = conflict.serverPayload as InvoiceRecord;
    const localInv = conflict.localPayload as InvoiceRecord;

    if (resolution === 'keep_server') {
      await offlineDb.invoices.put({ ...serverInv, syncStatus: 'synced' });
    } else if (resolution === 'keep_local') {
      await offlineDb.invoices.put({ ...localInv, syncStatus: 'synced' });
    } else if (resolution === 'create_copy') {
      await offlineDb.invoices.put({ ...serverInv, syncStatus: 'synced' });
      const copyInv: InvoiceRecord = {
        ...localInv,
        id: safeUuid(),
        invoiceNumber: `${localInv.invoiceNumber}-COPY`,
        status: 'draft',
        isLocked: false,
        syncStatus: 'pending',
        updatedAt: now,
      };
      await offlineDb.invoices.put(copyInv);
    }
  }

  await offlineDb.conflicts.update(conflictId, {
    resolvedAt: now,
    resolution,
  });

  const pairing = await getPairingConfig();
  if (pairing && navigator.onLine) {
    await fetch(`${pairing.pcUrl}/api/conflicts/${encodeURIComponent(conflictId)}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': pairing.deviceToken,
      },
      body: JSON.stringify({ resolution }),
    }).catch(() => {});
  }
}
