// Table Goblin ids in the VTT (D7455, data API v2): the id client (scripts/data/tg-ids.mjs) over a fake fetch -- it calls only the
// translator service's two lookup routes, sends only record ids (never names, slugs or pack names), batches, caches, and works without
// a link key (D7459: smaller batches, no key in the body); a linked world sends its key for the higher limits, and a key the service
// refuses is dropped for that call.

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
  const want = Array.from({length: T.BATCH + 3}, (_, i) => SRC(i));
  const got = await ids.resolve([...want, "Actor.local", SRC(0)]);
  eq(f.calls.length, 2, "two batches");
  assert(f.calls.every(c => c.url === `${TRANSLATOR_SERVICE_URL}/module/resolve`), "only the service's resolve route");
  eq(f.calls[0].body.ids.length, T.BATCH);
  eq(Object.keys(f.calls[0].body).sort(), ["ids", "key", "system", "world_id"]);
  assert(f.calls.flatMap(c => c.body.ids).every(r => Object.keys(r).join() === "id,tb" && /^TGXN/.test(r.id)), "record ids and tiebreaks only");
  eq(got.get(SRC(0)), {tg: "tg-n-123456", name: "Ours", token: null});
  eq(got.get("Actor.local"), null);
  await ids.resolve([SRC(1)]);
  eq(f.calls.length, 2, "answers are kept");
});

test("tg ids: without a link key both lookups go out keyless in small batches", async () => {
  const f = fakeFetch((url, body) => (url.endsWith("/module/resolve") ? {results: {}} : {uuids: {}}));
  const ids = T.createIdService({fetchFn: f.fn, credentials: () => null, baseUrl: "https://svc.test/"});
  await ids.resolve(Array.from({length: T.OPEN_BATCH + 1}, (_, i) => SRC(i)));
  await ids.locate(Array.from({length: T.OPEN_BATCH + 1}, (_, i) => `tg-g-${100000 + i}`));
  eq(f.calls.map(c => [c.url, c.body.ids.length, Object.keys(c.body).sort().join()]), [
    ["https://svc.test/module/resolve", T.OPEN_BATCH, "ids,system"], ["https://svc.test/module/resolve", 1, "ids,system"],
    ["https://svc.test/module/locate", T.OPEN_BATCH, "ids"], ["https://svc.test/module/locate", 1, "ids"]]);
});

test("tg ids: locate asks only tg ids, sends either link key for the higher limits, and keeps the answers in memory", async () => {
  const f = fakeFetch((url, body) => ({uuids: {[body.ids[0]]: CP("pf2e.equipment-srd", "Item", REC(9))}}));
  const table = T.createIdService({fetchFn: f.fn, credentials: () => ({key: "a".repeat(64), worldId: "w1", gm: false})});
  eq((await table.locate(["tg-g-583104"])).size, 1, "a player's browser locates too");
  eq(Object.keys(f.calls[0].body).sort(), ["ids", "key", "world_id"]);
  const gm = T.createIdService({fetchFn: f.fn, credentials: () => ({key: "TGK-X", worldId: "w1", gm: true})});
  const got = await gm.locate(["tg-g-583104", "not-an-id", "tg-g-583104"]);
  eq(f.calls.slice(1).map(c => [c.url, c.body.ids, c.body.key]), [[`${TRANSLATOR_SERVICE_URL}/module/locate`, ["tg-g-583104"], "TGK-X"]]);
  eq([...got.keys()], ["tg-g-583104"]);
  await gm.locate(["tg-g-583104"]);
  eq(f.calls.length, 2);
  const many = Array.from({length: T.BATCH + 1}, (_, i) => `tg-g-${100000 + i}`);
  await gm.locate(many);
  eq(f.calls.slice(2).map(c => c.body.ids.length), [T.BATCH, 1], "keyed: the larger batches");
});

test("tg ids: a key the service refuses (unknown, another world) is dropped and the lookup asked again keyless", async () => {
  for (const status of [404, 403]) {
    const calls = [];
    const fetchFn = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if ("key" in body) return {ok: false, status, json: async () => ({linked: false})};
      return {ok: true, status: 200, json: async () => ({uuids: Object.fromEntries(body.ids.map(i => [i, CP("pf2e.equipment-srd", "Item", REC(1))]))})};
    };
    const ids = T.createIdService({fetchFn, credentials: () => ({key: "TGK-OLD", worldId: "w1", gm: true})});
    const got = await ids.locate(Array.from({length: T.OPEN_BATCH + 1}, (_, i) => `tg-g-${100000 + i}`));
    eq(got.size, T.OPEN_BATCH + 1, `${status}: answered keyless`);
    eq(calls.map(b => ["key" in b, b.ids.length]), [[true, T.OPEN_BATCH + 1], [false, T.OPEN_BATCH], [false, 1]]);
  }
});

test("tg ids: a busy service (429) answers nothing and is asked again next time", async () => {
  let n = 0;
  const fetchFn = async () => { n++; return {ok: false, status: 429, json: async () => ({error: "too many lookups"})}; };
  const ids = T.createIdService({fetchFn, credentials: () => null});
  eq((await ids.locate(["tg-g-583104"])).size, 0);
  eq((await ids.resolve([SRC(1)])).get(SRC(1)), null);
  await ids.locate(["tg-g-583104"]);
  eq(n, 3, "nothing cached from a refused call; never retried with a key it doesn't have");
});

test("tg ids: a service that can't be reached answers nothing and is asked again next time", async () => {
  let n = 0;
  const ids = T.createIdService({fetchFn: async () => { n++; throw new Error("offline"); }, credentials: () => ({key: "TGK-X", worldId: "w", gm: true})});
  eq((await ids.resolve([SRC(1)])).get(SRC(1)), null);
  await ids.resolve([SRC(1)]);
  eq(n, 2);
});
