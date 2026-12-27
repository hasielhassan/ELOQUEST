/**
 * Unified IndexedDB storage layer (`eloquest_db_v1`) with automatic in-memory Map
 * fallback when `indexedDB` is unavailable (Vitest/Node, restricted private tabs,
 * or quota/security rejections).
 *
 * Strictly client-side, zero PII, offline-first.
 */

export const INDEXED_DB_NAME = 'eloquest_db_v1';
export const INDEXED_DB_VERSION = 1;

export const INDEXED_DB_STORES = [
  'games',
  'moveAnalytics',
  'puzzlePacks',
  'apiCache',
  'openingBooks',
  'mlAssets',
] as const;

export type IndexedDbStoreName = (typeof INDEXED_DB_STORES)[number];

export interface CachedApiEntry<T = unknown> {
  value: T;
  cachedAt: number;
}

export interface IndexedDbStats {
  dbName: string;
  version: number;
  backend: 'indexeddb' | 'memory';
  totalEntries: number;
  stores: Record<IndexedDbStoreName, number>;
}

// In-memory fallback map per store
const memoryStores = new Map<IndexedDbStoreName, Map<string, unknown>>();
for (const storeName of INDEXED_DB_STORES) {
  memoryStores.set(storeName, new Map<string, unknown>());
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let forcedMemoryFallback = false;

function getMemoryStore(store: IndexedDbStoreName): Map<string, unknown> {
  let map = memoryStores.get(store);
  if (!map) {
    map = new Map<string, unknown>();
    memoryStores.set(store, map);
  }
  return map;
}

function isIndexedDbSupported(): boolean {
  if (forcedMemoryFallback) return false;
  try {
    return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
  } catch {
    return false;
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = globalThis.indexedDB.open(INDEXED_DB_NAME, INDEXED_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        for (const storeName of INDEXED_DB_STORES) {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName);
          }
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        forcedMemoryFallback = true;
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        forcedMemoryFallback = true;
        dbPromise = null;
        resolve(null);
      };
    } catch {
      forcedMemoryFallback = true;
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function runIdbRequest<T>(
  db: IDBDatabase,
  storeName: IndexedDbStoreName,
  mode: IDBTransactionMode,
  executor: (objectStore: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, mode);
      const objectStore = tx.objectStore(storeName);
      const req = executor(objectStore);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error(`IndexedDB request failed on ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`IndexedDB transaction aborted on ${storeName}`));
    } catch (err) {
      reject(err);
    }
  });
}

export async function idbGet<T>(store: IndexedDbStoreName, key: string): Promise<T | undefined> {
  const db = await openDatabase();
  if (!db) {
    return getMemoryStore(store).get(key) as T | undefined;
  }

  try {
    const result = await runIdbRequest<T | undefined>(db, store, 'readonly', (os) => os.get(key));
    return result;
  } catch {
    forcedMemoryFallback = true;
    dbPromise = null;
    return getMemoryStore(store).get(key) as T | undefined;
  }
}

export async function idbPut<T>(store: IndexedDbStoreName, key: string, value: T): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    getMemoryStore(store).set(key, value);
    return;
  }

  try {
    await runIdbRequest(db, store, 'readwrite', (os) => os.put(value, key));
  } catch {
    forcedMemoryFallback = true;
    dbPromise = null;
    getMemoryStore(store).set(key, value);
  }
}

export async function idbDelete(store: IndexedDbStoreName, key: string): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    getMemoryStore(store).delete(key);
    return;
  }

  try {
    await runIdbRequest(db, store, 'readwrite', (os) => os.delete(key));
  } catch {
    forcedMemoryFallback = true;
    dbPromise = null;
    getMemoryStore(store).delete(key);
  }
}

export async function idbGetAll<T>(store: IndexedDbStoreName): Promise<T[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(getMemoryStore(store).values()) as T[];
  }

  try {
    const result = await runIdbRequest<T[]>(db, store, 'readonly', (os) => os.getAll());
    return result ?? [];
  } catch {
    forcedMemoryFallback = true;
    dbPromise = null;
    return Array.from(getMemoryStore(store).values()) as T[];
  }
}

export async function idbClearStore(store: IndexedDbStoreName): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    getMemoryStore(store).clear();
    return;
  }

  try {
    await runIdbRequest(db, store, 'readwrite', (os) => os.clear());
  } catch {
    forcedMemoryFallback = true;
    dbPromise = null;
    getMemoryStore(store).clear();
  }
}

export async function idbGetCached<T>(key: string, maxAgeMs: number): Promise<T | undefined> {
  const entry = await idbGet<CachedApiEntry<T>>('apiCache', key);
  if (!entry || typeof entry.cachedAt !== 'number') {
    return undefined;
  }

  const age = Date.now() - entry.cachedAt;
  if (age > maxAgeMs || age < -60_000) {
    await idbDelete('apiCache', key);
    return undefined;
  }

  return entry.value;
}

export async function idbSetCached<T>(key: string, value: T): Promise<void> {
  const entry: CachedApiEntry<T> = {
    value,
    cachedAt: Date.now(),
  };
  await idbPut('apiCache', key, entry);
}

export async function getIndexedDbStats(): Promise<IndexedDbStats> {
  const db = await openDatabase();
  const stores = {} as Record<IndexedDbStoreName, number>;
  let totalEntries = 0;

  if (!db) {
    for (const storeName of INDEXED_DB_STORES) {
      const count = getMemoryStore(storeName).size;
      stores[storeName] = count;
      totalEntries += count;
    }
    return {
      dbName: INDEXED_DB_NAME,
      version: INDEXED_DB_VERSION,
      backend: 'memory',
      totalEntries,
      stores,
    };
  }

  try {
    for (const storeName of INDEXED_DB_STORES) {
      const count = await runIdbRequest<number>(db, storeName, 'readonly', (os) => os.count());
      stores[storeName] = count;
      totalEntries += count;
    }
    return {
      dbName: INDEXED_DB_NAME,
      version: INDEXED_DB_VERSION,
      backend: 'indexeddb',
      totalEntries,
      stores,
    };
  } catch {
    forcedMemoryFallback = true;
    dbPromise = null;
    for (const storeName of INDEXED_DB_STORES) {
      const count = getMemoryStore(storeName).size;
      stores[storeName] = count;
      totalEntries += count;
    }
    return {
      dbName: INDEXED_DB_NAME,
      version: INDEXED_DB_VERSION,
      backend: 'memory',
      totalEntries,
      stores,
    };
  }
}

/**
 * Resets internal connection state and clears all in-memory stores.
 * Intended for unit tests.
 */
export async function clearAllIndexedDbStores(): Promise<void> {
  for (const storeName of INDEXED_DB_STORES) {
    await idbClearStore(storeName);
    getMemoryStore(storeName).clear();
  }
}
