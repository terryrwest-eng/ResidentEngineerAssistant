/**
 * Daily Reporter V3 — Per-Workspace Local Export Folder Store
 *
 * Persists a browser FileSystemDirectoryHandle in IndexedDB per workspace so
 * completed Word (.docx) exports write straight into the inspector's chosen
 * local project folder on Desktop Chrome/Edge without asking for a directory
 * every time.
 *
 * Falls back cleanly when running in Firefox, Safari, or mobile WebViews.
 */

const DB_NAME = 'dr_v3_export_dir_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace_folders';

interface DirectoryHandleWithPermissions {
  name: string;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

interface StoredFolderRecord {
  workspaceId: string;
  folderName: string;
  handle: DirectoryHandleWithPermissions;
  updatedAt: string;
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

function openExportDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable in this environment'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'workspaceId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open export folder IndexedDB'));
  });
}

export async function pickWorkspaceExportFolder(
  workspaceId: string,
): Promise<{ folderName: string } | null> {
  if (!workspaceId) {
    console.warn('[exportFolderStore] Cannot pick export folder without a workspaceId');
    return null;
  }
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleWithPermissions>;
    }
  ).showDirectoryPicker;

  if (typeof picker !== 'function') {
    console.warn('[exportFolderStore] showDirectoryPicker is not supported in this browser');
    return null;
  }

  try {
    const handle = await picker({ mode: 'readwrite' });
    const db = await openExportDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredFolderRecord = {
        workspaceId,
        folderName: handle.name,
        handle,
        updatedAt: new Date().toISOString(),
      };
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to store folder handle'));
      };
    });
    console.debug('[exportFolderStore] Saved export directory handle for workspace', workspaceId, handle.name);
    return { folderName: handle.name };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      console.debug('[exportFolderStore] Directory picker cancelled');
      return null;
    }
    console.error('[exportFolderStore] Failed to pick export folder:', err);
    throw err;
  }
}

export async function getWorkspaceExportFolder(
  workspaceId: string,
): Promise<StoredFolderRecord | null> {
  if (!workspaceId) return null;
  try {
    const db = await openExportDb();
    return await new Promise<StoredFolderRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(workspaceId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredFolderRecord | undefined) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error('Failed to read folder handle'));
      };
    });
  } catch (err) {
    console.warn('[exportFolderStore] Could not read stored export folder:', err);
    return null;
  }
}

export async function clearWorkspaceExportFolder(workspaceId: string): Promise<void> {
  if (!workspaceId) return;
  try {
    const db = await openExportDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(workspaceId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Failed to delete folder handle'));
      };
    });
    console.debug('[exportFolderStore] Cleared stored export folder for workspace', workspaceId);
  } catch (err) {
    console.warn('[exportFolderStore] Could not clear stored export folder:', err);
  }
}

export async function saveBlobToWorkspaceFolder(
  workspaceId: string | null,
  filename: string,
  blob: Blob,
): Promise<boolean> {
  if (!workspaceId) return false;
  const record = await getWorkspaceExportFolder(workspaceId);
  if (!record?.handle) return false;

  try {
    const handle = record.handle;
    if (typeof handle.queryPermission === 'function') {
      let state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted' && typeof handle.requestPermission === 'function') {
        state = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (state !== 'granted') {
        console.warn('[exportFolderStore] Write permission not granted for folder', record.folderName);
        return false;
      }
    }
    const fileHandle = await handle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    console.debug('[exportFolderStore] Saved Word report directly into folder', record.folderName, filename);
    return true;
  } catch (err) {
    console.warn('[exportFolderStore] Direct folder save failed, falling back to browser picker:', err);
    return false;
  }
}
