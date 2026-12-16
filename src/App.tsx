import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FilePlus2,
  History,
  Home,
  Loader2,
  Lock,
  Menu,
  Minimize2,
  Minus,
  Printer,
  Settings,
  Share2,
  Square,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ConflictRecord,
  ConnectionState,
  InvoiceRecord,
  InvoiceTemplateConfig,
} from '../shared/types';
import { createBlankInvoice, DEFAULT_TEMPLATE_CONFIG } from '../shared/defaultTemplate';
import { api, ApiError, isPrimaryPcHost } from './lib/api';
import { downloadInvoicePdf, printInvoice, shareInvoicePdf, sharePreparedPdfFile } from './lib/pdf';
import { Sidebar, type AppView } from './components/Sidebar';
import { InvoiceDocument } from './components/InvoiceDocument';
import { HistoryView } from './components/HistoryView';
import { TemplateEditorView } from './components/TemplateEditorView';
import { Tooltip } from './components/Tooltip';
import { ensurePersistentStorage, getPairingConfig, getPendingSyncCount, getUnresolvedConflicts } from './db/offlineDb';
import { runTwoWaySync } from './sync/syncEngine';

interface PyWebViewApi {
  minimize?: () => Promise<void> | void;
  toggle_maximize?: () => Promise<boolean> | boolean;
  close?: () => Promise<void> | void;
}

declare global {
  interface Window {
    pywebview?: {
      api?: PyWebViewApi;
    };
  }
}

export function App() {
  const [loadingInitial, setLoadingInitial] = useState(true);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<AppView>(() => {
    const params = new URLSearchParams(window.location.search);
    const pairParam = params.get('pair');
    if (pairParam) {
      localStorage.setItem('tr_pending_pair', pairParam);
      window.history.replaceState({}, '', window.location.pathname || '/');
      return 'settings';
    }
    return 'create';
  });
  const [searchQuery, setSearchQuery] = useState('');

  const [activeTemplate, setActiveTemplate] = useState<InvoiceTemplateConfig>(DEFAULT_TEMPLATE_CONFIG);
  const [templateVersions, setTemplateVersions] = useState<Array<InvoiceTemplateConfig & { isActive: boolean }>>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);

  const [connectionState, setConnectionState] = useState<ConnectionState>('offline');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | undefined>(undefined);

  const [currentInvoice, setCurrentInvoice] = useState<InvoiceRecord>(() =>
    createBlankInvoice('INV-2026-215', DEFAULT_TEMPLATE_CONFIG),
  );
  const [isSavedInDb, setIsSavedInDb] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [readyShareFile, setReadyShareFile] = useState<File | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isDesktopWindow, setIsDesktopWindow] = useState<boolean>(() => Boolean(window.pywebview));
  const [isMaximized, setIsMaximized] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem('tr_dark_mode') === '1');

  const cleanDocRef = useRef<HTMLDivElement | null>(null);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      localStorage.setItem('tr_dark_mode', next ? '1' : '0');
      return next;
    });
  }, []);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onPyWebViewReady = () => setIsDesktopWindow(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pywebviewready', onPyWebViewReady);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pywebviewready', onPyWebViewReady);
    };
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!isPrimaryPcHost()) {
      await ensurePersistentStorage().catch(() => {});
    }
    const [tplRes, verRes, invRes, nextNumRes] = await Promise.all([
      api.getActiveTemplate(),
      api.getTemplateVersions(),
      api.listInvoices('', 'all'),
      api.getNextInvoiceNumber(),
    ]);
    setActiveTemplate(tplRes.template);
    setTemplateVersions(verRes.versions);
    setInvoices(invRes.invoices);
    setCurrentInvoice(createBlankInvoice(nextNumRes.nextNumber, tplRes.template));
    setIsSavedInDb(false);
    setDirty(false);

    if (isPrimaryPcHost()) {
      const cRes = await api.listConflicts().catch(() => ({ conflicts: [] }));
      setConflicts(cRes.conflicts);
      setConnectionState('online');
    } else {
      const [pending, unresolved, pairing] = await Promise.all([
        getPendingSyncCount(),
        getUnresolvedConflicts(),
        getPairingConfig(),
      ]);
      setPendingSyncCount(pending);
      setConflicts(unresolved);
      setLastSyncAt(pairing?.lastSyncAt ?? null);
      setConnectionState(pending > 0 ? 'pending' : navigator.onLine && pairing ? 'online' : 'offline');
    }
  }, []);

  const refreshSyncState = useCallback(async (force = false) => {
    if (isPrimaryPcHost()) {
      const confRes = await api.listConflicts().catch(() => ({ conflicts: [] }));
      setConflicts(confRes.conflicts);
      return;
    }

    setConnectionState('syncing');
    setSyncError(undefined);
    const res = await runTwoWaySync(force);
    setConnectionState(res.state);
    setSyncError(res.error);
    const [pending, unresolved, pairing, invRes, tplRes] = await Promise.all([
      getPendingSyncCount(),
      getUnresolvedConflicts(),
      getPairingConfig(),
      api.listInvoices('', 'all'),
      api.getActiveTemplate(),
    ]);
    setPendingSyncCount(pending);
    setConflicts(unresolved);
    setLastSyncAt(pairing?.lastSyncAt ?? null);
    setInvoices(invRes.invoices);
    setActiveTemplate(tplRes.template);
  }, []);

  useEffect(() => {
    loadWorkspaceData()
      .then(() => {
        if (!isPrimaryPcHost()) {
          void refreshSyncState(false);
        }
      })
      .catch(() => {
        showToast('err', 'Could not reach server; working in offline mode.');
      })
      .finally(() => setLoadingInitial(false));
  }, [loadWorkspaceData, refreshSyncState, showToast]);

  // Automatic sync triggers (foreground return, network online, periodic)
  useEffect(() => {
    if (isPrimaryPcHost()) return;
    const onOnlineSync = () => void refreshSyncState(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshSyncState(false);
      }
    };
    window.addEventListener('online', onOnlineSync);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = setInterval(() => {
      if (navigator.onLine) void refreshSyncState(false);
    }, 60_000);
    return () => {
      window.removeEventListener('online', onOnlineSync);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(interval);
    };
  }, [refreshSyncState]);

  const refreshInvoicesList = async () => {
    const [activeRes, archivedRes] = await Promise.all([
      api.listInvoices('', 'active'),
      api.listInvoices('', 'archived'),
    ]);
    const combined = [...activeRes.invoices, ...archivedRes.invoices].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    setInvoices(combined);
    if (!isPrimaryPcHost()) {
      setPendingSyncCount(await getPendingSyncCount());
    }
  };

  const resetDraftInBackground = useCallback(async () => {
    try {
      const { nextNumber } = await api.getNextInvoiceNumber();
      setCurrentInvoice(createBlankInvoice(nextNumber, activeTemplate));
    } catch {
      setCurrentInvoice(createBlankInvoice('INV-2026-NEW', activeTemplate));
    }
    setIsSavedInDb(false);
    setDirty(false);
  }, [activeTemplate]);

  const handleNewInvoice = async () => {
    await resetDraftInBackground();
    setActiveView('create');
  };

  const handleSaveInvoice = useCallback(
    async (targetStatus?: 'draft' | 'final', overrideLocked?: boolean, silent = false) => {
      setSaving(true);
      try {
        const payload: InvoiceRecord = {
          ...currentInvoice,
          status: targetStatus ?? currentInvoice.status,
          isLocked: overrideLocked !== undefined ? overrideLocked : currentInvoice.isLocked,
        };
        const res = isSavedInDb
          ? await api.updateInvoice(payload.id, payload)
          : await api.createInvoice(payload);

        setCurrentInvoice(res.invoice);
        setIsSavedInDb(true);
        setDirty(false);
        await refreshInvoicesList();
        if (!silent) {
          showToast('ok', payload.status === 'final' ? 'Invoice finalized.' : 'Saved.');
        }
      } catch (err) {
        showToast('err', err instanceof ApiError ? err.message : 'Failed to save invoice.');
      } finally {
        setSaving(false);
      }
    },
    [currentInvoice, isSavedInDb, showToast],
  );

  // Automatic background save when editing an unlocked invoice
  useEffect(() => {
    if (!dirty || currentInvoice.isLocked || loadingInitial) return;
    const timer = setTimeout(() => {
      void handleSaveInvoice(undefined, undefined, true);
    }, 650);
    return () => clearTimeout(timer);
  }, [dirty, currentInvoice, loadingInitial, handleSaveInvoice]);

  const handleInvoiceEdit = (updated: InvoiceRecord) => {
    setCurrentInvoice(updated);
    setDirty(true);
  };

  const handleToggleLock = async () => {
    if (!isSavedInDb) {
      // Save first when locking a brand-new invoice
      if (!currentInvoice.isLocked) {
        await handleSaveInvoice('final', true);
      } else {
        setCurrentInvoice((prev) => ({ ...prev, isLocked: false }));
      }
      return;
    }

    setSaving(true);
    try {
      const res = await api.lockInvoice(currentInvoice.id, !currentInvoice.isLocked);
      setCurrentInvoice(res.invoice);
      await refreshInvoicesList();
      showToast('ok', res.invoice.isLocked ? 'Invoice locked.' : 'Invoice unlocked for editing.');
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Failed to update lock.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenInvoice = (inv: InvoiceRecord) => {
    setCurrentInvoice(structuredClone(inv));
    setIsSavedInDb(true);
    setDirty(false);
    setActiveView('create');
  };

  const handleDuplicateInvoice = async (inv: InvoiceRecord) => {
    try {
      if (!isSavedInDb && inv.id === currentInvoice.id) {
        await handleSaveInvoice(undefined, undefined, true);
      }
      const res = await api.duplicateInvoice(inv.id);
      await refreshInvoicesList();
      setCurrentInvoice(res.invoice);
      setIsSavedInDb(true);
      setDirty(false);
      setActiveView('create');
      showToast('ok', `Duplicated as ${res.invoice.invoiceNumber}`);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Failed to duplicate invoice.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!cleanDocRef.current) return;
    setPdfBusy(true);
    try {
      await downloadInvoicePdf(cleanDocRef.current, currentInvoice.invoiceNumber);
      showToast('ok', 'A4 PDF downloaded.');
    } catch {
      showToast('err', 'PDF generation failed.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleSharePdf = async () => {
    if (!cleanDocRef.current) return;
    setPdfBusy(true);
    setReadyShareFile(null);
    try {
      const outcome = await shareInvoicePdf(
        cleanDocRef.current,
        currentInvoice.invoiceNumber,
        currentInvoice.customer.name,
      );
      if (outcome.status === 'needs_tap' && outcome.file) {
        setReadyShareFile(outcome.file);
        showToast('ok', 'PDF ready — tap "Open Share Sheet" below.');
      } else {
        showToast('ok', outcome.status === 'shared' ? 'Invoice shared.' : 'PDF downloaded for sharing.');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        showToast('err', 'Unable to share invoice.');
      }
    } finally {
      setPdfBusy(false);
    }
  };

  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Loading RealAsset Billing...</div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        darkMode ? 'bg-slate-950 text-slate-100 dark-scroll' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Clean Top Window & Navigation Bar */}
      <header
        className={`sticky top-0 z-40 border-b shadow-xs select-none no-print ${
          darkMode ? 'bg-slate-900 text-slate-100 border-slate-800' : 'bg-white text-slate-900 border-slate-200'
        }`}
      >
        <div className="w-full px-2 sm:px-3 h-11 flex items-center justify-between gap-2">
          {/* Left: Hamburger Menu + Context Title + Save Status */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <Tooltip label="Open Menu">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className={`p-1.5 rounded-lg cursor-pointer shrink-0 ${
                  darkMode ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-[#0D1B3D]'
                }`}
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
            </Tooltip>

            <div className="min-w-0 flex items-center gap-2">
              <span className={`text-sm font-bold tracking-wide truncate ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>
                {activeView === 'create'
                  ? currentInvoice.invoiceNumber
                  : activeView === 'history'
                    ? 'Saved Invoices'
                    : 'Template & Settings'}
              </span>
              {activeView === 'create' && (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] ${
                    darkMode ? 'text-slate-400' : 'text-slate-500'
                  }`}
                  aria-live="polite"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span className="hidden sm:inline">Saving...</span>
                    </>
                  ) : isSavedInDb && !dirty ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      <span className="hidden sm:inline">Saved</span>
                    </>
                  ) : null}
                </span>
              )}
              {isOffline && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-medium">
                  <WifiOff className="w-3 h-3" /> Offline
                </span>
              )}
            </div>
          </div>

          {/* Center: Draggable Window Region (Desktop .exe) */}
          <div
            className={`${isDesktopWindow ? 'pywebview-drag-region' : ''} flex-1 h-full flex items-center justify-center min-w-[24px] px-2 cursor-default`}
            onDoubleClick={async () => {
              if (!isDesktopWindow) return;
              const next = await window.pywebview?.api?.toggle_maximize?.();
              if (typeof next === 'boolean') setIsMaximized(next);
            }}
          >
            <span className={`hidden sm:inline text-xs font-medium truncate ${darkMode ? 'text-slate-400' : 'text-slate-400'}`}>
              Apex Realty
            </span>
          </div>

          {/* Right: Window Controls (Desktop .exe only) */}
          {isDesktopWindow && (
            <div className="flex items-center h-8 shrink-0">
              <Tooltip label="Minimize">
                <button
                  type="button"
                  onClick={() => window.pywebview?.api?.minimize?.()}
                  aria-label="Minimize window"
                  className={`h-8 w-8 rounded-md transition-colors flex items-center justify-center cursor-pointer ${
                    darkMode ? 'hover:bg-slate-800 text-slate-300 hover:text-white' : 'hover:bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label={isMaximized ? 'Restore' : 'Maximize'}>
                <button
                  type="button"
                  onClick={async () => {
                    const next = await window.pywebview?.api?.toggle_maximize?.();
                    if (typeof next === 'boolean') setIsMaximized(next);
                  }}
                  aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
                  className={`h-8 w-8 rounded-md transition-colors flex items-center justify-center cursor-pointer ${
                    darkMode ? 'hover:bg-slate-800 text-slate-300 hover:text-white' : 'hover:bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Square className="w-3 h-3" />}
                </button>
              </Tooltip>
              <Tooltip label="Close">
                <button
                  type="button"
                  onClick={() => window.pywebview?.api?.close?.()}
                  aria-label="Close window"
                  className={`h-8 w-8 rounded-md hover:bg-red-600 hover:text-white transition-colors flex items-center justify-center cursor-pointer ${
                    darkMode ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
          )}
        </div>
      </header>

      {/* HTTP -> HTTPS upgrade prompt if phone opened plain HTTP */}
      {!isPrimaryPcHost() && window.location.protocol === 'http:' && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 py-1.5 text-center text-xs text-amber-900 no-print">
          <span>You are on HTTP (Not Secure). </span>
          <a
            href={`https://${window.location.hostname}:48443/`}
            className="font-bold underline text-[#0D1B3D]"
          >
            Switch to Secure HTTPS &rarr;
          </a>
        </div>
      )}

      {/* Synchronous Share Sheet prompt when iOS gesture expired during PDF render */}
      {readyShareFile && (
        <div className="fixed bottom-16 inset-x-4 sm:inset-x-auto sm:right-6 z-50 flex items-center justify-between gap-3 rounded-xl bg-[#0D1B3D] text-white px-4 py-3 shadow-xl no-print">
          <span className="text-xs font-medium">PDF ready to share</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const f = readyShareFile;
                setReadyShareFile(null);
                if (f) {
                  void sharePreparedPdfFile(f, currentInvoice.invoiceNumber, currentInvoice.customer.name);
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-[#D4AF5A] text-[#0D1B3D] text-xs font-bold cursor-pointer"
            >
              Open Share Sheet
            </button>
            <button
              type="button"
              onClick={() => setReadyShareFile(null)}
              className="text-slate-300 text-xs px-1 cursor-pointer"
            >
              &times;
            </button>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-lg shadow-lg text-xs font-semibold flex items-center gap-2 no-print ${
            toast.type === 'ok' ? 'bg-[#0D1B3D] text-white border border-[#D4AF5A]' : 'bg-red-600 text-white'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.text}</span>
        </div>
      )}

      {/* Sidebar */}
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeView={activeView}
        onNavigate={setActiveView}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        recentInvoices={invoices.filter((i) => i.status !== 'archived')}
        activeInvoiceId={currentInvoice.id}
        darkMode={darkMode}
        onSelectInvoice={handleOpenInvoice}
        onNewInvoice={handleNewInvoice}
        onDeleteInvoice={async (inv) => {
          await api.deleteInvoice(inv.id);
          await refreshInvoicesList();
          if (currentInvoice.id === inv.id) {
            await resetDraftInBackground();
          }
          showToast('ok', 'Invoice deleted.');
        }}
      />

      {/* Main Content */}
      <main className="flex-1 pb-20 sm:pb-6">
        {activeView === 'create' && (
          <>
            {/* Uniform Centered Invoice Action Toolbar (Desktop & Tablet) */}
            <div className="hidden sm:flex justify-center pt-4 px-4 no-print">
              <div
                className={`inline-flex items-center gap-1.5 p-1.5 rounded-xl border shadow-xs ${
                  darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <Tooltip label={currentInvoice.isLocked ? 'Unlock invoice to edit' : 'Lock invoice to prevent edits'}>
                  <button
                    type="button"
                    onClick={handleToggleLock}
                    disabled={saving}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      currentInvoice.isLocked
                        ? 'bg-[#D4AF5A]/20 text-[#9e7c2b]'
                        : darkMode
                          ? 'hover:bg-slate-800 text-slate-200'
                          : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    {currentInvoice.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    <span>{currentInvoice.isLocked ? 'Unlock' : 'Lock'}</span>
                  </button>
                </Tooltip>

                <Tooltip label="Download A4 PDF">
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={handleDownloadPdf}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                      darkMode ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    {pdfBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    <span>PDF</span>
                  </button>
                </Tooltip>

                <Tooltip label="Print A4 Invoice">
                  <button
                    type="button"
                    onClick={printInvoice}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      darkMode ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </Tooltip>

                <Tooltip label="Share PDF">
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={handleSharePdf}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                      darkMode ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                </Tooltip>

                <div className={`w-px h-5 mx-0.5 ${darkMode ? 'bg-slate-700' : 'bg-slate-200'}`} />

                <Tooltip label="Create New Invoice">
                  <button
                    type="button"
                    onClick={handleNewInvoice}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1B3D] hover:bg-[#152857] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>New</span>
                  </button>
                </Tooltip>
              </div>
            </div>

            {/* Mobile Quick Invoice Actions (above paper on < sm) */}
            <div className="sm:hidden flex items-center justify-center gap-1.5 pt-3 px-2 flex-wrap no-print">
              <button
                type="button"
                onClick={handleToggleLock}
                disabled={saving}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                {currentInvoice.isLocked ? <Lock className="w-3.5 h-3.5 text-[#9e7c2b]" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{currentInvoice.isLocked ? 'Unlock' : 'Lock'}</span>
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                {pdfBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>PDF</span>
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={handleSharePdf}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            </div>

            <div className="py-4 px-2 sm:px-6 invoice-paper-wrapper no-print">
              <InvoiceDocument
                invoice={currentInvoice}
                editable={!currentInvoice.isLocked}
                onChange={handleInvoiceEdit}
              />
            </div>

            {/* Clean Read-Only Copy for Print & Off-Screen PDF Capture */}
            <div className="print-only-container fixed -left-[9999px] top-0 print:static print:block">
              <InvoiceDocument documentRef={cleanDocRef} invoice={currentInvoice} editable={false} isPrintOrPdf={true} />
            </div>
          </>
        )}

        {activeView === 'history' && (
          <HistoryView
            invoices={invoices}
            searchQuery={searchQuery}
            darkMode={darkMode}
            onSearchChange={setSearchQuery}
            onOpenInvoice={handleOpenInvoice}
            onDuplicateInvoice={handleDuplicateInvoice}
            onToggleArchive={async (inv, archived) => {
              await api.archiveInvoice(inv.id, archived);
              await refreshInvoicesList();
              showToast('ok', archived ? 'Invoice archived.' : 'Invoice restored.');
            }}
            onToggleLock={async (inv, locked) => {
              const res = await api.lockInvoice(inv.id, locked);
              if (currentInvoice.id === inv.id) {
                setCurrentInvoice(res.invoice);
              }
              await refreshInvoicesList();
              showToast('ok', locked ? 'Invoice locked.' : 'Invoice unlocked.');
            }}
            onDeleteInvoice={async (inv) => {
              await api.deleteInvoice(inv.id);
              await refreshInvoicesList();
              if (currentInvoice.id === inv.id) {
                await resetDraftInBackground();
              }
              showToast('ok', 'Invoice deleted.');
            }}
          />
        )}

        {activeView === 'settings' && (
          <TemplateEditorView
            activeTemplate={activeTemplate}
            versions={templateVersions}
            invoices={invoices}
            darkMode={darkMode}
            connectionState={connectionState}
            pendingSyncCount={pendingSyncCount}
            lastSyncAt={lastSyncAt}
            syncError={syncError}
            conflicts={conflicts}
            onSyncNow={() => refreshSyncState(true)}
            onDataChanged={loadWorkspaceData}
            onToggleDarkMode={toggleDarkMode}
            onSaveNewVersion={async (tpl, note) => {
              const res = await api.saveTemplateVersion(tpl, note);
              setActiveTemplate(res.template);
              const verRes = await api.getTemplateVersions();
              setTemplateVersions(verRes.versions);
              if (!isSavedInDb) {
                setCurrentInvoice((prev) => ({
                  ...prev,
                  templateVersionId: res.template.versionId,
                  templateSnapshot: structuredClone(res.template),
                }));
              }
              showToast('ok', `Saved template v${res.template.versionNumber}.`);
            }}
            onActivateVersion={async (versionId) => {
              const res = await api.activateTemplateVersion(versionId);
              setActiveTemplate(res.template);
              const verRes = await api.getTemplateVersions();
              setTemplateVersions(verRes.versions);
              showToast('ok', `Activated template v${res.template.versionNumber}.`);
            }}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation (Home / New Invoice, History, Settings) */}
      <nav
        aria-label="Mobile navigation"
        className={`fixed bottom-0 inset-x-0 z-30 sm:hidden border-t px-1 py-1.5 flex items-center justify-around no-print ${
          darkMode ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-white border-slate-200 text-slate-600'
        }`}
      >
        {(
          [
            { id: 'create', label: 'New Invoice', Icon: Home },
            { id: 'history', label: 'History', Icon: History },
            { id: 'settings', label: 'Settings', Icon: Settings },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'create') {
                  void handleNewInvoice();
                } else {
                  setActiveView(id);
                }
              }}
              className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                active ? (darkMode ? 'text-[#D4AF5A]' : 'text-[#0D1B3D]') : ''
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
