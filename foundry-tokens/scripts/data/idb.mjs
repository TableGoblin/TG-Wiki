// The saved copy of the site's data: IndexedDB (per browser, shared by every world), not the Cache API -- Foundry is often served
// over plain http on a LAN address, which isn't a secure context, and `caches` is undefined there. IndexedDB works on both.
// Falls back to memory (silently, console.debug) where IndexedDB is unavailable or blocked (some private windows).

import {memoryStorage} from "./client.mjs";

const DB_NAME = "tablegoblin-creature-tokens";
const STORE = "datasets";

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function open(idb, name) {
  return new Promise((resolve, reject) => {
    const req = idb.open(name, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, {keyPath: "name"});
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });
}

/** {get, put, all, clear} over IndexedDB; a memory store when IndexedDB can't be opened. `dbName` lets tests use their own. */
export async function indexedDbStorage({idb = globalThis.indexedDB, dbName = DB_NAME} = {}) {
  if (!idb) {
    console.debug("Table Goblin | no IndexedDB here; data is kept for this session only");
    return memoryStorage();
  }
  let db;
  try {
    db = await open(idb, dbName);
  } catch (err) {
    console.debug(`Table Goblin | IndexedDB unavailable (${err?.message ?? err}); data is kept for this session only`);
    return memoryStorage();
  }
  const tx = mode => db.transaction(STORE, mode).objectStore(STORE);
  return {
    kind: "indexeddb",
    async get(name) { return (await promisify(tx("readonly").get(name))) ?? null; },
    async put(row) { await promisify(tx("readwrite").put(row)); },
    async all() { return (await promisify(tx("readonly").getAll())) ?? []; },
    async clear() { await promisify(tx("readwrite").clear()); },
    close() { db.close(); },
  };
}
