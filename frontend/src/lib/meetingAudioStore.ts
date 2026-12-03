/**
 * Daily Reporter V3 — Crash-Safe IndexedDB Audio Store for 2-Hour Meeting Recordings
 *
 * WHY THIS EXISTS:
 * A 2-hour meeting recording is 7,200 seconds of audio (~30–90 MB).
 * Keeping chunks only in a React ref means a screen lock, incoming phone call,
 * or accidental refresh at minute 95 would lose the entire recording.
 *
 * By flushing each 10-second MediaRecorder chunk into IndexedDB as it arrives,
 * the audio survives refreshes or interruptions and can be assembled into a
 * single Blob on Stop or recovery.
 */

const DB_NAME = 'dr_v3_meeting_audio_db';
const DB_VERSION = 1;
const STORE_NAME = 'audio_chunks';

interface StoredAudioChunk {
  id: string; // `${taskId}_${chunkIndex}`
  taskId: string;
  chunkIndex: number;
  mimeType: string;
  blob: Blob;
  durationSec: number;
  savedAt: number;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_task', 'taskId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Save a single audio chunk for a task */
export async function saveAudioChunk(
  taskId: string,
  chunkIndex: number,
  blob: Blob,
  mimeType: string,
  durationSec: number,
): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredAudioChunk = {
        id: `${taskId}_${String(chunkIndex).padStart(6, '0')}`,
        taskId,
        chunkIndex,
        mimeType,
        blob,
        durationSec,
        savedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.error('[MeetingAudioStore] Failed to save chunk to IndexedDB:', err);
  }
}

/** Load and reassemble all saved audio chunks for a task */
export async function loadTaskAudioBlob(
  taskId: string,
): Promise<{ blob: Blob; mimeType: string; durationSec: number; chunkCount: number } | null> {
  try {
    const db = await openAudioDb();
    const chunks = await new Promise<StoredAudioChunk[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('by_task');
      const req = index.getAll(IDBKeyRange.only(taskId));
      req.onsuccess = () => resolve((req.result as StoredAudioChunk[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    if (!chunks || chunks.length === 0) return null;
    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);

    const mimeType = chunks[0].mimeType || 'audio/webm';
    const maxDuration = chunks[chunks.length - 1].durationSec || 0;
    const combinedBlob = new Blob(
      chunks.map(c => c.blob),
      { type: mimeType },
    );

    console.debug(
      `[MeetingAudioStore] Loaded ${chunks.length} chunks for task ${taskId} ` +
      `(${(combinedBlob.size / 1024).toFixed(1)} KB, ${maxDuration}s)`,
    );

    return {
      blob: combinedBlob,
      mimeType,
      durationSec: maxDuration,
      chunkCount: chunks.length,
    };
  } catch (err) {
    console.error('[MeetingAudioStore] Failed to load chunks from IndexedDB:', err);
    return null;
  }
}

/** Clear saved IndexedDB chunks for a task (e.g., when starting a fresh recording or after deleting) */
export async function clearTaskAudioChunks(taskId: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('by_task');
      const req = index.openKeyCursor(IDBKeyRange.only(taskId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          store.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    console.debug(`[MeetingAudioStore] Cleared audio chunks for task ${taskId}`);
  } catch (err) {
    console.error('[MeetingAudioStore] Failed to clear chunks:', err);
  }
}
