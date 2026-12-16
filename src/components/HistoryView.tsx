import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Copy,
  FileEdit,
  FolderOpen,
  Lock,
  Search,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { InvoiceRecord } from '../../shared/types';
import { formatINR } from '../../shared/indianCurrency';

interface HistoryViewProps {
  invoices: InvoiceRecord[];
  searchQuery: string;
  darkMode?: boolean;
  onSearchChange: (q: string) => void;
  onOpenInvoice: (invoice: InvoiceRecord) => void;
  onDuplicateInvoice: (invoice: InvoiceRecord) => Promise<void>;
  onToggleArchive: (invoice: InvoiceRecord, archived: boolean) => Promise<void>;
  onToggleLock: (invoice: InvoiceRecord, isLocked: boolean) => Promise<void>;
  onDeleteInvoice: (invoice: InvoiceRecord) => Promise<void>;
}

type FilterTab = 'active' | 'draft' | 'final' | 'archived';

export function HistoryView({
  invoices,
  searchQuery,
  darkMode = false,
  onSearchChange,
  onOpenInvoice,
  onDuplicateInvoice,
  onToggleArchive,
  onToggleLock,
  onDeleteInvoice,
}: HistoryViewProps) {
  const [tab, setTab] = useState<FilterTab>('active');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = invoices.filter((inv) => {
    if (tab === 'archived' && inv.status !== 'archived') return false;
    if (tab === 'draft' && inv.status !== 'draft') return false;
    if (tab === 'final' && inv.status !== 'final') return false;
    if (tab === 'active' && inv.status === 'archived') return false;

    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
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

  const runAction = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className={`text-xl font-bold ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>Saved Invoices</h1>
          <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Search, open, duplicate, archive, or delete saved invoices.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by number, client, project..."
            className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D1B3D]/20 focus:border-[#0D1B3D] ${
              darkMode
                ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'active', label: 'All Active' },
            { id: 'draft', label: 'Drafts' },
            { id: 'final', label: 'Finalized' },
            { id: 'archived', label: 'Archived' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? 'bg-[#0D1B3D] text-white'
                : darkMode
                  ? 'bg-slate-900 text-slate-300 border border-slate-700 hover:bg-slate-800'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div
          className={`rounded-xl border p-10 text-center space-y-2 ${
            darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <p className={`text-sm font-medium ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
            No invoices match your filter.
          </p>
          <p className="text-xs text-slate-400">Try a different search term or status tab.</p>
          {searchQuery.trim() && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="mt-2 inline-flex items-center px-3 py-1.5 rounded-lg bg-[#0D1B3D] text-white text-xs font-semibold cursor-pointer"
            >
              Clear Search
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((inv) => {
            const isBusy = busyId === inv.id;
            return (
              <div
                key={inv.id}
                className={`rounded-xl border p-4 shadow-xs transition-colors ${
                  darkMode
                    ? 'bg-slate-900 border-slate-800 hover:border-slate-600'
                    : 'bg-white border-slate-200 hover:border-[#0D1B3D]/30'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm font-bold ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>
                        {inv.invoiceNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                          inv.status === 'archived'
                            ? 'bg-slate-100 text-slate-600'
                            : inv.status === 'final'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {inv.status}
                      </span>
                      {inv.isLocked && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#D4AF5A]/20 text-[#b68d2c]">
                          <Lock className="w-3 h-3" /> Locked
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        Template v{inv.templateSnapshot.versionNumber}
                      </span>
                    </div>

                    <div className={`text-sm font-medium truncate ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                      {inv.customer.name || 'Unnamed Customer'}
                    </div>
                    <div className={`text-xs flex items-center gap-3 flex-wrap ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                      <span>Date: {inv.meta.invoiceDate}</span>
                      {inv.propertyDetails.propertyAddress && (
                        <span className="truncate max-w-xs">Property: {inv.propertyDetails.propertyAddress}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                    <div className="text-left sm:text-right">
                      <div className="text-[11px] text-slate-400">Total Due</div>
                      <div className={`text-base font-bold tabular-nums ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>
                        ₹{formatINR(inv.totals.totalDue, 2)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onOpenInvoice(inv)}
                        className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#0D1B3D] hover:bg-[#152857] text-white text-xs font-medium cursor-pointer"
                      >
                        {inv.status === 'draft' ? <FileEdit className="w-3.5 h-3.5" /> : <FolderOpen className="w-3.5 h-3.5" />}
                        {inv.status === 'draft' ? 'Reopen Draft' : 'Open'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runAction(inv.id, () => onDuplicateInvoice(inv))}
                        title="Duplicate with new invoice number"
                        className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                          darkMode
                            ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Duplicate
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runAction(inv.id, () => onToggleLock(inv, !inv.isLocked))}
                        title={inv.isLocked ? 'Unlock invoice' : 'Lock invoice'}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          darkMode
                            ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        {inv.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runAction(inv.id, () => onToggleArchive(inv, inv.status !== 'archived'))}
                        title={inv.status === 'archived' ? 'Restore from archive' : 'Archive invoice'}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          darkMode
                            ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        {inv.status === 'archived' ? (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {confirmDeleteId === inv.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setConfirmDeleteId(null);
                              await runAction(inv.id, () => onDeleteInvoice(inv));
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className={`px-2 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                              darkMode
                                ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(inv.id)}
                          title="Delete invoice"
                          aria-label={`Delete ${inv.invoiceNumber}`}
                          className={`p-1.5 rounded-lg border cursor-pointer ${
                            darkMode
                              ? 'border-slate-700 hover:bg-red-950/60 hover:text-red-400 hover:border-red-800 text-slate-400'
                              : 'border-slate-200 hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-slate-500'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
