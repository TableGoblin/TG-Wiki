// SYS-tg-data-client: load the site's data API (tablegoblin.com/api/v1) with a saved copy and a bundled snapshot to fall back on.
//
// Order for a dataset: this session's memory -> the saved copy (IndexedDB) when its revision matches the site's index -> the site
// (verified against the index's revision) -> on any failure the saved copy of any revision -> the snapshot bundled with the module.
// Only DATA is fetched. Code never comes from the network (the logic libraries are vendored into the module at release time).
// Nothing is sent: plain GETs of public files, no cookies (credentials: "omit"), no user data in any URL.
//
// Pure of Foundry: every dependency is passed in, so the browser test harness can drive it with stubs.

import {KNOWN_VERSIONS, compareVersions} from "../constants.mjs";

/** "\r\n" -> "\n" (the site's revisions are hashed over LF text). */
export function lfText(text) {
  return String(text).replace(/\r\n/g, "\n");
}

/** sha256 hex of the UTF-8 text, first 12 characters; null when no SubtleCrypto (plain http on a LAN address isn't a secure context). */
export async function sha12(text, subtle = globalThis.crypto?.subtle) {
  if (!subtle?.digest) return null;
  const buf = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

/** True when `text` is the file the index describes: the revision hash when we can hash, else the byte length. */
export async function verifyText(text, entry, subtle) {
  const lf = lfText(text);
  const hash = await sha12(lf, subtle);
  if (hash !== null) return hash === entry.revision;
  return new TextEncoder().encode(lf).length === entry.bytes;
}

/** A memory-only store with the IndexedDB store's interface (private windows, blocked storage, tests). */
export function memoryStorage() {
  const rows = new Map();
  return {
    kind: "memory",
    async get(name) { return rows.get(name) ?? null; },
    async put(row) { rows.set(row.name, row); },
    async all() { return [...rows.values()]; },
    async clear() { rows.clear(); },
  };
}

/**
 * @param {object} o
 * @param {string} o.apiBase         e.g. https://tablegoblin.com/api/v1/
 * @param {string} o.snapshotBase    the module's bundled data/snapshot/ URL
 * @param {Function} [o.fetchFn]     fetch
 * @param {object} [o.storage]       {get, put, all, clear}
 * @param {object|null} [o.subtle]   SubtleCrypto (null: compare byte lengths)
 * @param {Function} [o.notify]      (kind, info) => void -- "offline" | "bundled" | "update-module"; each kind at most once
 * @param {string} [o.moduleVersion]
 * @param {object} [o.knownVersions]
 */
export function createDataClient(o) {
  const fetchFn = o.fetchFn ?? ((...a) => globalThis.fetch(...a));
  const storage = o.storage ?? memoryStorage();
  const subtle = o.subtle === undefined ? globalThis.crypto?.subtle : o.subtle;
  const known = o.knownVersions ?? KNOWN_VERSIONS;
  const notified = new Set();
  const memory = new Map();          // name -> {data, revision, source, date}
  const pending = new Map();
  let apiBase = withSlash(o.apiBase);
  let indexPromise = null;
  let snapshotIndexPromise = null;
  const bundledCache = new Map();          // name -> Promise of the bundled copy's data

  function notify(kind, info) {
    if (notified.has(kind)) return;
    notified.add(kind);
    try { o.notify?.(kind, info); } catch (err) { console.warn(err); }
  }

  async function getJSON(url) {
    const res = await fetchFn(url, {cache: "no-cache", credentials: "omit", mode: "cors"});
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.text();
  }

  function knows(fmt, version) {
    return known[fmt] !== undefined && Number(version) <= known[fmt];
  }

  /** The site's index.json, fetched at most once per session (or after refresh()); null when the site can't be reached. */
  function getIndex() {
    indexPromise ??= (async () => {
      try {
        const index = JSON.parse(await getJSON(apiBase + "index.json"));
        if (index?.format !== "tablegoblin-api" || !index.datasets) throw new Error("not a Table Goblin data index");
        if (!knows(index.format, index.api)) {
          notify("update-module", {reason: "api", api: index.api});
          return null;
        }
        if (o.moduleVersion && index.minModule && compareVersions(o.moduleVersion, index.minModule) < 0) {
          notify("update-module", {reason: "minModule", minModule: index.minModule});
        }
        return index;
      } catch (err) {
        console.debug(`Table Goblin | site data index unavailable: ${err.message}`);
        return null;
      }
    })();
    return indexPromise;
  }

  function getSnapshotIndex() {
    snapshotIndexPromise ??= (async () => {
      try { return JSON.parse(await getJSON(withSlash(o.snapshotBase) + "index.json")); }
      catch { return null; }
    })();
    return snapshotIndexPromise;
  }

  async function savedRow(name) {
    try { return await storage.get(name); }
    catch (err) { console.debug(`Table Goblin | saved data unreadable: ${err.message}`); return null; }
  }

  async function fromSite(name, entry) {
    const text = await getJSON(apiBase + entry.file);
    if (!(await verifyText(text, entry, subtle))) throw new Error(`${name}: the file does not match the index revision`);
    const data = JSON.parse(text);
    if (data?.format !== entry.format || !knows(data.format, data.version)) throw new Error(`${name}: unexpected format`);
    return data;
  }

  async function fromSnapshot(name) {
    const snap = await getSnapshotIndex();
    const entry = snap?.datasets?.[name];
    const file = entry?.file ?? `${name}.json`;
    const data = JSON.parse(await getJSON(withSlash(o.snapshotBase) + file));
    return {data, revision: entry?.revision ?? null, date: snap?.generated ?? null};
  }

  async function load(name) {
    const index = await getIndex();
    const entry = index?.datasets?.[name];
    let saved = null;
    if (entry) {
      const tooNew = !knows(entry.format, entry.version);
      if (tooNew) notify("update-module", {reason: "dataset", name});
      else {
        saved = await savedRow(name);
        if (saved && saved.revision === entry.revision) return {data: saved.data, revision: saved.revision, source: "saved", date: saved.date};
        try {
          const data = await fromSite(name, entry);
          const row = {name, revision: entry.revision, date: index.generated ?? null, fetched: Date.now(), data};
          try { await storage.put(row); } catch (err) { console.debug(`Table Goblin | could not save data: ${err.message}`); }
          return {data, revision: entry.revision, source: "site", date: row.date};
        } catch (err) {
          console.debug(`Table Goblin | ${name} from the site failed: ${err.message}`);
        }
      }
    }
    saved ??= await savedRow(name);
    if (saved && knows(saved.data?.format, saved.data?.version)) {
      if (!index) notify("offline", {date: saved.date});
      return {data: saved.data, revision: saved.revision, source: "saved", date: saved.date};
    }
    const snap = await fromSnapshot(name);
    notify(index ? "bundled" : "offline", {date: snap.date});
    return {...snap, source: "bundled"};
  }

  return {
    /** The dataset's data (the parsed JSON). Rejects only when even the bundled snapshot is missing. */
    async get(name) {
      if (memory.has(name)) return memory.get(name).data;
      if (!pending.has(name)) {
        pending.set(name, load(name).then(r => { memory.set(name, r); return r; }).finally(() => pending.delete(name)));
      }
      return (await pending.get(name)).data;
    },
    /** Where each dataset loaded this session came from: [{name, revision, source, date}]. */
    loaded() {
      return [...memory.entries()].map(([name, r]) => ({name, revision: r.revision, source: r.source, date: r.date}));
    },
    getIndex,
    /** The copy bundled with the module (for a block an older site copy may lack, e.g. crit-cards' effects). Cached. */
    async bundled(name) {
      if (!bundledCache.has(name)) bundledCache.set(name, fromSnapshot(name).then(r => r.data));
      return bundledCache.get(name);
    },
    /** Forget this session's copies and the index; the next get() asks the site again. */
    refresh() {
      memory.clear();
      indexPromise = null;
      notified.clear();
    },
    async clearSaved() {
      memory.clear();
      await storage.clear();
    },
    async savedRows() {
      try { return (await storage.all()).map(r => ({name: r.name, revision: r.revision, date: r.date, fetched: r.fetched})); }
      catch { return []; }
    },
    setApiBase(base) {
      apiBase = withSlash(base);
      this.refresh();
    },
    get apiBase() { return apiBase; },
    get storageKind() { return storage.kind ?? "custom"; },
  };
}

function withSlash(url) {
  const s = String(url || "");
  return s.endsWith("/") ? s : s + "/";
}
