/**
 * StageX Persistent Media Storage (IndexedDB)
 * Stores local video and audio files reliably so they persist across page reloads,
 * tab navigation, and scene transitions without losing blob references.
 */

const DB_NAME = 'stagex_media_db';
const DB_VERSION = 1;
const STORE_BROLL = 'broll_files';
const STORE_AUDIO = 'audio_files';

export interface StoredMediaItem {
  id: string;
  fileName: string;
  blob: Blob;
  mimeType: string;
  size: number;
  updatedAt: number;
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported in this environment'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BROLL)) {
        db.createObjectStore(STORE_BROLL, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO)) {
        db.createObjectStore(STORE_AUDIO, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function storeMediaBlob(
  storeName: 'broll' | 'audio',
  id: string,
  file: File | Blob,
  fileName: string,
): Promise<void> {
  try {
    const db = await openMediaDb();
    const targetStore = storeName === 'broll' ? STORE_BROLL : STORE_AUDIO;
    const tx = db.transaction(targetStore, 'readwrite');
    const store = tx.objectStore(targetStore);

    const item: StoredMediaItem = {
      id,
      fileName,
      blob: file,
      mimeType: file.type || (storeName === 'broll' ? 'video/mp4' : 'audio/mpeg'),
      size: file.size,
      updatedAt: Date.now(),
    };

    store.put(item);

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[StageX MediaStorage] Failed to store blob in IndexedDB:', err);
  }
}

export async function getMediaBlob(
  storeName: 'broll' | 'audio',
  id: string,
): Promise<StoredMediaItem | null> {
  try {
    const db = await openMediaDb();
    const targetStore = storeName === 'broll' ? STORE_BROLL : STORE_AUDIO;
    const tx = db.transaction(targetStore, 'readonly');
    const store = tx.objectStore(targetStore);
    const req = store.get(id);

    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result ? (req.result as StoredMediaItem) : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getAllMediaBlobs(
  storeName: 'broll' | 'audio',
): Promise<StoredMediaItem[]> {
  try {
    const db = await openMediaDb();
    const targetStore = storeName === 'broll' ? STORE_BROLL : STORE_AUDIO;
    const tx = db.transaction(targetStore, 'readonly');
    const store = tx.objectStore(targetStore);
    const req = store.getAll();

    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as StoredMediaItem[]);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteMediaBlob(
  storeName: 'broll' | 'audio',
  id: string,
): Promise<void> {
  try {
    const db = await openMediaDb();
    const targetStore = storeName === 'broll' ? STORE_BROLL : STORE_AUDIO;
    const tx = db.transaction(targetStore, 'readwrite');
    const store = tx.objectStore(targetStore);
    store.delete(id);

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[StageX MediaStorage] Failed to delete blob:', err);
  }
}

export async function clearAllMediaBlobs(storeName: 'broll' | 'audio'): Promise<void> {
  try {
    const db = await openMediaDb();
    const targetStore = storeName === 'broll' ? STORE_BROLL : STORE_AUDIO;
    const tx = db.transaction(targetStore, 'readwrite');
    const store = tx.objectStore(targetStore);
    store.clear();

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[StageX MediaStorage] Failed to clear store:', err);
  }
}
