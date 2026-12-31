// Table Goblin ids in the VTT (D7455, data API v2): the id client (scripts/data/tg-ids.mjs) over a fake fetch -- it calls only the
// translator service's two lookup routes, sends only record ids (never names, slugs or pack names), batches, caches, sends nothing
// without a link key unless it is the open (tokens) client, and locate needs the GM key.

import {TRANSLATOR_SERVICE_URL} from "../scripts/constants.mjs";
import * as T from "../scripts/data/tg-ids.mjs";
import {assert, eq, test} from "./runner.mjs";

const REC = n => `TGXN${String(100000 + n).padStart(6, "0")}000000`;          // made-up record ids (capitals and digits only)
const CP = (collection, type, id) => `Compendium.${collection}.${type}.${id}`;   // a compendium uuid (made-up ids)
const SRC = (n, pack = "some-bestiary") => CP(`pf2e.${pack}`, "Actor", REC(n));

function fakeFetch(answer) {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({url, body});
    return {ok: true, status: 200, json: async () => answer(url, body)};
  };
  return {fn, calls};
}

test("tg ids: record refs from compendium sources (system packages only), FNV-1a tiebreaks, uuid parts", () => {
  eq(T.fnv1a8(""), "811c9dc5");
  eq(T.fnv1a8("a"), "e40c292c");
  eq(T.recordRef(SRC(1)), {system: "pf2e", id: REC(1), tb: T.fnv1a8("some-bestiary")});
  eq(T.recordRef(CP("other-module.pack", "Actor", REC(1))), null, "another package's compendium is never sent");
  eq(T.recordRef("Actor.abc"), null);
  eq(T.uuidParts(CP("pf2e.equipment-srd", "Item", REC(2))), {collection: "pf2e.equipment-srd", system: "pf2e", id: REC(2)});
  assert(T.isTgId("tg-g-583104") && T.isTgId("tg-e-40718263") && !T.isTgId("tg-i-583104") && !T.isTgId("pf2e:x"));
});

test("tg ids: resolve asks the service for the record ids only, once, and batches by the cap", async () => {
  const f = fakeFetch((url, body) => ({results: Object.fromEntries(body.ids.map(r => [r.id, {tg: "tg-n-123456", name: "Ours"}]))}));
  const ids = T.createIdService({fetchFn: f.fn, credentials: () => ({key: "TGK-X", worldId: "w1", gm: true})});
  const want = Array.from({length: T.RESOLVE_BATCH + 3}, (_, i) => SRC(i));
  const got = await ids.resolve([...want, "Actor.local", SRC(0)]);
  eq(f.calls.length, 2, "two batches");
  assert(f.calls.every(c => c.url === `${TRANSLATOR_SERVICE_URL}/module/resolve`), "only the service's resolve route");
  eq(f.calls[0].body.ids.length, T.RESOLVE_BATCH);
  eq(Object.keys(f.calls[0].body).sort(), ["ids", "key", "system", "world_id"]);
  assert(f.calls.flatMap(c => c.body.ids).every(r => Object.keys(r).join() === "id,tb" && /^TGXN/.test(r.id)), "record ids and tiebreaks only");
  eq(got.get(SRC(0)), {tg: "tg-n-123456", name: "Ours", token: null});
  eq(got.get("Actor.local"), null);
  await ids.resolve([SRC(1)]);
  eq(f.calls.length, 2, "answers are kept");
});

test("tg ids: without a link key the main module sends nothing; the open client sends small batches without a key", async () => {
  const f = fakeFetch(() => ({results: {}}));
  const closed = T.createIdService({fetchFn: f.fn, credentials: () => null});
  eq((await closed.resolve([SRC(1)])).get(SRC(1)), null);
  eq((await closed.locate(["tg-g-583104"])).size, 0);
  eq(f.calls.length, 0, "an unlinked world sends nothing");
  const open = T.createIdService({fetchFn: f.fn, credentials: () => null, open: true, baseUrl: "https://svc.test/"});
  await open.resolve(Array.from({length: T.OPEN_RESOLVE_BATCH + 1}, (_, i) => SRC(i)));
  eq(f.calls.map(c => [c.url, c.body.ids.length, "key" in c.body]), [["https://svc.test/module/resolve", T.OPEN_RESOLVE_BATCH, false],
    ["https://svc.test/module/resolve", 1, false]]);
});

test("tg ids: locate needs the GM key, asks only tg ids, and keeps the answers in memory", async () => {
  const f = fakeFetch((url, body) => ({uuids: {[body.ids[0]]: CP("pf2e.equipment-srd", "Item", REC(9))}}));
  const table = T.createIdService({fetchFn: f.fn, credentials: () => ({key: "a".repeat(64), worldId: "w1", gm: false})});
  eq((await table.locate(["tg-g-583104"])).size, 0);
  eq(f.calls.length, 0, "a player's table key never locates");
  const gm = T.createIdService({fetchFn: f.fn, credentials: () => ({key: "TGK-X", worldId: "w1", gm: true})});
  const got = await gm.locate(["tg-g-583104", "not-an-id", "tg-g-583104"]);
  eq(f.calls.map(c => [c.url, c.body.ids]), [[`${TRANSLATOR_SERVICE_URL}/module/locate`, ["tg-g-583104"]]]);
  eq([...got.keys()], ["tg-g-583104"]);
  await gm.locate(["tg-g-583104"]);
  eq(f.calls.length, 1);
});

test("tg ids: a service that can't be reached answers nothing and is asked again next time", async () => {
  let n = 0;
  const ids = T.createIdService({fetchFn: async () => { n++; throw new Error("offline"); }, credentials: () => ({key: "TGK-X", worldId: "w", gm: true})});
  eq((await ids.resolve([SRC(1)])).get(SRC(1)), null);
  await ids.resolve([SRC(1)]);
  eq(n, 2);
});
