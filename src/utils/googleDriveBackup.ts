import { getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;
const BACKUP_FOLDER_NAME = 'LedgerVoice Khata Backups';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory token cache (never stored in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface DriveBackupSummary {
  parties: number;
  bills: number;
  stock_items: number;
  steel_mills: number;
  transactions: number;
}

export interface KhataBackupEnvelope {
  app: 'LedgerVoice Khata';
  formatVersion: 1;
  createdAt: string;
  revision: number;
  last_modified_at: number;
  business_name: string;
  summary: DriveBackupSummary;
  db_base64: string;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  sizeBytes: number;
  createdTime: string;
  modifiedTime: string;
  description: string;
  revision: number | null;
  businessName: string;
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthNeedToken?: (user: User | null) => void,
): Unsubscribe {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthNeedToken?.(user);
      }
    } else {
      cachedAccessToken = null;
      onAuthNeedToken?.(null);
    }
  });
}

export async function signInToGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive access token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function getCachedDriveToken(): string | null {
  return cachedAccessToken;
}

export function getCurrentDriveUser(): User | null {
  return auth.currentUser;
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthError('Your Google Drive session expired. Please sign in with Google again.');
  }
  return res;
}

async function parseDriveError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    if (data?.error?.message) return data.error.message;
  } catch {
    // ignore JSON parse failure
  }
  return fallback;
}

async function findOrCreateBackupFolder(accessToken: string): Promise<string> {
  const query = `name = '${BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('spaces', 'drive');
  searchUrl.searchParams.set('fields', 'files(id, name)');
  searchUrl.searchParams.set('pageSize', '5');

  const searchRes = await driveFetch(searchUrl.toString(), accessToken);
  if (!searchRes.ok) {
    throw new Error(await parseDriveError(searchRes, 'Failed to check Google Drive backup folder.'));
  }
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0 && searchData.files[0].id) {
    return searchData.files[0].id;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: {
        khataApp: 'ledgervoice-khata',
        kind: 'backup-folder',
      },
    }),
  });
  if (!createRes.ok) {
    throw new Error(await parseDriveError(createRes, 'Failed to create Google Drive backup folder.'));
  }
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Google Drive did not return a folder ID.');
  }
  return created.id;
}

function mapDriveFile(raw: {
  id: string;
  name: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  description?: string;
  appProperties?: Record<string, string>;
}): DriveBackupFile {
  const revRaw = raw.appProperties?.revision;
  const revNum = revRaw !== undefined && revRaw !== '' ? Number(revRaw) : null;
  return {
    id: raw.id,
    name: raw.name,
    sizeBytes: Number(raw.size ?? 0) || 0,
    createdTime: raw.createdTime || raw.modifiedTime || '',
    modifiedTime: raw.modifiedTime || raw.createdTime || '',
    description: raw.description || '',
    revision: revNum !== null && Number.isFinite(revNum) ? revNum : null,
    businessName: raw.appProperties?.businessName || '',
  };
}

export async function listDriveBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const query =
    "trashed = false and mimeType != 'application/vnd.google-apps.folder' and (appProperties has { key='khataBackup' and value='true' } or name contains 'khata-backup-')";
  const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
  listUrl.searchParams.set('q', query);
  listUrl.searchParams.set('spaces', 'drive');
  listUrl.searchParams.set('orderBy', 'modifiedTime desc');
  listUrl.searchParams.set('pageSize', '50');
  listUrl.searchParams.set(
    'fields',
    'files(id, name, size, createdTime, modifiedTime, description, appProperties)',
  );

  const res = await driveFetch(listUrl.toString(), accessToken);
  if (!res.ok) {
    throw new Error(await parseDriveError(res, 'Failed to list backups from Google Drive.'));
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      size?: string;
      createdTime?: string;
      modifiedTime?: string;
      description?: string;
      appProperties?: Record<string, string>;
    }>;
  };
  return (data.files ?? []).map(mapDriveFile);
}

export async function buildCurrentBackupEnvelope(
  businessName: string,
  summary: DriveBackupSummary,
): Promise<KhataBackupEnvelope> {
  const exportRes = await fetch('/api/state/export');
  const exportData = (await exportRes.json()) as {
    ok?: boolean;
    error?: string;
    revision?: number;
    last_modified_at?: number;
    db_base64?: string;
  };
  if (!exportRes.ok || !exportData.ok || !exportData.db_base64) {
    throw new Error(exportData.error || 'Failed to export local accounting database.');
  }

  return {
    app: 'LedgerVoice Khata',
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    revision: Number(exportData.revision ?? 0),
    last_modified_at: Number(exportData.last_modified_at ?? Date.now()),
    business_name: businessName,
    summary,
    db_base64: exportData.db_base64,
  };
}

function makeBackupFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `khata-backup-${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}.json`;
}

export async function uploadBackupToDrive(
  accessToken: string,
  businessName: string,
  summary: DriveBackupSummary,
): Promise<DriveBackupFile> {
  const envelope = await buildCurrentBackupEnvelope(businessName, summary);
  const folderId = await findOrCreateBackupFolder(accessToken);
  const fileName = makeBackupFilename();
  const description = `${summary.parties} parties · ${summary.bills} bills · ${summary.stock_items} stock items · Rev ${envelope.revision}`;

  const metadata = {
    name: fileName,
    parents: [folderId],
    mimeType: 'application/json',
    description,
    appProperties: {
      khataBackup: 'true',
      revision: String(envelope.revision),
      businessName: businessName.slice(0, 60),
    },
  };

  const boundary = `khata_backup_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(envelope)}\r\n` +
    `--${boundary}--`;

  const uploadRes = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,modifiedTime,description,appProperties',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );

  if (!uploadRes.ok) {
    throw new Error(await parseDriveError(uploadRes, 'Failed to upload backup to Google Drive.'));
  }
  const uploaded = (await uploadRes.json()) as {
    id: string;
    name: string;
    size?: string;
    createdTime?: string;
    modifiedTime?: string;
    description?: string;
    appProperties?: Record<string, string>;
  };
  return mapDriveFile(uploaded);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x4000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function extractDbBase64FromBuffer(buffer: ArrayBuffer): {
  dbBase64: string;
  envelope: Partial<KhataBackupEnvelope> | null;
} {
  const bytes = new Uint8Array(buffer);
  // Check raw SQLite header: "SQLite format 3\0"
  if (bytes.length >= 16) {
    const header = new TextDecoder('utf-8').decode(bytes.subarray(0, 16));
    if (header === 'SQLite format 3\0') {
      return {
        dbBase64: arrayBufferToBase64(buffer),
        envelope: null,
      };
    }
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Selected backup file is neither a valid Khata JSON backup nor a SQLite .db file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup file format.');
  }
  const obj = parsed as Partial<KhataBackupEnvelope>;
  if (typeof obj.db_base64 !== 'string' || obj.db_base64.trim().length < 24) {
    throw new Error('Backup file does not contain valid accounting database data.');
  }
  return {
    dbBase64: obj.db_base64,
    envelope: obj,
  };
}

export async function downloadDriveBackupBuffer(
  accessToken: string,
  fileId: string,
): Promise<ArrayBuffer> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url, accessToken);
  if (!res.ok) {
    throw new Error(await parseDriveError(res, 'Failed to download backup file from Google Drive.'));
  }
  return res.arrayBuffer();
}

export async function restoreDriveBackupToLocalServer(
  accessToken: string,
  fileId: string,
): Promise<void> {
  const buffer = await downloadDriveBackupBuffer(accessToken, fileId);
  const { dbBase64 } = extractDbBase64FromBuffer(buffer);
  await restoreBase64OnLocalServer(dbBase64);
}

export async function restoreBase64OnLocalServer(dbBase64: string): Promise<void> {
  const res = await fetch('/api/state/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ db_base64: dbBase64 }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to restore database snapshot.');
  }
}

export async function deleteDriveBackup(accessToken: string, fileId: string): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const res = await driveFetch(url, accessToken, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    throw new Error(await parseDriveError(res, 'Failed to delete backup from Google Drive.'));
  }
}

export function triggerBrowserJsonDownload(envelope: KhataBackupEnvelope): string {
  const filename = makeBackupFilename();
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}

export function triggerBrowserRawDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
