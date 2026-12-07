import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Download,
  FileArchive,
  FolderSync,
  HardDriveDownload,
  Laptop,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BusinessProfile } from '../types/accounting.ts';
import {
  buildCurrentBackupEnvelope,
  deleteDriveBackup,
  downloadDriveBackupBuffer,
  DriveAuthError,
  extractDbBase64FromBuffer,
  getCachedDriveToken,
  getCurrentDriveUser,
  initDriveAuth,
  listDriveBackups,
  restoreBase64OnLocalServer,
  restoreDriveBackupToLocalServer,
  signInToGoogleDrive,
  signOutGoogleDrive,
  triggerBrowserJsonDownload,
  triggerBrowserRawDownload,
  uploadBackupToDrive,
  type DriveBackupFile,
  type DriveBackupSummary,
} from '../utils/googleDriveBackup.ts';

interface DriveBackupViewProps {
  profile: BusinessProfile;
  summary: DriveBackupSummary;
  onBackHome: () => void;
  onRestored: () => Promise<void>;
}

type ConfirmAction =
  | { type: 'restore-drive'; file: DriveBackupFile }
  | { type: 'delete-drive'; file: DriveBackupFile }
  | { type: 'restore-local'; fileName: string; dbBase64: string; metaText: string };

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBackupTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export const DriveBackupView: React.FC<DriveBackupViewProps> = ({
  profile,
  summary,
  onBackHome,
  onRestored,
}) => {
  const [user, setUser] = useState<User | null>(() => getCurrentDriveUser());
  const [token, setToken] = useState<string | null>(() => getCachedDriveToken());
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getCachedDriveToken());
  const [signingIn, setSigningIn] = useState(false);

  const [backups, setBackups] = useState<DriveBackupFile[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [processingConfirm, setProcessingConfirm] = useState(false);

  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBackups = useCallback(async (activeToken: string) => {
    setLoadingList(true);
    try {
      const files = await listDriveBackups(activeToken);
      setBackups(files);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setToken(null);
        setNeedsAuth(true);
      }
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not load Google Drive backups.',
      });
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initDriveAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
      },
      (knownUser) => {
        setUser(knownUser);
        setToken(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (token) {
      void loadBackups(token);
    } else {
      setBackups([]);
    }
  }, [token, loadBackups]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setNotice(null);
    try {
      const res = await signInToGoogleDrive();
      setUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
      setNotice({
        kind: 'success',
        text: `Connected to Google Drive as ${res.user.email || res.user.displayName || 'your Google account'}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.',
      });
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setNotice(null);
    await signOutGoogleDrive();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setBackups([]);
  };

  const handleBackupNow = async () => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBackingUp(true);
    setNotice(null);
    try {
      const uploaded = await uploadBackupToDrive(token, profile.business_name, summary);
      setNotice({
        kind: 'success',
        text: `Backup saved to Google Drive (${uploaded.name}).`,
      });
      await loadBackups(token);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setToken(null);
        setNeedsAuth(true);
      }
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to back up data to Google Drive.',
      });
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownloadDriveCopy = async (file: DriveBackupFile) => {
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setDownloadingId(file.id);
    setNotice(null);
    try {
      const buf = await downloadDriveBackupBuffer(token, file.id);
      triggerBrowserRawDownload(buf, file.name);
      setNotice({ kind: 'success', text: `Downloaded ${file.name}.` });
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setToken(null);
        setNeedsAuth(true);
      }
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to download backup file.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction) return;
    setProcessingConfirm(true);
    setNotice(null);
    try {
      if (confirmAction.type === 'restore-drive') {
        if (!token) {
          setNeedsAuth(true);
          throw new Error('Please sign in with Google first.');
        }
        await restoreDriveBackupToLocalServer(token, confirmAction.file.id);
        await onRestored();
        setNotice({
          kind: 'success',
          text: `Restored backup "${confirmAction.file.name}" into your local database.`,
        });
      } else if (confirmAction.type === 'delete-drive') {
        if (!token) {
          setNeedsAuth(true);
          throw new Error('Please sign in with Google first.');
        }
        await deleteDriveBackup(token, confirmAction.file.id);
        setNotice({
          kind: 'success',
          text: `Deleted "${confirmAction.file.name}" from Google Drive.`,
        });
        await loadBackups(token);
      } else if (confirmAction.type === 'restore-local') {
        await restoreBase64OnLocalServer(confirmAction.dbBase64);
        await onRestored();
        setNotice({
          kind: 'success',
          text: `Restored "${confirmAction.fileName}" into your local database.`,
        });
      }
      setConfirmAction(null);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setToken(null);
        setNeedsAuth(true);
      }
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Operation failed.',
      });
    } finally {
      setProcessingConfirm(false);
    }
  };

  const handleLocalDownload = async () => {
    setNotice(null);
    try {
      const envelope = await buildCurrentBackupEnvelope(profile.business_name, summary);
      const fileName = triggerBrowserJsonDownload(envelope);
      setNotice({ kind: 'success', text: `Saved local backup file: ${fileName}` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not export local backup file.',
      });
    }
  };

  const handleLocalFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);

    if (file.size > MAX_IMPORT_BYTES) {
      setNotice({ kind: 'error', text: 'Backup file exceeds the 25 MB limit.' });
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const { dbBase64, envelope } = extractDbBase64FromBuffer(buffer);
      const created = envelope?.createdAt ? formatBackupTimestamp(envelope.createdAt) : 'Unknown date';
      const rev = envelope?.revision !== undefined ? ` · Rev ${envelope.revision}` : '';
      setConfirmAction({
        type: 'restore-local',
        fileName: file.name,
        dbBase64,
        metaText: `${formatBytes(file.size)} · Created: ${created}${rev}`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not read selected backup file.',
      });
    }
  };

  return (
    <div className="space-y-5 pb-24 lg:pb-8">
      {/* Header */}
      <div className="khata-gradient text-white rounded-3xl p-4 sm:p-5 shadow-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to Home"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold font-display truncate">
              Google Drive Backup &amp; Restore
            </h1>
            <p className="text-xs text-white/85 truncate">
              Save your locally hosted Khata to Google Drive or restore onto any PC
            </p>
          </div>
        </div>

        {token && (
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadBackups(token)}
            className="h-9 px-3.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        )}
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs sm:text-sm font-medium flex items-start gap-2.5 ${
            notice.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {notice.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#0E8A3E] shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#C62828] shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{notice.text}</span>
        </div>
      )}

      {/* Current Local Database Summary */}
      <section className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Current Local Data Ready to Back Up</h2>
            <p className="text-xs text-slate-500">
              Includes all parties, vouchers, bills, steel mills, stock items, and double-entry ledger
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { label: 'Parties', value: summary.parties },
            { label: 'Bills', value: summary.bills },
            { label: 'Stock Items', value: summary.stock_items },
            { label: 'Steel Mills', value: summary.steel_mills },
            { label: 'Transactions', value: summary.transactions },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-[#FFF6F2] border border-[#FCE6DC] px-3 py-2.5 text-center"
            >
              <p className="text-[11px] font-medium text-slate-600">{stat.label}</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#D9381E] mt-0.5">
                {stat.value.toLocaleString('en-IN')}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Google Drive Connection & Backup Trigger */}
      <section className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#FFF6F2] border border-[#FCE6DC] flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5 text-[#EE5A24]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Google Drive Connection
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {token && user
                  ? `Connected as ${user.email || user.displayName}`
                  : user
                    ? `Session needs Google Drive sign-in (${user.email || 're-authenticate'})`
                    : 'Sign in with Google to save or restore backups in your Drive'}
              </p>
            </div>
          </div>

          {token && (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="h-9 px-3.5 rounded-full border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          )}
        </div>

        {needsAuth || !token ? (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {user ? 'Reconnect Google Drive for this tab' : 'Connect your Google Account'}
              </p>
              <p className="text-xs text-slate-600">
                Backups are saved in a private <span className="font-semibold">LedgerVoice Khata Backups</span> folder inside your Google Drive so you can restore them on this PC or any new PC.
              </p>
            </div>

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn()}
              className="gsi-material-button shrink-0 inline-flex items-center justify-center gap-3 h-11 px-5 rounded-full bg-white border border-[#747775] text-[#1F1F1F] text-sm font-medium shadow-2xs hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
            >
              <div className="gsi-material-button-state hidden" />
              <div className="gsi-material-button-content-wrapper flex items-center gap-3">
                <div className="gsi-material-button-icon w-5 h-5 shrink-0">
                  {signingIn ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#4285F4]" />
                  ) : (
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-5 h-5 block"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  )}
                </div>
                <span className="gsi-material-button-contents font-semibold">
                  {signingIn ? 'Signing in...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#FFF6F2] border border-[#FCE6DC] p-4">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-slate-900">
                Create a Cloud Snapshot in Google Drive
              </p>
              <p className="text-xs text-slate-600">
                Folder: <span className="font-mono font-semibold">LedgerVoice Khata Backups</span>
              </p>
            </div>

            <button
              type="button"
              disabled={backingUp}
              onClick={() => void handleBackupNow()}
              className="h-11 px-5 rounded-full khata-gradient text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm hover:brightness-95 cursor-pointer disabled:opacity-60"
            >
              {backingUp ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CloudUpload className="w-4 h-4" />
              )}
              {backingUp ? 'Uploading Backup...' : 'Back Up to Google Drive Now'}
            </button>
          </div>
        )}
      </section>

      {/* Google Drive Backups List */}
      {token && (
        <section className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <FolderSync className="w-4 h-4 text-[#D9381E]" />
              <h2 className="text-sm font-bold text-slate-900">
                Saved Backups on Google Drive ({backups.length})
              </h2>
            </div>
            <span className="text-[11px] text-slate-500">Newest first</span>
          </div>

          {loadingList ? (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#EE5A24]" />
              Loading backups from Google Drive...
            </div>
          ) : backups.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <FileArchive className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No backups found in Google Drive yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Click &ldquo;Back Up to Google Drive Now&rdquo; above to save your first backup snapshot.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {backups.map((file) => (
                <div
                  key={file.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/60 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 font-mono truncate">
                        {file.name}
                      </p>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-mono font-semibold">
                        {formatBytes(file.sizeBytes)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Saved: <span className="font-medium text-slate-700">{formatBackupTimestamp(file.modifiedTime)}</span>
                      {file.businessName ? ` · ${file.businessName}` : ''}
                    </p>
                    {file.description && (
                      <p className="text-[11px] text-[#D9381E] font-medium">{file.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'restore-drive', file })}
                      className="h-9 px-3.5 rounded-full bg-[#FFF6F2] border border-[#FCD6C6] hover:bg-[#FFEEE6] text-[#D9381E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore
                    </button>
                    <button
                      type="button"
                      disabled={downloadingId === file.id}
                      onClick={() => void handleDownloadDriveCopy(file)}
                      aria-label={`Download ${file.name}`}
                      className="h-9 px-3 rounded-full border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {downloadingId === file.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'delete-drive', file })}
                      aria-label={`Delete ${file.name}`}
                      className="h-9 w-9 rounded-full border border-red-200 hover:bg-red-50 text-[#C62828] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Offline File Export / Import + New PC Setup Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <HardDriveDownload className="w-5 h-5 text-[#EE5A24]" />
            <h2 className="text-sm font-bold text-slate-900">Offline File Backup &amp; Restore</h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Save a backup file directly to your computer/USB drive or restore from an exported{' '}
            <span className="font-mono font-semibold">.json</span> backup or{' '}
            <span className="font-mono font-semibold">accounting.db</span> file.
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleLocalDownload()}
              className="h-10 px-4 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Backup File
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 px-4 rounded-full bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Restore from File
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.db,.sqlite,.sqlite3"
              onChange={(e) => void handleLocalFilePicked(e)}
              className="hidden"
            />
          </div>
        </section>

        <section className="bg-white rounded-3xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <Laptop className="w-5 h-5 text-[#EE5A24]" />
            <h2 className="text-sm font-bold text-slate-900">Starting on Another PC</h2>
          </div>
          <ol className="text-xs text-slate-600 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              On your current PC, click <span className="font-semibold text-slate-900">Back Up to Google Drive Now</span>.
            </li>
            <li>
              On your new PC, start the locally hosted app and open <span className="font-semibold text-slate-900">Drive Backup</span>.
            </li>
            <li>
              Click <span className="font-semibold text-slate-900">Sign in with Google</span> using the same Google account and click <span className="font-semibold text-slate-900">Restore</span> on your latest backup.
            </li>
          </ol>
        </section>
      </div>

      {/* Explicit Confirmation Modal (MANDATORY before Restore or Delete) */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (!processingConfirm) setConfirmAction(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div
              className={`px-5 py-4 text-white flex items-center gap-2.5 ${
                confirmAction.type === 'delete-drive' ? 'bg-[#C62828]' : 'khata-gradient'
              }`}
            >
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold font-display">
                {confirmAction.type === 'delete-drive'
                  ? 'Delete Backup from Google Drive?'
                  : 'Restore Accounting Database?'}
              </h3>
            </div>

            <div className="p-5 space-y-3">
              {confirmAction.type === 'delete-drive' ? (
                <p className="text-sm text-slate-700 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {confirmAction.file.name}
                  </span>{' '}
                  from your Google Drive? This action cannot be undone.
                </p>
              ) : confirmAction.type === 'restore-drive' ? (
                <div className="space-y-2">
                  <p className="text-sm text-slate-700 leading-relaxed">
                    Restoring{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {confirmAction.file.name}
                    </span>{' '}
                    will replace all current local accounting data with the snapshot saved on{' '}
                    <span className="font-semibold text-slate-900">
                      {formatBackupTimestamp(confirmAction.file.modifiedTime)}
                    </span>
                    .
                  </p>
                  {confirmAction.file.description && (
                    <p className="text-xs font-medium text-[#D9381E] bg-[#FFF6F2] border border-[#FCE6DC] rounded-xl px-3 py-2">
                      {confirmAction.file.description}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-slate-700 leading-relaxed">
                    Restoring{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {confirmAction.fileName}
                    </span>{' '}
                    will replace all current local accounting data with this backup file.
                  </p>
                  <p className="text-xs font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                    {confirmAction.metaText}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={processingConfirm}
                  onClick={() => setConfirmAction(null)}
                  className="h-10 px-4 rounded-full border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={processingConfirm}
                  onClick={() => void handleConfirmExecute()}
                  className={`h-10 px-5 rounded-full text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    confirmAction.type === 'delete-drive'
                      ? 'bg-[#C62828] hover:bg-red-800'
                      : 'khata-gradient hover:brightness-95'
                  }`}
                >
                  {processingConfirm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {confirmAction.type === 'delete-drive'
                    ? processingConfirm
                      ? 'Deleting...'
                      : 'Confirm Delete'
                    : processingConfirm
                      ? 'Restoring...'
                      : 'Confirm Restore'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
