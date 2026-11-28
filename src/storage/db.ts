import type { ProjectState, SampleRecord } from '../types';

const DB_NAME = 'sampler-db';
const DB_VERSION = 1;

export const STORE_SAMPLES = 'samples';
export const STORE_PROJECTS = 'projects';
export const STORE_META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SAMPLES)) {
        const s = db.createObjectStore(STORE_SAMPLES, { keyPath: 'id' });
        s.createIndex('category', 'category', { unique: false });
        s.createIndex('origin', 'origin', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

// ─── Samples ──────────────────────────────────────────────────────────

export async function putSample(record: SampleRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, 'readwrite');
  tx.objectStore(STORE_SAMPLES).put(record);
  await txDone(tx);
}

export async function putSamples(records: SampleRecord[]): Promise<void> {
  if (!records.length) return;
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, 'readwrite');
  const store = tx.objectStore(STORE_SAMPLES);
  for (const r of records) store.put(r);
  await txDone(tx);
}

export async function getSample(id: string): Promise<SampleRecord | undefined> {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE_SAMPLES, 'readonly').objectStore(STORE_SAMPLES).get(id);
    req.onsuccess = () => resolve(req.result as SampleRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllSamples(): Promise<SampleRecord[]> {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE_SAMPLES, 'readonly').objectStore(STORE_SAMPLES).getAll();
    req.onsuccess = () => resolve(req.result as SampleRecord[]);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteSampleRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, 'readwrite');
  tx.objectStore(STORE_SAMPLES).delete(id);
  await txDone(tx);
}

export async function countSamples(): Promise<number> {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE_SAMPLES, 'readonly').objectStore(STORE_SAMPLES).count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ─── Projects ─────────────────────────────────────────────────────────

export async function putProject(project: ProjectState): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  tx.objectStore(STORE_PROJECTS).put(project);
  await txDone(tx);
}

export async function getProject(id: string): Promise<ProjectState | undefined> {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE_PROJECTS, 'readonly').objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve(req.result as ProjectState | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllProjects(): Promise<ProjectState[]> {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE_PROJECTS, 'readonly').objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => resolve(req.result as ProjectState[]);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProjectRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  tx.objectStore(STORE_PROJECTS).delete(id);
  await txDone(tx);
}

// ─── Meta (small key/value) ───────────────────────────────────────────

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE_META, 'readonly').objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve((req.result as { key: string; value: T } | undefined)?.value);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_META, 'readwrite');
  tx.objectStore(STORE_META).put({ key, value });
  await txDone(tx);
}
