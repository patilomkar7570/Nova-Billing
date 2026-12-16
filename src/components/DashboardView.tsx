import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  FilePlus2,
  IndianRupee,
  RefreshCw,
  Users,
  Wifi,
} from 'lucide-react';
import type { ConnectionState, InvoiceRecord, PaymentRecord } from '../../shared/types';
import { formatINR } from '../../shared/indianCurrency';

interface DashboardViewProps {
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  pendingSyncCount: number;
  connectionState: ConnectionState;
  lastSyncAt: string | null;
  syncError?: string;
  darkMode?: boolean;
  onSyncNow: () => Promise<void>;
  onCreateInvoice: () => void;
  onOpenInvoice: (inv: InvoiceRecord) => void;
  onOpenCustomers: () => void;
}

export function DashboardView({
  invoices,
  payments,
  pendingSyncCount,
  connectionState,
  lastSyncAt,
  syncError,
  darkMode = false,
  onSyncNow,
  onCreateInvoice,
  onOpenInvoice,
  onOpenCustomers,
}: DashboardViewProps) {
  const activeInvoices = invoices.filter((i) => !i.deletedAt && i.status !== 'archived');
  const paidMap = new Map<string, number>();
  for (const p of payments) {
    paidMap.set(p.invoiceId, (paidMap.get(p.invoiceId) || 0) + (Number(p.amount) || 0));
  }

  let totalBilled = 0;
  let totalPaid = 0;
  for (const inv of activeInvoices) {
    totalBilled += inv.totals?.totalDue || 0;
    totalPaid += paidMap.get(inv.id) || 0;
  }
  const outstanding = Math.max(0, Math.round((totalBilled - totalPaid) * 100) / 100);
  const recent = [...activeInvoices].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);

  const cardClass = `rounded-xl border p-4 ${
    darkMode ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
  }`;

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      {/* Connection & Sync Banner */}
      <div className={`${cardClass} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <div className="flex items-start sm:items-center gap-3">
          {connectionState === 'online' ? (
            <Wifi className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5 sm:mt-0" />
          ) : connectionState === 'error' ? (
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5 sm:mt-0" />
          ) : (
            <CloudOff className="w-5 h-5 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
          )}
          <div>
            <div className="text-sm font-bold flex items-center gap-2 flex-wrap">
              <span>
                {connectionState === 'online'
                  ? 'Connected to Primary PC'
                  : connectionState === 'syncing'
                    ? 'Synchronising...'
                    : connectionState === 'error'
                      ? 'Sync Error'
                      : 'Offline Mode (Local Storage)'}
              </span>
              {pendingSyncCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                  {pendingSyncCount} Pending Sync
                </span>
              )}
            </div>
            <div className={`text-xs mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              {syncError
                ? syncError
                : lastSyncAt
                  ? `Last synced: ${new Date(lastSyncAt).toLocaleString('en-IN')}`
                  : 'All billing features work offline. Syncs automatically when PC is reachable.'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onSyncNow()}
          disabled={connectionState === 'syncing'}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D1B3D] hover:bg-[#152857] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${connectionState === 'syncing' ? 'animate-spin' : ''}`} />
          <span>{connectionState === 'syncing' ? 'Syncing...' : 'Sync Now'}</span>
        </button>
      </div>

      {/* KPI Summary Cards (100% Local Calculation) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={cardClass}>
          <div className="text-xs text-slate-400">Total Invoices</div>
          <div className="text-2xl font-bold mt-1">{activeInvoices.length}</div>
        </div>
        <div className={cardClass}>
          <div className="text-xs text-slate-400">Total Billed</div>
          <div className="text-xl sm:text-2xl font-bold mt-1 tabular-nums">₹{formatINR(totalBilled, 0)}</div>
        </div>
        <div className={cardClass}>
          <div className="text-xs text-slate-400">Payments Received</div>
          <div className="text-xl sm:text-2xl font-bold mt-1 text-emerald-600 tabular-nums">
            ₹{formatINR(totalPaid, 0)}
          </div>
        </div>
        <div className={cardClass}>
          <div className="text-xs text-slate-400">Outstanding Balance</div>
          <div className="text-xl sm:text-2xl font-bold mt-1 text-[#b68d2c] tabular-nums">
            ₹{formatINR(outstanding, 0)}
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onCreateInvoice}
          className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0D1B3D] hover:bg-[#152857] text-white text-sm font-semibold cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>Create Invoice</span>
        </button>
        <button
          type="button"
          onClick={onOpenCustomers}
          className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl border text-sm font-semibold cursor-pointer ${
            darkMode
              ? 'bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-100'
              : 'bg-white border-slate-200 hover:bg-slate-50 text-[#0D1B3D]'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Customers</span>
        </button>
      </div>

      {/* Recent Invoices */}
      <div className={cardClass}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold">Recent Invoices</h2>
          <span className="text-[11px] text-slate-400">Calculated from local records</span>
        </div>
        {recent.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">No invoices yet. Tap Create Invoice to begin.</p>
        ) : (
          <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
            {recent.map((inv) => {
              const paid = paidMap.get(inv.id) || 0;
              const bal = Math.max(0, (inv.totals?.totalDue || 0) - paid);
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => onOpenInvoice(inv)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:opacity-80 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold truncate">{inv.customer.name || 'Unnamed Client'}</span>
                      {inv.syncStatus === 'pending' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          Pending Sync
                        </span>
                      )}
                      {inv.syncStatus === 'synced' && (
                        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {inv.invoiceNumber} • {inv.meta.invoiceDate}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold tabular-nums flex items-center justify-end gap-0.5">
                      <IndianRupee className="w-3 h-3" />
                      {formatINR(inv.totals?.totalDue || 0, 0)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {bal > 0 ? `Due: ₹${formatINR(bal, 0)}` : 'Paid'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
