// Lokale Datenbank (IndexedDB). Alle Daten bleiben auf dem Gerät.
const DB_NAME = 'garantie-tresor';
const DB_VERSION = 1;
let dbPromise = null;

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen'));
  });
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) { reject(new Error('Dieser Browser kann keine Daten speichern.')); return; }
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('receipts')) db.createObjectStore('receipts', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) {
        const f = db.createObjectStore('files', { keyPath: 'id' });
        f.createIndex('receiptId', 'receiptId');
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    r.onerror = () => { dbPromise = null; reject(r.error); };
    r.onblocked = () => reject(new Error('Die App ist in einem anderen Tab geöffnet. Bitte schließe ihn.'));
  });
  return dbPromise;
}

export function uid() {
  if (self.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export async function getAllReceipts() {
  const db = await openDB();
  return req(db.transaction('receipts').objectStore('receipts').getAll());
}

export async function getReceipt(id) {
  const db = await openDB();
  return req(db.transaction('receipts').objectStore('receipts').get(id));
}

export async function putReceipt(r) {
  const db = await openDB();
  const tx = db.transaction('receipts', 'readwrite');
  tx.objectStore('receipts').put(r);
  await txDone(tx);
  return r;
}

/** Speichert Beleg und neue Dateien in einem Schritt (alles oder nichts). */
export async function saveReceiptWithFiles(r, files = []) {
  const db = await openDB();
  const tx = db.transaction(['receipts', 'files'], 'readwrite');
  tx.objectStore('receipts').put(r);
  for (const f of files) tx.objectStore('files').put({ ...f, receiptId: r.id });
  await txDone(tx);
  return r;
}

export async function deleteReceipt(id) {
  const db = await openDB();
  const keys = await req(db.transaction('files').objectStore('files').index('receiptId').getAllKeys(id));
  const tx = db.transaction(['receipts', 'files'], 'readwrite');
  tx.objectStore('receipts').delete(id);
  for (const k of keys) tx.objectStore('files').delete(k);
  await txDone(tx);
}

export async function getFiles(receiptId) {
  const db = await openDB();
  return req(db.transaction('files').objectStore('files').index('receiptId').getAll(receiptId));
}

export async function getAllFiles() {
  const db = await openDB();
  return req(db.transaction('files').objectStore('files').getAll());
}

export async function putFile(f) {
  const db = await openDB();
  const tx = db.transaction('files', 'readwrite');
  tx.objectStore('files').put(f);
  await txDone(tx);
}

export async function deleteFile(id) {
  const db = await openDB();
  const tx = db.transaction('files', 'readwrite');
  tx.objectStore('files').delete(id);
  await txDone(tx);
}

export async function getSetting(key, fallback = null) {
  const db = await openDB();
  const v = await req(db.transaction('settings').objectStore('settings').get(key));
  return v === undefined ? fallback : v;
}

export async function setSetting(key, value) {
  const db = await openDB();
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put(value, key);
  await txDone(tx);
}

export async function clearAll() {
  const db = await openDB();
  const tx = db.transaction(['receipts', 'files', 'settings'], 'readwrite');
  for (const s of ['receipts', 'files', 'settings']) tx.objectStore(s).clear();
  await txDone(tx);
}

// ---- Sicherung (Export / Import) ----

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

function dataURLToBlob(url) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url || '');
  if (!m) throw new Error('Datei in der Sicherung ist beschädigt.');
  const type = m[1] || 'application/octet-stream';
  if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type });
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function exportBackup() {
  const receipts = await getAllReceipts();
  const files = await getAllFiles();
  const profile = await getSetting('profile', {});
  const outFiles = [];
  for (const f of files) {
    const { blob, ...rest } = f;
    outFiles.push({ ...rest, data: blob ? await blobToDataURL(blob) : null });
  }
  return { app: 'garantie-tresor', version: 1, exportedAt: new Date().toISOString(), receipts, files: outFiles, profile };
}

/** Importiert eine Sicherung. Vorhandene Belege mit gleicher ID werden überschrieben. */
export async function importBackup(data) {
  if (!data || data.app !== 'garantie-tresor' || !Array.isArray(data.receipts) || !Array.isArray(data.files)) {
    throw new Error('Das ist keine gültige Sicherung des Garantie-Tresors.');
  }
  const files = data.files.map(f => {
    const { data: d, ...rest } = f;
    return { ...rest, blob: d ? dataURLToBlob(d) : null };
  });
  const db = await openDB();
  const cur = await getSetting('profile', null);
  const tx = db.transaction(['receipts', 'files', 'settings'], 'readwrite');
  for (const r of data.receipts) if (r && r.id) tx.objectStore('receipts').put(r);
  for (const f of files) if (f && f.id && f.receiptId) tx.objectStore('files').put(f);
  if (data.profile && typeof data.profile === 'object') {
    if (!cur || !cur.name) tx.objectStore('settings').put(data.profile, 'profile');
  }
  await txDone(tx);
  return { receipts: data.receipts.length, files: files.length };
}
