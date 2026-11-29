// SYS-tg-data-client: revision checks, the IndexedDB round trip and the fallback order, with a stubbed fetch.

import {createDataClient, lfText, memoryStorage, sha12, verifyText} from "../scripts/data/client.mjs";
import {indexedDbStorage} from "../scripts/data/idb.mjs";
import {assert, eq, rejects, test} from "./runner.mjs";

const API = "https://site.test/api/v1/";
const SNAP = "https://module.test/data/snapshot/";

async function dataset(version = 1, extra = {}) {
  const text = JSON.stringify({format: "tablegoblin-gm-screen", version, sections: [], ...extra});
  return {text, revision: await sha12(text), bytes: new TextEncoder().encode(text).length};
}

/** A fetch over a {url: text | Error | status number} table; records every URL asked for. */
function stubFetch(table) {
  const calls = [];
  const fn = async url => {
    calls.push(url);
    const v = table[url];
    if (v instanceof Error || v === undefined) throw v ?? new TypeError("Failed to fetch");
    if (typeof v === "number") return {ok: false, status: v, text: async () => ""};
    return {ok: true, status: 200, text: async () => v};
  };
  fn.calls = calls;
  return fn;
}

function indexText(entries, generated = "2026-11-29") {
  return JSON.stringify({format: "tablegoblin-api", api: 1, generated, minModule: "0.1.0", datasets: entries});
}

test("sha12 is the site's revision: sha256 hex, first 12, over LF text", async () => {
  eq(await sha12("Table Goblin\n"), "e7b5f47225a1");                     // computed by tools/site_api_build.py's revision()
  eq(lfText("a\r\nb\r\n"), "a\nb\n");
});

test("verifyText: hash when SubtleCrypto exists, byte length when it doesn't (plain-http LAN)", async () => {
  const d = await dataset();
  const entry = {revision: d.revision, bytes: d.bytes};
  assert(await verifyText(d.text, entry), "hash match");
  assert(!(await verifyText(d.text + " ", entry)), "a changed file fails the hash");
  assert(await verifyText(d.text, entry, null), "length match without subtle");
  assert(!(await verifyText(d.text + "x", entry, null)), "length mismatch without subtle");
  const lf = d.text.replace(/,/g, ",\n");
  assert(await verifyText(lf.replace(/\n/g, "\r\n"), {revision: await sha12(lf), bytes: 0}), "a CRLF copy matches its LF revision");
});

test("site -> saved: a fetched dataset is saved; the next session reuses it when the revision is unchanged", async () => {
  const d = await dataset();
  const storage = memoryStorage();
  const table = {[API + "index.json"]: indexText({"gm-screen-pf2e": {file: "gm.json", revision: d.revision, bytes: d.bytes, format: "tablegoblin-gm-screen", version: 1}}),
    [API + "gm.json"]: d.text};
  const f1 = stubFetch(table);
  const c1 = createDataClient({apiBase: API, snapshotBase: SNAP, fetchFn: f1, storage});
  eq((await c1.get("gm-screen-pf2e")).format, "tablegoblin-gm-screen");
  eq(c1.loaded()[0].source, "site");
  await c1.get("gm-screen-pf2e");
  eq(f1.calls.filter(u => u.endsWith("gm.json")).length, 1, "memory: fetched once per session");
  const f2 = stubFetch(table);
  const c2 = createDataClient({apiBase: API, snapshotBase: SNAP, fetchFn: f2, storage});
  await c2.get("gm-screen-pf2e");
  eq(c2.loaded()[0].source, "saved");
  eq(f2.calls, [API + "index.json"], "only the index is asked for");
});

test("a new revision on the site replaces the saved copy", async () => {
  const old = await dataset(1, {n: 1});
  const fresh = await dataset(1, {n: 2});
  const storage = memoryStorage();
  await storage.put({name: "gm-screen-pf2e", revision: old.revision, date: "2026-11-01", data: JSON.parse(old.text)});
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, storage, fetchFn: stubFetch({
    [API + "index.json"]: indexText({"gm-screen-pf2e": {file: "gm.json", revision: fresh.revision, bytes: fresh.bytes, format: "tablegoblin-gm-screen", version: 1}}),
    [API + "gm.json"]: fresh.text})});
  eq((await c.get("gm-screen-pf2e")).n, 2);
  eq((await storage.get("gm-screen-pf2e")).revision, fresh.revision);
});

test("offline: the saved copy of any revision, with one notice", async () => {
  const old = await dataset(1, {n: 1});
  const storage = memoryStorage();
  await storage.put({name: "gm-screen-pf2e", revision: old.revision, date: "2026-11-01", data: JSON.parse(old.text)});
  const notes = [];
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, storage, fetchFn: stubFetch({}), notify: (k, i) => notes.push([k, i.date])});
  eq((await c.get("gm-screen-pf2e")).n, 1);
  await c.get("gm-screen-pf2e");
  eq(notes, [["offline", "2026-11-01"]]);
});

test("offline with nothing saved: the bundled snapshot", async () => {
  const snap = await dataset(1, {n: "bundled"});
  const notes = [];
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, storage: memoryStorage(), notify: k => notes.push(k),
    fetchFn: stubFetch({[SNAP + "index.json"]: indexText({"gm-screen-pf2e": {file: "gm-screen-pf2e.json", revision: snap.revision}}, "2026-11-20"),
      [SNAP + "gm-screen-pf2e.json"]: snap.text})});
  eq((await c.get("gm-screen-pf2e")).n, "bundled");
  eq(c.loaded()[0].source, "bundled");
  eq(c.loaded()[0].date, "2026-11-20");
  eq(notes, ["offline"]);
});

test("a file that doesn't match its index revision is rejected (then the snapshot)", async () => {
  const d = await dataset();
  const snap = await dataset(1, {n: "bundled"});
  const storage = memoryStorage();
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, storage, fetchFn: stubFetch({
    [API + "index.json"]: indexText({"gm-screen-pf2e": {file: "gm.json", revision: "000000000000", bytes: d.bytes, format: "tablegoblin-gm-screen", version: 1}}),
    [API + "gm.json"]: d.text, [SNAP + "gm-screen-pf2e.json"]: snap.text})});
  eq((await c.get("gm-screen-pf2e")).n, "bundled");
  eq(await storage.get("gm-screen-pf2e"), null, "nothing bad is saved");
});

test("a dataset version this module doesn't know: the snapshot, and an update-the-module notice", async () => {
  const d = await dataset(2);
  const snap = await dataset(1, {n: "bundled"});
  const notes = [];
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, notify: k => notes.push(k), fetchFn: stubFetch({
    [API + "index.json"]: indexText({"gm-screen-pf2e": {file: "gm.json", revision: d.revision, bytes: d.bytes, format: "tablegoblin-gm-screen", version: 2}}),
    [API + "gm.json"]: d.text, [SNAP + "gm-screen-pf2e.json"]: snap.text})});
  eq((await c.get("gm-screen-pf2e")).n, "bundled");
  assert(notes.includes("update-module"), JSON.stringify(notes));
});

test("minModule above this version: a one-time update notice, data still loads", async () => {
  const d = await dataset();
  const notes = [];
  const idx = JSON.parse(indexText({"gm-screen-pf2e": {file: "gm.json", revision: d.revision, bytes: d.bytes, format: "tablegoblin-gm-screen", version: 1}}));
  idx.minModule = "0.2.0";
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, moduleVersion: "0.1.0", notify: k => notes.push(k),
    fetchFn: stubFetch({[API + "index.json"]: JSON.stringify(idx), [API + "gm.json"]: d.text})});
  eq((await c.get("gm-screen-pf2e")).format, "tablegoblin-gm-screen");
  eq(notes, ["update-module"]);
});

test("nothing anywhere: get() rejects", async () => {
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, fetchFn: stubFetch({})});
  await rejects(c.get("gm-screen-pf2e"));
});

test("requests carry no credentials and no user data", async () => {
  const seen = [];
  const c = createDataClient({apiBase: API, snapshotBase: SNAP, fetchFn: async (url, init) => { seen.push([url, init]); throw new TypeError("x"); }});
  await rejects(c.get("gm-screen-pf2e"));
  assert(seen.length >= 1);
  for (const [url, init] of seen) {
    eq(init.credentials, "omit");
    assert(!url.includes("?"), `no query string: ${url}`);
  }
});

test("IndexedDB round trip (own test database)", async () => {
  const name = `tablegoblin-test-${Date.now()}`;
  const s = await indexedDbStorage({dbName: name});
  eq(s.kind, "indexeddb");
  await s.put({name: "x", revision: "abc", data: {a: [1, 2]}});
  eq((await s.get("x")).data, {a: [1, 2]});
  eq((await s.all()).length, 1);
  await s.clear();
  eq(await s.get("x"), null);
  s.close();
  indexedDB.deleteDatabase(name);
});

test("no IndexedDB: memory, silently", async () => {
  const s = await indexedDbStorage({idb: null});
  eq(s.kind, "memory");
});

test("the real bundled snapshot loads through the client (site unreachable)", async () => {
  const c = createDataClient({apiBase: "http://127.0.0.1:9/none/", snapshotBase: new URL("../data/snapshot/", import.meta.url).href});
  const gm = await c.get("gm-screen-pf2e");
  eq(gm.format, "tablegoblin-gm-screen");
  eq(c.loaded()[0].source, "bundled");
  const sf = await c.get("gm-screen-sf2e");
  eq(sf.system, "sf2e");
});
