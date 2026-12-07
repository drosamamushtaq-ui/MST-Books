import type { BusinessProfile } from '../types/accounting.ts';

export interface PreviewBackupSnapshot {
  revision: number;
  last_modified_at: number;
  db_base64: string;
}

const LS_KEY = 'ledgervoice_khata_snapshot_v1';
const PROFILE_LS_KEY = 'ledgervoice_business_profile_v1';
const IDB_NAME = 'ledgervoice_khata_persistence';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'active_db';
const MAX_LS_CHARS = 2_000_000;

export function saveBusinessProfileBackup(profile: BusinessProfile): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      PROFILE_LS_KEY,
      JSON.stringify({
        business_name: String(profile.business_name || ''),
        owner_name: String(profile.owner_name || ''),
        phone: String(profile.phone || ''),
        currency: String(profile.currency || 'Rs'),
        address: String(profile.address || ''),
        saved_at: Date.now(),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadBusinessProfileBackup(): BusinessProfile | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PROFILE_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BusinessProfile> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.business_name && !parsed.owner_name) return null;
    return {
      business_name: String(parsed.business_name || ''),
      owner_name: String(parsed.owner_name || ''),
      phone: String(parsed.phone || ''),
      currency: String(parsed.currency || 'Rs'),
      address: String(parsed.address || ''),
    };
  } catch {
    return null;
  }
}

function isValidSnapshot(val: unknown): val is PreviewBackupSnapshot {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.revision === 'number' &&
    typeof obj.last_modified_at === 'number' &&
    typeof obj.db_base64 === 'string' &&
    obj.db_base64.length > 0
  );
}

function readFromLocalStorage(): PreviewBackupSnapshot | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isValidSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeToLocalStorage(snapshot: PreviewBackupSnapshot): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const serialized = JSON.stringify(snapshot);
    if (serialized.length <= MAX_LS_CHARS) {
      window.localStorage.setItem(LS_KEY, serialized);
    } else {
      window.localStorage.removeItem(LS_KEY);
    }
  } catch {
    // Ignore quota errors; IndexedDB remains primary
  }
}

function openSnapshotDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !('indexedDB' in window)) {
        resolve(null);
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromIndexedDb(): Promise<PreviewBackupSnapshot | null> {
  const db = await openSnapshotDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(isValidSnapshot(req.result) ? req.result : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeToIndexedDb(snapshot: PreviewBackupSnapshot): Promise<void> {
  const db = await openSnapshotDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(snapshot, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadPreviewBackup(): Promise<PreviewBackupSnapshot | null> {
  const [idbSnap, lsSnap] = await Promise.all([
    readFromIndexedDb(),
    Promise.resolve(readFromLocalStorage()),
  ]);

  if (idbSnap && lsSnap) {
    if (idbSnap.revision !== lsSnap.revision) {
      return idbSnap.revision > lsSnap.revision ? idbSnap : lsSnap;
    }
    return idbSnap.last_modified_at >= lsSnap.last_modified_at ? idbSnap : lsSnap;
  }
  return idbSnap ?? lsSnap;
}

export async function savePreviewBackup(snapshot: PreviewBackupSnapshot): Promise<void> {
  writeToLocalStorage(snapshot);
  await writeToIndexedDb(snapshot);
}

export async function syncPreviewBackupFromServer(): Promise<void> {
  try {
    const res = await fetch('/api/state/export');
    if (!res.ok) return;
    const data = (await res.json()) as {
      ok?: boolean;
      revision?: number;
      last_modified_at?: number;
      db_base64?: string;
    };
    if (
      data.ok &&
      typeof data.revision === 'number' &&
      typeof data.last_modified_at === 'number' &&
      typeof data.db_base64 === 'string' &&
      data.db_base64.length > 0
    ) {
      await savePreviewBackup({
        revision: data.revision,
        last_modified_at: data.last_modified_at,
        db_base64: data.db_base64,
      });
    }
  } catch {
    // Best-effort backup; ignore transient network failures
  }
}
