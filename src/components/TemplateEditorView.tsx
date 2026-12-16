import { useEffect, useState, type ChangeEvent } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Moon,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Smartphone,
  Sun,
  Upload,
} from 'lucide-react';
import type {
  ConflictRecord,
  ConnectionState,
  InvoiceRecord,
  InvoiceTemplateConfig,
  TemplateSectionConfig,
} from '../../shared/types';
import { DEFAULT_TEMPLATE_CONFIG } from '../../shared/defaultTemplate';
import { computeInvoiceTotals } from '../../shared/calculations';
import { api, isPrimaryPcHost } from '../lib/api';
import { exportTemplateToSpreadsheet, parseSpreadsheetToTemplate } from '../lib/spreadsheetTemplate';
import { InvoiceDocument } from './InvoiceDocument';
import { SyncDevicesPanel } from './SyncDevicesPanel';

interface TemplateEditorViewProps {
  activeTemplate: InvoiceTemplateConfig;
  versions: Array<InvoiceTemplateConfig & { isActive: boolean }>;
  invoices?: InvoiceRecord[];
  darkMode?: boolean;
  connectionState?: ConnectionState;
  pendingSyncCount?: number;
  lastSyncAt?: string | null;
  syncError?: string;
  conflicts?: ConflictRecord[];
  onSyncNow?: () => Promise<void>;
  onDataChanged?: () => Promise<void>;
  onToggleDarkMode?: () => void;
  onSaveNewVersion: (template: InvoiceTemplateConfig, versionNote: string) => Promise<void>;
  onActivateVersion: (versionId: string) => Promise<void>;
}

type SettingsTab = 'template' | 'app' | 'devices';

function buildPreviewInvoice(tpl: InvoiceTemplateConfig): InvoiceRecord {
  const lineItems = [
    { id: 'p1', description: 'Customer name - Sample Buyer', detailsRate: '', amount: null },
    { id: 'p2', description: 'Project Name - Sample Residency', detailsRate: '', amount: null },
    { id: 'p3', description: 'Wing - A', detailsRate: '', amount: null },
    { id: 'p4', description: 'Unit No - 2110', detailsRate: '', amount: null },
    { id: 'p5', description: 'Consideration value', detailsRate: '2,873,077', amount: null },
    { id: 'p6', description: 'Brokerage value', detailsRate: '2%', amount: 57462 },
  ];
  const paymentDetails: Record<string, string> = {};
  for (const pf of tpl.paymentFields) {
    paymentDetails[pf.key] = pf.defaultValue;
  }
  return {
    id: 'preview',
    invoiceNumber: `${tpl.invoiceNumberPrefix.endsWith('-') ? tpl.invoiceNumberPrefix : `${tpl.invoiceNumberPrefix}-`}2026-215`,
    status: 'draft',
    isLocked: false,
    templateVersionId: tpl.versionId,
    templateSnapshot: tpl,
    customer: {
      name: 'Sample Client Pvt. Ltd., Sample City',
      address: '456 Client Plaza, Sample City - 000000',
      gstin: '27AAAAA0000A1Z5',
    },
    meta: {
      invoiceDate: '2026-11-07',
      dueDate: '2026-11-14',
      paymentTerms: tpl.defaultPaymentTerms,
    },
    propertyDetails: {
      propertyAddress: 'Sample Tower, Sample City',
      propertyValue: '3361347',
      referenceNo: '[Agreement/sale deed ref.]',
      dealType: 'Sale',
      transactionDate: '2026-10-28',
      salesExecutive: 'Sales Executive',
    },
    lineItems,
    discount: 0,
    otherCharges: 0,
    paymentDetails,
    notes: '',
    totals: computeInvoiceTotals(lineItems, 0, 0),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function TemplateEditorView({
  activeTemplate,
  versions,
  invoices = [],
  darkMode = false,
  connectionState = 'offline',
  pendingSyncCount = 0,
  lastSyncAt = null,
  syncError,
  conflicts = [],
  onSyncNow = async () => {},
  onDataChanged = async () => {},
  onToggleDarkMode,
  onSaveNewVersion,
  onActivateVersion,
}: TemplateEditorViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    localStorage.getItem('tr_pending_pair') ? 'devices' : 'template',
  );
  const [draft, setDraft] = useState<InvoiceTemplateConfig>(() => structuredClone(activeTemplate));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [networkInfo, setNetworkInfo] = useState<{ localhostUrl: string; lanUrl: string | null } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [phoneBgEnabled, setPhoneBgEnabled] = useState(false);
  const [desktopPlatform, setDesktopPlatform] = useState<'windows' | 'mac' | 'linux' | undefined>(undefined);
  const [phoneBgBusy, setPhoneBgBusy] = useState(false);
  const [phoneQrUrl, setPhoneQrUrl] = useState('');
  const [phonePairInfo, setPhonePairInfo] = useState<{
    pairingToken: string;
    httpsUrl: string;
    httpUrl: string;
    caFingerprint?: string;
  } | null>(null);

  const generatePhoneQr = async () => {
    try {
      const info = await api.createPairingToken();
      setPhonePairInfo(info);
      const payloadObj = {
        pcUrl: info.httpsUrl,
        httpsUrl: info.httpsUrl,
        httpUrl: info.httpUrl,
        pcHostname: info.hostnameUrl,
        caCertUrl: info.caCertUrl,
        pairingToken: info.pairingToken,
      };
      const encodedPair = encodeURIComponent(btoa(JSON.stringify(payloadObj)));
      const onboardTarget = `${info.httpUrl.replace(/\/+$/, '')}/onboard?pair=${encodedPair}`;
      const qr = await QRCode.toDataURL(onboardTarget, { width: 200, margin: 1 });
      setPhoneQrUrl(qr);
    } catch {
      // ignore if offline
    }
  };

  useEffect(() => {
    api
      .getNetworkInfo()
      .then((info) => setNetworkInfo(info))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (activeTab === 'app' && isPrimaryPcHost()) {
      api
        .getDesktopStatus()
        .then((st) => {
          setDesktopPlatform(st.platform);
          const enabled = Boolean(st.autoStart && (st.traySupported ? st.minimizeToTray : true));
          setPhoneBgEnabled(enabled);
          if (enabled && !phoneQrUrl) void generatePhoneQr();
        })
        .catch(() => {});
    }
  }, [activeTab]);

  const handleTogglePhoneBackground = async () => {
    const next = !phoneBgEnabled;
    setPhoneBgBusy(true);
    try {
      await api.updateDesktopSettings({
        minimizeToTray: next,
        autoStart: next,
      });
      setPhoneBgEnabled(next);
      if (next) {
        await generatePhoneQr();
        setMessage('Phone access enabled: scan the QR code below to set up your phone.');
      } else {
        setPhoneQrUrl('');
        setPhonePairInfo(null);
        setMessage('Phone background auto-start disabled.');
      }
    } catch (err) {
      setMessage((err as Error).message || 'Failed to update phone background setting.');
    } finally {
      setPhoneBgBusy(false);
    }
  };

  const handleImageUpload = (
    e: ChangeEvent<HTMLInputElement>,
    target: 'logoUrl' | 'signatureImageUrl',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({
          ...prev,
          business: { ...prev.business, [target]: reader.result as string },
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSpreadsheetUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const { template, matchedCount } = parseSpreadsheetToTemplate(buffer, draft);
      if (matchedCount === 0) {
        setMessage('No matching template fields found in that spreadsheet. Try exporting the sample Excel first.');
        return;
      }
      setDraft(template);
      setMessage(`Imported ${matchedCount} fields from "${file.name}". Review the preview and click Save Changes.`);
    } catch {
      setMessage('Could not read that spreadsheet. Please upload a valid .xlsx, .xls, or .csv file.');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage('');
    try {
      await onSaveNewVersion(draft, `Template v${activeTemplate.versionNumber + 1}`);
      setMessage('Saved. Existing invoices keep their original design.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      activeTemplate,
      invoices,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RealAsset_RealAsset_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const previewInvoice = buildPreviewInvoice(draft);

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 space-y-4 overflow-x-hidden">
      {/* Top-Level Settings Navigation Tabs */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div
          className={`inline-flex p-1 rounded-xl border ${
            darkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('template')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'template'
                ? 'bg-[#0D1B3D] text-white'
                : darkMode
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Template Editor</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('app')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'app'
                ? 'bg-[#0D1B3D] text-white'
                : darkMode
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>App Settings</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'devices'
                ? 'bg-[#0D1B3D] text-white'
                : darkMode
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Devices &amp; Sync</span>
          </button>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D1B3D] hover:bg-[#152857] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>

      {message && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {activeTab === 'template' ? (
        <>
          {/* Compact Template Toolbar */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">Click any text on the invoice below to edit directly</span>
              <span className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                (v{activeTemplate.versionNumber})
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <span>Primary</span>
                <input
                  type="color"
                  value={draft.styles.primaryColor}
                  onChange={(e) => setDraft({ ...draft, styles: { ...draft.styles, primaryColor: e.target.value } })}
                  className="w-6 h-6 rounded border-0 cursor-pointer"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <span>Accent</span>
                <input
                  type="color"
                  value={draft.styles.accentColor}
                  onChange={(e) => setDraft({ ...draft, styles: { ...draft.styles, accentColor: e.target.value } })}
                  className="w-6 h-6 rounded border-0 cursor-pointer"
                />
              </label>

              <select
                value={draft.styles.fontFamily}
                onChange={(e) => setDraft({ ...draft, styles: { ...draft.styles, fontFamily: e.target.value } })}
                aria-label="Font Family"
                className={`px-2 py-1.5 text-xs rounded-lg border ${
                  darkMode ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-slate-300 text-slate-800'
                }`}
              >
                <option value="'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif">Modern Sans</option>
                <option value="'Calibri', 'Carlito', 'Segoe UI', sans-serif">Calibri</option>
                <option value="'Georgia', 'Times New Roman', serif">Georgia Serif</option>
              </select>

              <label
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  darkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Upload className="w-3.5 h-3.5" /> Logo
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'logoUrl')} />
              </label>

              <label
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  darkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Upload className="w-3.5 h-3.5" /> Signature
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleImageUpload(e, 'signatureImageUrl')}
                />
              </label>

              <label
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  darkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
                }`}
                title="Upload an .xlsx, .xls, or .csv file to populate the editable invoice template"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Import Excel/CSV
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleSpreadsheetUpload}
                />
              </label>

              <button
                type="button"
                onClick={() => exportTemplateToSpreadsheet(draft)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  darkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
                }`}
                title="Download current template as an editable Excel (.xlsx) sheet"
              >
                <Download className="w-3.5 h-3.5" /> Sample Excel
              </button>

              <button
                type="button"
                onClick={() => {
                  const customSec: TemplateSectionConfig = {
                    id: `sec-custom-${Date.now()}`,
                    type: 'custom_text',
                    title: 'Custom Section',
                    visible: true,
                    customText: 'Enter custom terms, notes, or additional details here.',
                  };
                  setDraft({ ...draft, sections: [...draft.sections, customSec] });
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  darkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Plus className="w-3.5 h-3.5" /> Add Anything
              </button>

              {versions.length > 1 && (
                <select
                  value={activeTemplate.versionId}
                  onChange={async (e) => {
                    const vid = e.target.value;
                    await onActivateVersion(vid);
                    const found = versions.find((v) => v.versionId === vid);
                    if (found) setDraft(structuredClone(found));
                  }}
                  aria-label="Template Version"
                  className={`px-2 py-1.5 text-xs rounded-lg border ${
                    darkMode ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-slate-300 text-slate-800'
                  }`}
                >
                  {versions.map((v) => (
                    <option key={v.versionId} value={v.versionId}>
                      v{v.versionNumber} {v.isActive ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setDraft(structuredClone(DEFAULT_TEMPLATE_CONFIG))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  darkMode ? 'border-slate-600 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            </div>
          </div>

          {/* Centered Direct Click-to-Edit A4 Template */}
          <div className="invoice-paper-wrapper">
            <InvoiceDocument invoice={previewInvoice} editable={false} onTemplateChange={setDraft} />
          </div>
        </>
      ) : activeTab === 'devices' ? (
        <SyncDevicesPanel
          darkMode={darkMode}
          connectionState={connectionState}
          pendingSyncCount={pendingSyncCount}
          lastSyncAt={lastSyncAt}
          syncError={syncError}
          conflicts={conflicts}
          onSyncNow={onSyncNow}
          onDataChanged={onDataChanged}
        />
      ) : (
        /* Dedicated App Settings Tab */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Appearance */}
          <div
            className={`rounded-xl border p-5 space-y-3 ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div>
              <h2 className="text-sm font-bold">Appearance</h2>
              <p className={`text-xs mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Choose the interface theme (invoice PDFs always remain crisp white A4).
              </p>
            </div>
            {onToggleDarkMode && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => darkMode && onToggleDarkMode()}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    !darkMode
                      ? 'bg-[#0D1B3D] text-white border-[#0D1B3D]'
                      : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span>Light Theme</span>
                </button>
                <button
                  type="button"
                  onClick={() => !darkMode && onToggleDarkMode()}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    darkMode
                      ? 'bg-[#0D1B3D] text-white border-[#D4AF5A]'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  <span>Dark Theme</span>
                </button>
              </div>
            )}
          </div>

          {/* Numbering & Billing Defaults */}
          <div
            className={`rounded-xl border p-5 space-y-3 ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div>
              <h2 className="text-sm font-bold">Invoice Numbering &amp; Defaults</h2>
              <p className={`text-xs mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Configure default prefix and payment terms for new invoices.
              </p>
            </div>
            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium mb-1">Invoice Number Prefix</label>
                <input
                  type="text"
                  value={draft.invoiceNumberPrefix}
                  onChange={(e) => setDraft({ ...draft, invoiceNumberPrefix: e.target.value })}
                  className={`w-full px-3 py-2 text-xs rounded-lg border ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Default Payment Terms</label>
                <input
                  type="text"
                  value={draft.defaultPaymentTerms}
                  onChange={(e) => setDraft({ ...draft, defaultPaymentTerms: e.target.value })}
                  className={`w-full px-3 py-2 text-xs rounded-lg border ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>
            </div>

            {isPrimaryPcHost() && phoneBgEnabled && phoneQrUrl && phonePairInfo && (
              <div
                className={`mt-3 pt-4 border-t grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-4 items-center ${
                  darkMode ? 'border-slate-800' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col items-center justify-center bg-white p-2.5 rounded-xl border border-slate-200">
                  <img src={phoneQrUrl} alt="Phone Setup QR Code" className="w-40 h-40" />
                  <button
                    type="button"
                    onClick={() => void generatePhoneQr()}
                    className="mt-1.5 text-[11px] font-semibold text-[#0D1B3D] underline cursor-pointer"
                  >
                    Refresh QR (10 min expiry)
                  </button>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="font-bold text-sm">Scan with Your Phone Camera to Connect</div>
                  <ol className={`list-decimal ml-4 space-y-1 ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                    <li>Open your iPhone or Android Camera (on the same Wi-Fi) and scan this QR code.</li>
                    <li>
                      On the setup page, tap <strong>Download Trust Certificate</strong> and enable full trust in{' '}
                      <strong>Settings &rarr; General &rarr; About &rarr; Certificate Trust Settings</strong> (one-time).
                    </li>
                    <li>
                      Tap <strong>Done &mdash; Open App &amp; Pair &rarr;</strong>, then tap{' '}
                      <strong>Share &rarr; Add to Home Screen</strong>.
                    </li>
                    <li>Open the <strong>app</strong> from your Home Screen and tap <strong>Connect to Primary PC</strong>.</li>
                  </ol>
                  <div className="text-[11px] text-slate-400">
                    Pairing Token: <span className="font-mono font-bold select-all">{phonePairInfo.pairingToken}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Remote Phone / Localhost Access */}
          <div
            className={`md:col-span-2 rounded-xl border p-5 space-y-3 ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#D4AF5A]" />
                <h2 className="text-sm font-bold">Remote Access (Phone &amp; Localhost)</h2>
              </div>
              {isPrimaryPcHost() && (
                <button
                  type="button"
                  disabled={phoneBgBusy}
                  onClick={handleTogglePhoneBackground}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                    phoneBgEnabled
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-[#0D1B3D] hover:bg-[#152857] text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>
                    {phoneBgBusy
                      ? 'Updating...'
                      : phoneBgEnabled
                        ? 'Enabled on Phone (Auto-Start ON)'
                        : 'Enable on Phone (Background & Auto-Start)'}
                  </span>
                </button>
              )}
            </div>
            <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              {phoneBgEnabled
                ? desktopPlatform === 'mac'
                  ? 'Background sync server is active and starts automatically whenever your Mac boots, until you turn it off.'
                  : 'Background sync server is active in the Windows System Tray and starts automatically whenever your PC boots, until you turn it off.'
                : desktopPlatform === 'mac'
                  ? 'Turn on "Enable on Phone" to keep the sync server running and start automatically whenever your Mac boots.'
                  : 'Turn on "Enable on Phone" to keep the sync server running in the System Tray and start automatically whenever your laptop boots.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className={`rounded-lg border p-3 ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[11px] text-slate-400 mb-1">This PC (Localhost)</div>
                <div className="font-mono font-semibold break-all">
                  {networkInfo?.localhostUrl || window.location.origin}
                </div>
              </div>
              <div className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 mb-1">Phone / Tablet (Same Wi-Fi)</div>
                  <div className="font-mono font-semibold break-all">
                    {networkInfo?.lanUrl || 'Connect PC to Wi-Fi to see LAN URL'}
                  </div>
                </div>
                {networkInfo?.lanUrl && (
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(networkInfo.lanUrl!);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 2000);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer shrink-0 ${
                      darkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-300 bg-white hover:bg-slate-100'
                    }`}
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
            </div>

            {isPrimaryPcHost() && phoneBgEnabled && phoneQrUrl && phonePairInfo && (
              <div
                className={`mt-3 pt-4 border-t grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-4 items-center ${
                  darkMode ? 'border-slate-800' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col items-center justify-center bg-white p-2.5 rounded-xl border border-slate-200">
                  <img src={phoneQrUrl} alt="Phone Setup QR Code" className="w-40 h-40" />
                  <button
                    type="button"
                    onClick={() => void generatePhoneQr()}
                    className="mt-1.5 text-[11px] font-semibold text-[#0D1B3D] underline cursor-pointer"
                  >
                    Refresh QR (10 min expiry)
                  </button>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="font-bold text-sm">Scan with Your Phone Camera to Connect</div>
                  <ol className={`list-decimal ml-4 space-y-1 ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                    <li>Open your iPhone or Android Camera (on the same Wi-Fi) and scan this QR code.</li>
                    <li>
                      On the setup page, tap <strong>Download Trust Certificate</strong> and enable full trust in{' '}
                      <strong>Settings &rarr; General &rarr; About &rarr; Certificate Trust Settings</strong> (one-time).
                    </li>
                    <li>
                      Tap <strong>Done &mdash; Open App &amp; Pair &rarr;</strong>, then tap{' '}
                      <strong>Share &rarr; Add to Home Screen</strong>.
                    </li>
                    <li>Open the <strong>app</strong> from your Home Screen and tap <strong>Connect to Primary PC</strong>.</li>
                  </ol>
                  <div className="text-[11px] text-slate-400">
                    Pairing Token: <span className="font-mono font-bold select-all">{phonePairInfo.pairingToken}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Data & Backup */}
          <div
            className={`md:col-span-2 rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div>
              <h2 className="text-sm font-bold">Local Data &amp; Backup</h2>
              <p className={`text-xs mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {invoices.length} saved invoice(s) • Auto-save is always enabled • Stored persistently on your PC.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportBackup}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer shrink-0 ${
                darkMode
                  ? 'border-slate-600 hover:bg-slate-800 text-slate-100'
                  : 'border-slate-300 hover:bg-slate-50 text-slate-800'
              }`}
            >
              <Download className="w-4 h-4" />
              <span>Export JSON Backup</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
