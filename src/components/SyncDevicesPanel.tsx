import { useEffect, useState, type ChangeEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Laptop,
  Link2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
  Wifi,
} from 'lucide-react';
import type {
  ConflictRecord,
  ConnectionState,
  DevicePairingConfig,
  PairedDeviceInfo,
} from '../../shared/types';
import { api, isPrimaryPcHost } from '../lib/api';
import {
  exportLocalFullBackup,
  restoreLocalBackupMerge,
} from '../db/localStore';
import {
  ensurePersistentStorage,
  getPairingConfig,
  savePairingConfig,
} from '../db/offlineDb';
import { pairWithPrimaryPc, resolveConflictOnDevice } from '../sync/syncEngine';

interface SyncDevicesPanelProps {
  darkMode?: boolean;
  connectionState: ConnectionState;
  pendingSyncCount: number;
  lastSyncAt: string | null;
  syncError?: string;
  conflicts: ConflictRecord[];
  onSyncNow: () => Promise<void>;
  onDataChanged: () => Promise<void>;
}

export function SyncDevicesPanel({
  darkMode = false,
  connectionState,
  pendingSyncCount,
  lastSyncAt,
  syncError,
  conflicts,
  onSyncNow,
  onDataChanged,
}: SyncDevicesPanelProps) {
  const isPc = isPrimaryPcHost();

  // PC State
  const [devices, setDevices] = useState<PairedDeviceInfo[]>([]);
  const [pairingQrDataUrl, setPairingQrDataUrl] = useState('');
  const [pairingInfo, setPairingInfo] = useState<{
    pairingToken: string;
    httpsUrl: string;
    httpUrl: string;
    hostnameUrl: string;
    caCertUrl: string;
    caFingerprint?: string;
    expiresAt: string;
  } | null>(null);
  const [desktopStatus, setDesktopStatus] = useState<Awaited<ReturnType<typeof api.getDesktopStatus>> | null>(null);
  const [minimizeToTray, setMinimizeToTray] = useState(false);
  const [autoStart, setAutoStart] = useState(false);
  const [backups, setBackups] = useState<Array<{ name: string; size: number; modifiedAt: string }>>([]);
  const [backupDir, setBackupDir] = useState('');

  // Mobile Pairing State
  const [mobilePairing, setMobilePairing] = useState<DevicePairingConfig | null>(null);
  const [pcUrlInput, setPcUrlInput] = useState('');
  const [pcHostnameInput, setPcHostnameInput] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [deviceNameInput, setDeviceNameInput] = useState('');
  const [qrPasteInput, setQrPasteInput] = useState('');
  const [persistedStorage, setPersistedStorage] = useState<boolean | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const loadPanelData = async () => {
    if (isPc) {
      const [devRes, bkpRes, deskRes] = await Promise.all([
        api.listDevices().catch(() => ({ devices: [] })),
        api.listDbBackups().catch(() => ({ backupDir: '', backups: [] })),
        api.getDesktopStatus().catch(() => null),
      ]);
      setDevices(devRes.devices);
      setBackups(bkpRes.backups);
      setBackupDir(bkpRes.backupDir);
      if (deskRes) {
        setDesktopStatus(deskRes);
        setMinimizeToTray(deskRes.minimizeToTray);
        setAutoStart(deskRes.autoStart);
      }
    } else {
      const [cfg, stor] = await Promise.all([getPairingConfig(), ensurePersistentStorage()]);
      setMobilePairing(cfg);
      setPersistedStorage(stor.persisted);
      const params = new URLSearchParams(window.location.search);
      const pairParam = params.get('pair') || localStorage.getItem('tr_pending_pair');
      if (pairParam && !cfg) {
        try {
          const decoded = JSON.parse(atob(decodeURIComponent(pairParam))) as {
            pcUrl?: string;
            httpsUrl?: string;
            pcHostname?: string;
            hostnameUrl?: string;
            pairingToken?: string;
          };
          if (decoded.pcUrl || decoded.httpsUrl) setPcUrlInput(decoded.pcUrl || decoded.httpsUrl || '');
          if (decoded.pcHostname || decoded.hostnameUrl) setPcHostnameInput(decoded.pcHostname || decoded.hostnameUrl || '');
          if (decoded.pairingToken) setTokenInput(decoded.pairingToken);
        } catch {
          // ignore malformed pair query
        }
      } else if (!cfg && window.location.origin.startsWith('https://')) {
        setPcUrlInput(window.location.origin);
      }
    }
  };

  useEffect(() => {
    void loadPanelData();
  }, [isPc]);

  const handleSaveDesktopSettings = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      await api.updateDesktopSettings({
        minimizeToTray,
        autoStart,
      });
      await loadPanelData();
      setStatusMsg('Local server & background settings saved.');
    } catch (err) {
      setStatusMsg((err as Error).message || 'Failed to save desktop settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateQr = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      const info = await api.createPairingToken();
      setPairingInfo(info);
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
      const onboardUrl = await QRCode.toDataURL(onboardTarget, { width: 220, margin: 1 });
      setPairingQrDataUrl(onboardUrl);
    } catch (err) {
      setStatusMsg((err as Error).message || 'Failed to generate pairing QR.');
    } finally {
      setBusy(false);
    }
  };

  const handlePairMobile = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      let targetUrl = pcUrlInput.trim();
      let hostUrl = pcHostnameInput.trim();
      let token = tokenInput.trim();
      const rawPaste = qrPasteInput.trim();
      if (rawPaste.startsWith('{')) {
        const parsed = JSON.parse(rawPaste) as {
          pcUrl?: string;
          httpsUrl?: string;
          httpUrl?: string;
          pcHostname?: string;
          hostnameUrl?: string;
          pairingToken?: string;
        };
        targetUrl = parsed.pcUrl || parsed.httpsUrl || parsed.httpUrl || targetUrl;
        hostUrl = parsed.pcHostname || parsed.hostnameUrl || hostUrl;
        token = parsed.pairingToken || token;
      } else if (rawPaste.includes('pair=')) {
        const u = new URL(rawPaste);
        const p = u.searchParams.get('pair');
        if (p) {
          const parsed = JSON.parse(atob(decodeURIComponent(p))) as {
            pcUrl?: string;
            httpsUrl?: string;
            pcHostname?: string;
            hostnameUrl?: string;
            pairingToken?: string;
          };
          targetUrl = parsed.pcUrl || parsed.httpsUrl || targetUrl;
          hostUrl = parsed.pcHostname || parsed.hostnameUrl || hostUrl;
          token = parsed.pairingToken || token;
        }
      }
      if ((!targetUrl && !hostUrl) || !token) {
        throw new Error('Enter Primary PC URL and Pairing Token (or paste scanned QR text).');
      }
      const cfg = await pairWithPrimaryPc({
        pcUrl: targetUrl,
        pcHostname: hostUrl,
        pairingToken: token,
        deviceName: deviceNameInput,
      });
      setMobilePairing(cfg);
      localStorage.removeItem('tr_pending_pair');
      setQrPasteInput('');
      setTokenInput('');
      await onSyncNow();
      await onDataChanged();
      setStatusMsg('Device paired and synced successfully.');
    } catch (err) {
      setStatusMsg((err as Error).message || 'Pairing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const text = await file.text();
      if (isPc) {
        const res = await api.restoreFullBackup(JSON.parse(text));
        setStatusMsg(
          `Restored: ${res.invoicesAdded} invoice(s), ${res.customersAdded} customer(s), ${res.paymentsAdded} payment(s).`,
        );
      } else {
        const res = await restoreLocalBackupMerge(text);
        setStatusMsg(
          `Restored locally: ${res.invoicesAdded} invoice(s), ${res.customersAdded} customer(s), ${res.paymentsAdded} payment(s).`,
        );
      }
      await onDataChanged();
    } catch (err) {
      setStatusMsg((err as Error).message || 'Invalid backup file.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const cardCls = `rounded-xl border p-4 space-y-3 ${
    darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
  }`;

  const inputCls = `w-full px-3 py-2 text-xs rounded-lg border ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  return (
    <div className="space-y-4">
      {statusMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
          {statusMsg}
        </div>
      )}

      {/* Sync & Conflicts Section (Both PC and Mobile) */}
      {conflicts.filter((c) => !c.resolvedAt).length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-slate-900">
          <div className="flex items-center gap-2 font-bold text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4" />
            <span>Financial Sync Conflicts Requiring Review</span>
          </div>
          {conflicts
            .filter((c) => !c.resolvedAt)
            .map((c) => (
              <div key={c.id} className="bg-white rounded-lg border border-amber-200 p-3 space-y-2 text-xs">
                <div className="font-bold">
                  {c.entityType.toUpperCase()}: {c.recordLabel}
                </div>
                <div className="text-slate-500">
                  Mobile v{c.localVersion} vs PC v{c.serverVersion} • Detected {new Date(c.detectedAt).toLocaleString('en-IN')}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      if (isPc) await api.resolveConflict(c.id, 'keep_server');
                      else await resolveConflictOnDevice(c.id, 'keep_server');
                      await onDataChanged();
                    }}
                    className="px-2.5 py-1.5 rounded bg-[#0D1B3D] text-white font-semibold cursor-pointer"
                  >
                    Keep PC Version
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (isPc) await api.resolveConflict(c.id, 'keep_local');
                      else await resolveConflictOnDevice(c.id, 'keep_local');
                      await onDataChanged();
                    }}
                    className="px-2.5 py-1.5 rounded border border-slate-300 font-semibold cursor-pointer"
                  >
                    Keep Mobile Version
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (isPc) await api.resolveConflict(c.id, 'create_copy');
                      else await resolveConflictOnDevice(c.id, 'create_copy');
                      await onDataChanged();
                    }}
                    className="px-2.5 py-1.5 rounded border border-amber-400 bg-amber-50 font-semibold cursor-pointer"
                  >
                    Save Both (Create Copy)
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {isPc ? (
        /* ================= PRIMARY PC: LOCAL HTTPS SERVER, QR PAIRING & BACKUPS ================= */
        <>
          <div className={cardCls}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Wifi className="w-4 h-4 text-[#D4AF5A]" />
                <h2 className="text-sm font-bold">Local HTTPS Server &amp; Background Service</h2>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                Self-Hosted LAN Active
              </span>
            </div>

            {desktopStatus && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {desktopStatus.deviceName && (
                  <div className="sm:col-span-2">
                    <div className="text-[11px] text-slate-400">Host Computer</div>
                    <div className="font-semibold">{desktopStatus.deviceName}</div>
                  </div>
                )}
                <div>
                  <div className="text-[11px] text-slate-400">Local HTTPS PWA URL</div>
                  <div className="font-mono font-semibold break-all">{desktopStatus.httpsUrl}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">mDNS Hostname Fallback</div>
                  <div className="font-mono break-all">{desktopStatus.hostnameUrl}</div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-400">Root CA SHA-256 Fingerprint (verify on iPhone)</div>
                  <div className="font-mono text-[11px] break-all select-all">
                    {desktopStatus.caFingerprint || 'Generating...'}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-4 text-xs pt-1">
              {desktopStatus?.traySupported !== false && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={minimizeToTray}
                    onChange={(e) => setMinimizeToTray(e.target.checked)}
                  />
                  <span>
                    Keep server running in {desktopStatus?.platform === 'mac' ? 'Menu Bar' : 'System Tray'} when closed
                  </span>
                </label>
              )}
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoStart}
                  onChange={(e) => setAutoStart(e.target.checked)}
                />
                <span>
                  {desktopStatus?.platform === 'mac'
                    ? 'Start automatically with macOS'
                    : desktopStatus?.platform === 'linux'
                      ? 'Start automatically at login'
                      : 'Start automatically with Windows'}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveDesktopSettings}
                className="px-3 py-1.5 rounded-lg bg-[#0D1B3D] text-white text-xs font-semibold cursor-pointer"
              >
                Save Server Settings
              </button>
              {desktopStatus && (
                <span className="text-[11px] text-slate-400 ml-auto">
                  DB Integrity: <strong className="text-emerald-600">{desktopStatus.integrityStatus}</strong>
                </span>
              )}
            </div>
          </div>

          <div className={cardCls}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#D4AF5A]" />
                <h2 className="text-sm font-bold">Connected Devices &amp; Mobile Pairing</h2>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleGenerateQr}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1B3D] text-white text-xs font-semibold cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Add Device (QR Code)</span>
              </button>
            </div>

            {pairingInfo && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                <div className="flex flex-col items-center justify-center bg-white p-3 rounded-lg border border-slate-200 gap-2">
                  {pairingQrDataUrl && (
                    <img src={pairingQrDataUrl} alt="Pairing QR Code" className="w-44 h-44" />
                  )}
                  <span className="text-[11px] text-slate-500 text-center">
                    Scan with iPhone/Android Camera • Auto-checks trust &amp; opens app • Expires in 10 min
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-400">Mobile HTTPS URL (PWA)</div>
                    <div className="font-mono font-semibold break-all">{pairingInfo.httpsUrl}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Hostname URL</div>
                    <div className="font-mono break-all">{pairingInfo.hostnameUrl}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">One-Time Pairing Token</div>
                    <div className="font-mono font-bold select-all">{pairingInfo.pairingToken}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Local HTTPS Root CA Certificate</div>
                    <a
                      href={pairingInfo.caCertUrl}
                      className="text-[#0D1B3D] dark:text-[#D4AF5A] underline font-semibold break-all"
                    >
                      {pairingInfo.caCertUrl}
                    </a>
                  </div>
                </div>
              </div>
            )}

            {/* Paired Devices List */}
            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold">Registered Devices ({devices.length})</div>
              {devices.length === 0 ? (
                <p className="text-xs text-slate-400">No mobile devices paired yet. Click Add Device to pair a phone.</p>
              ) : (
                devices.map((d) => (
                  <div
                    key={d.deviceId}
                    className={`rounded-lg border p-3 text-xs flex items-center justify-between gap-2 ${
                      darkMode ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="font-bold flex items-center gap-2">
                        <Smartphone className="w-3.5 h-3.5 text-[#D4AF5A]" />
                        <span>{d.deviceName}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-semibold ${
                            d.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {d.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Reserved Invoices: #{d.reservedRangeStart}–#{d.reservedRangeEnd} • Last Sync:{' '}
                        {d.lastSyncAt ? new Date(d.lastSyncAt).toLocaleString('en-IN') : 'Never'}
                      </div>
                    </div>
                    {d.status === 'active' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.revokeDevice(d.deviceId);
                          await loadPanelData();
                        }}
                        className="px-2.5 py-1 rounded border border-red-300 text-red-600 text-[11px] font-semibold cursor-pointer"
                      >
                        Revoke
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.activateDevice(d.deviceId);
                          await loadPanelData();
                        }}
                        className="px-2.5 py-1 rounded border border-emerald-300 text-emerald-600 text-[11px] font-semibold cursor-pointer"
                      >
                        Re-authorize
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* PC Database Backup & Recovery */}
          <div className={cardCls}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <DatabaseBackup className="w-4 h-4 text-[#D4AF5A]" />
                <h2 className="text-sm font-bold">PC Database Backup &amp; Recovery</h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.createDbBackupFile();
                    await loadPanelData();
                    setStatusMsg(`SQLite backup created: ${res.fileName}`);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#0D1B3D] text-white text-xs font-semibold cursor-pointer"
                >
                  Create DB Backup
                </button>
                <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Restore JSON
                  <input type="file" accept=".json" className="hidden" onChange={handleRestoreFile} />
                </label>
              </div>
            </div>
            {backupDir && (
              <div className="text-[11px] text-slate-400 break-all">Backup folder: {backupDir}</div>
            )}
            {backups.length > 0 && (
              <div className="space-y-1 max-h-36 overflow-y-auto text-xs">
                {backups.slice(0, 6).map((b) => (
                  <div key={b.name} className="flex justify-between py-1 border-b border-slate-200/50 dark:border-slate-800">
                    <span className="font-mono">{b.name}</span>
                    <span className="text-slate-400">{Math.round(b.size / 1024)} KB</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        /* ================= MOBILE PWA: SYNC STATUS, PAIRING & INSTALL GUIDE ================= */
        <>
          <div className={cardCls}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Laptop className="w-4 h-4 text-[#D4AF5A]" />
                <h2 className="text-sm font-bold">Primary PC Connection &amp; Sync</h2>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  connectionState === 'online'
                    ? 'bg-emerald-100 text-emerald-800'
                    : connectionState === 'error'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-amber-100 text-amber-800'
                }`}
              >
                {connectionState.toUpperCase()}
              </span>
            </div>

            {mobilePairing ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Paired PC</span>
                  <span className="font-mono font-semibold">{mobilePairing.pcUrl}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Pending Uploads</span>
                  <span className="font-bold">{pendingSyncCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Last Synced</span>
                  <span>{lastSyncAt ? new Date(lastSyncAt).toLocaleString('en-IN') : 'Not yet synced'}</span>
                </div>
                {syncError && <div className="text-red-600 font-medium">{syncError}</div>}
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void onSyncNow()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D1B3D] text-white font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Sync Now
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await savePairingConfig(null);
                      setMobilePairing(null);
                    }}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs cursor-pointer"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <p className="text-slate-400">
                  Connect this phone to your PC on the same Wi-Fi to sync invoices, customers, and payments.
                </p>
                <input
                  type="text"
                  value={qrPasteInput}
                  onChange={(e) => setQrPasteInput(e.target.value)}
                  placeholder="Paste scanned QR JSON here (optional)"
                  className={inputCls}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="url"
                    value={pcUrlInput}
                    onChange={(e) => setPcUrlInput(e.target.value)}
                    placeholder="Local PC URL (https://192.168.x.x:48443)"
                    className={inputCls}
                  />
                  <input
                    type="url"
                    value={pcHostnameInput}
                    onChange={(e) => setPcHostnameInput(e.target.value)}
                    placeholder="mDNS Hostname (https://pc.local:48443)"
                    className={inputCls}
                  />
                </div>
                <input
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Pairing Token"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={deviceNameInput}
                  onChange={(e) => setDeviceNameInput(e.target.value)}
                  placeholder="Device Name (e.g. Office iPhone)"
                  className={inputCls}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePairMobile}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D1B3D] text-white font-semibold cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{busy ? 'Pairing...' : 'Connect to Primary PC'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Mobile Storage & Backup */}
          <div className={cardCls}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                {persistedStorage ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                )}
                <h2 className="text-sm font-bold">Offline Device Storage &amp; Backup</h2>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const json = await exportLocalFullBackup();
                    const blob = new Blob([json], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `NovaBilling_Mobile_Backup_${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export Backup
                </button>
                <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Restore
                  <input type="file" accept=".json" className="hidden" onChange={handleRestoreFile} />
                </label>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              Persistent Storage: {persistedStorage ? 'Granted (Protected)' : 'Standard'} • Note: Unsynchronised records exist only on this phone until synced to the PC.
            </p>
          </div>
        </>
      )}

      {/* PWA Installation & Local HTTPS Trust Guide */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#D4AF5A]" />
          <h2 className="text-sm font-bold">Install on iPhone &amp; Android (Offline PWA Guide)</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className={`rounded-lg border p-3 space-y-1 ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="font-bold">iPhone / iPad (iOS Safari)</div>
            <ol className="list-decimal list-inside space-y-1 text-slate-500">
              <li>Download &amp; install the Local CA certificate (<code className="font-mono">/ca.crt</code>) in Settings → Profile Downloaded.</li>
              <li>Enable full trust in Settings → General → About → Certificate Trust Settings.</li>
              <li>Open the PC&apos;s <code className="font-mono">https://</code> link in Safari → tap Share → <strong>Add to Home Screen</strong>.</li>
            </ol>
          </div>
          <div className={`rounded-lg border p-3 space-y-1 ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="font-bold">Android (Chrome)</div>
            <ol className="list-decimal list-inside space-y-1 text-slate-500">
              <li>Download <code className="font-mono">/ca.crt</code> and install via Settings → Security → Encryption &amp; credentials → Install CA certificate.</li>
              <li>Open the PC&apos;s <code className="font-mono">https://</code> link in Chrome.</li>
              <li>Tap the browser menu (⋮) → <strong>Install app / Add to Home screen</strong>.</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
