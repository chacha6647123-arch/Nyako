/**
 * The user's own music for each dance routine.
 *
 * Files are kept in IndexedDB, which the menu window (where they are picked) and the pet window
 * (where they are played) share. Nothing is uploaded anywhere.
 */
import { DANCE_STYLE_COUNT } from './danceMoves';

const DB_NAME = 'nyako-dance-music';
const STORE = 'tracks';
export const DANCE_TRACK_MAX_BYTES = 40 * 1024 * 1024;

export interface DanceTrack {
  name: string;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      let result: T;
      req.onsuccess = () => {
        result = req.result;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('indexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('indexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

function asTrack(value: unknown): DanceTrack | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { name?: unknown; blob?: unknown };
  return v.blob instanceof Blob && typeof v.name === 'string' ? { name: v.name, blob: v.blob } : null;
}

export async function saveDanceTrack(style: number, file: File): Promise<void> {
  await withStore('readwrite', (s) => s.put({ name: file.name, blob: file as Blob }, style));
}

export async function clearDanceTrack(style: number): Promise<void> {
  await withStore('readwrite', (s) => s.delete(style));
}

export async function loadDanceTrack(style: number): Promise<DanceTrack | null> {
  try {
    return asTrack(await withStore<unknown>('readonly', (s) => s.get(style)));
  } catch {
    return null;
  }
}

/** File name chosen for each routine, or null where the built-in tune is used. */
export async function listDanceTrackNames(): Promise<(string | null)[]> {
  const names: (string | null)[] = [];
  for (let i = 0; i < DANCE_STYLE_COUNT; i++) {
    names.push((await loadDanceTrack(i))?.name ?? null);
  }
  return names;
}
