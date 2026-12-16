import { useEffect, useState } from 'react';
import {
  History,
  Home,
  Info,
  Lock,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { InvoiceRecord } from '../../shared/types';
import { formatINR } from '../../shared/indianCurrency';
import { Tooltip } from './Tooltip';

export type AppView = 'create' | 'history' | 'settings';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  recentInvoices: InvoiceRecord[];
  activeInvoiceId?: string;
  darkMode?: boolean;
  onSelectInvoice: (invoice: InvoiceRecord) => void;
  onNewInvoice: () => void;
  onDeleteInvoice?: (invoice: InvoiceRecord) => Promise<void>;
}

function formatSidebarDate(raw: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function Sidebar({
  open,
  onClose,
  activeView,
  onNavigate,
  searchQuery,
  onSearchChange,
  recentInvoices,
  activeInvoiceId,
  darkMode = false,
  onSelectInvoice,
  onNewInvoice,
  onDeleteInvoice,
}: SidebarProps) {
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    invoice: InvoiceRecord;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [infoInvoice, setInfoInvoice] = useState<InvoiceRecord | null>(null);

  useEffect(() => {
    if (!open) {
      setContextMenu(null);
      setConfirmDeleteId(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (infoInvoice) {
          setInfoInvoice(null);
        } else if (contextMenu) {
          setContextMenu(null);
        } else {
          onClose();
        }
      }
    };
    const onWindowClick = () => {
      setContextMenu(null);
      setConfirmDeleteId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onWindowClick);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onWindowClick);
    };
  }, [open, onClose, contextMenu, infoInvoice]);

  const filteredRecent = searchQuery.trim()
    ? recentInvoices.filter((inv) => {
        const q = searchQuery.toLowerCase();
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.customer.name.toLowerCase().includes(q) ||
          (inv.propertyDetails.propertyAddress || '').toLowerCase().includes(q)
        );
      })
    : recentInvoices.slice(0, 10);

  return (
    <>
      {/* Backdrop */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] no-print"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Drawer */}
      <aside
        className={`fixed top-0 left-0 z-50 h-full w-80 max-w-[85vw] border-r shadow-2xl flex flex-col transition-transform duration-200 ease-out no-print ${
          darkMode ? 'bg-slate-900 text-slate-100 border-slate-700' : 'bg-white text-slate-800 border-slate-200'
        } ${open ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Main Navigation"
      >
        {/* Header */}
        <div className={`px-4 py-4 border-b flex items-center justify-between ${darkMode ? 'border-slate-700' : 'border-slate-200'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/logo.png" alt="Apex Realty" className="w-9 h-9 rounded bg-white p-0.5 object-contain shrink-0" />
            <div className="min-w-0">
              <div className={`text-sm font-bold tracking-wide truncate ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>
                APEX REALTY
              </div>
              <div className={`text-[11px] font-medium truncate ${darkMode ? 'text-[#D4AF5A]' : 'text-[#9e7c2b]'}`}>
                Invoice &amp; Billing
              </div>
            </div>
          </div>
          <Tooltip label="Close menu">
            <button
              type="button"
              onClick={onClose}
              className={`p-2 rounded-lg cursor-pointer ${
                darkMode ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
              }`}
              aria-label="Close menu"
            >
              <X className="w-5 h-5" />
            </button>
          </Tooltip>
        </div>

        {/* Search at Top of Sidebar */}
        <div className={`p-3 border-b ${darkMode ? 'border-slate-700' : 'border-slate-200'}`}>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search client, invoice, property..."
              aria-label="Search invoices"
              className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400 focus:ring-[#D4AF5A]/30 focus:border-[#D4AF5A]'
                  : 'bg-slate-100 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:ring-[#0D1B3D]/20 focus:border-[#0D1B3D] focus:bg-white'
              }`}
            />
          </div>
        </div>

        {/* Primary Actions */}
        <div className="p-3 space-y-1">
          <button
            type="button"
            onClick={() => {
              onNewInvoice();
              onClose();
            }}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              activeView === 'create'
                ? 'bg-[#0D1B3D] text-white font-semibold'
                : darkMode
                  ? 'text-slate-200 hover:bg-slate-800'
                  : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>Home / New Invoice</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigate('history');
              onClose();
            }}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              activeView === 'history'
                ? 'bg-[#0D1B3D] text-white font-semibold'
                : darkMode
                  ? 'text-slate-200 hover:bg-slate-800'
                  : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            <span>Saved Invoices</span>
          </button>
        </div>

        {/* Recent Invoices (Contact Name + Date only; Right-Click for Info / Delete) */}
        <div className="flex-1 overflow-y-auto px-3 py-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-2 mb-2 flex items-center justify-between">
            <span>{searchQuery.trim() ? 'Matching Invoices' : 'Recent Invoices'}</span>
            <span className="hidden sm:inline text-[10px] font-normal normal-case opacity-75">Right-click for options</span>
          </div>
          {filteredRecent.length === 0 ? (
            <div className="text-xs text-slate-400 px-2 py-3">No matching invoices found.</div>
          ) : (
            <div className="space-y-1">
              {filteredRecent.map((inv) => {
                const isActive = inv.id === activeInvoiceId && activeView === 'create';
                const contactName = inv.customer.name.trim() || 'Unnamed Client';
                const displayDate = formatSidebarDate(inv.meta.invoiceDate || inv.createdAt);

                return (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => {
                      onSelectInvoice(inv);
                      onClose();
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setConfirmDeleteId(null);
                      setContextMenu({
                        x: Math.min(e.clientX, window.innerWidth - 190),
                        y: Math.min(e.clientY, window.innerHeight - 120),
                        invoice: inv,
                      });
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg transition-colors cursor-pointer ${
                      isActive
                        ? darkMode
                          ? 'bg-slate-800 border border-[#D4AF5A]/50'
                          : 'bg-[#0D1B3D]/5 border border-[#0D1B3D]/25'
                        : darkMode
                          ? 'hover:bg-slate-800/80 border border-transparent'
                          : 'hover:bg-slate-100/80 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-semibold truncate ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>
                        {contactName}
                      </span>
                      {inv.isLocked && <Lock className="w-3 h-3 text-[#D4AF5A] shrink-0" />}
                    </div>
                    <div className={`text-[11px] mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                      {displayDate}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Settings at Bottom */}
        <div className={`p-3 border-t ${darkMode ? 'border-slate-700' : 'border-slate-200'}`}>
          <button
            type="button"
            onClick={() => {
              onNavigate('settings');
              onClose();
            }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              activeView === 'settings'
                ? 'bg-[#0D1B3D] text-white font-semibold'
                : darkMode
                  ? 'text-slate-200 hover:bg-slate-800'
                  : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Template &amp; Settings</span>
          </button>
        </div>
      </aside>

      {/* Right-Click Context Menu (Only Info & Delete) */}
      {contextMenu && (
        <div
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onClick={(e) => e.stopPropagation()}
          className={`fixed z-[60] w-44 rounded-xl border shadow-xl py-1.5 text-xs no-print ${
            darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800'
          }`}
          role="menu"
        >
          <button
            type="button"
            onClick={() => {
              setInfoInvoice(contextMenu.invoice);
              setContextMenu(null);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-left cursor-pointer ${
              darkMode ? 'hover:bg-slate-700' : 'hover:bg-slate-100'
            }`}
            role="menuitem"
          >
            <Info className="w-3.5 h-3.5 text-[#0D1B3D] dark:text-[#D4AF5A]" />
            <span>Invoice Info</span>
          </button>

          {onDeleteInvoice && (
            confirmDeleteId === contextMenu.invoice.id ? (
              <div className="px-2.5 py-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    const target = contextMenu.invoice;
                    setContextMenu(null);
                    setConfirmDeleteId(null);
                    await onDeleteInvoice(target);
                  }}
                  className="flex-1 px-2 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-2 py-1 rounded-md text-[11px] text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(contextMenu.invoice.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-red-600 cursor-pointer ${
                  darkMode ? 'hover:bg-red-950/50 text-red-400' : 'hover:bg-red-50'
                }`}
                role="menuitem"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Invoice</span>
              </button>
            )
          )}
        </div>
      )}

      {/* Invoice Info Modal (opened from Right-Click -> Invoice Info) */}
      {infoInvoice && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4 no-print"
          onClick={() => setInfoInvoice(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-xl border shadow-2xl overflow-hidden ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Info className="w-4 h-4 text-[#D4AF5A]" />
                <span>Invoice Details</span>
              </div>
              <button
                type="button"
                onClick={() => setInfoInvoice(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Billed To</span>
                <span className="font-semibold text-right">{infoInvoice.customer.name || 'Unnamed Client'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Invoice No.</span>
                <span className="font-semibold">{infoInvoice.invoiceNumber}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Total Due</span>
                <span className="font-bold">₹{formatINR(infoInvoice.totals.totalDue, 2)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Invoice Date</span>
                <span>{formatSidebarDate(infoInvoice.meta.invoiceDate)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Created On</span>
                <span>{new Date(infoInvoice.createdAt).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Last Updated</span>
                <span>{new Date(infoInvoice.updatedAt).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Status</span>
                <span className="uppercase font-semibold">
                  {infoInvoice.isLocked ? 'Locked' : infoInvoice.status}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Template Version</span>
                <span>v{infoInvoice.templateSnapshot.versionNumber}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
