/**
 * Autosave in the browser (IndexedDB), so work is never lost when the page closes.
 */
import type { RoarProject } from 'roar-engine';

const DB = 'roar-engine-editor';
const STORE = 'projects';
const KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveNow(p: RoarProject): Promise<boolean> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(p, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      // A full disk or quota aborts the transaction without an error event (ROAR-039).
      tx.onabort = () => reject(tx.error ?? new Error('Saving was stopped.'));
    });
    db.close();
    return true;
  } catch {
    return false; // private mode or storage full: the editor keeps working
  }
}

export async function loadSaved(): Promise<RoarProject | null> {
  try {
    const db = await open();
    const p = await new Promise<RoarProject | null>((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve((req.result as RoarProject) ?? null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return p;
  } catch {
    return null;
  }
}
