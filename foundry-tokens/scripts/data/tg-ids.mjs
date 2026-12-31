// Table Goblin ids (tg ids, "tg-g-583104") in the VTT, pure part: no Foundry globals, so the harness tests it with a fake service.
//
// The site data API (v2) names rules records only by tg ids. The module never downloads a map between them and the rules data's own
// ids; it asks Table Goblin's translator service, record by record, and only for what this world uses:
//
//   POST <service>/module/resolve {system, ids: [{id, tb}], key?, world_id?}  -> {results: {<id>: {tg, name, token?}}}
//     the VTT side -> ours: a compendium record's own id (from an actor's or item's compendium source) and tb, an 8-hex FNV-1a of the
//     record's pack name (used by the service only when one id is in two packs). Without a link key only creatures with token art
//     answer.
//   POST <service>/module/locate  {key, world_id, ids: [tg id]}               -> {uuids: {<tg id>: <compendium UUID>}}
//     ours -> the VTT side: only for a linked world's GM key. An unlinked world gets nothing and builds a plain item (as before for
//     rows with no record).
//
// Never by name, slug or pack name. Answers are kept in memory for the session (resolve answers also in `store`, when given).

import {TRANSLATOR_SERVICE_URL} from "../constants.mjs";

export const TG_ID_RE = /^tg-[a-hjkmnp-tv-z]-[1-9][0-9]{5}(?:[0-9]{2})?$/;
export const RESOLVE_BATCH = 500;
export const OPEN_RESOLVE_BATCH = 100;
export const LOCATE_BATCH = 500;
const SYSTEM_PACKAGES = ["pf2e", "sf2e"];

export function isTgId(v) {
  return TG_ID_RE.test(String(v ?? ""));
}

/** FNV-1a 32-bit over UTF-8, 8 lowercase hex digits ("" -> 811c9dc5, "a" -> e40c292c). */
export function fnv1a8(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(text ?? ""))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** "Compendium.<pf2e|sf2e>.<pack>.<Type>.<id>" -> {system, id, tb}, else null (another package's compendium, a world document). */
export function recordRef(uuid) {
  const m = /^Compendium\.([^.]+)\.([^.]+)\.(?:[A-Za-z]+\.)?([A-Za-z0-9]{16})$/.exec(String(uuid ?? ""));
  if (!m || !SYSTEM_PACKAGES.includes(m[1])) return null;
  return {system: m[1], id: m[3], tb: fnv1a8(m[2])};
}

/** "Compendium.<package>.<pack>.<Type>.<id>" -> {collection: "<package>.<pack>", system: package, id}, else null. */
export function uuidParts(uuid) {
  const m = /^Compendium\.([^.]+)\.([^.]+)\.(?:[A-Za-z]+\.)?([A-Za-z0-9]{16})$/.exec(String(uuid ?? ""));
  return m ? {collection: `${m[1]}.${m[2]}`, system: m[1], id: m[3]} : null;
}

async function post(fetchFn, url, body, timeoutMs) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(url, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
      signal: ctrl?.signal});
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const chunks = (list, n) => Array.from({length: Math.ceil(list.length / n)}, (_, i) => list.slice(i * n, i * n + n));

/**
 * The id service. o.credentials() -> {key, worldId, gm} | null (the link key this client holds: the GM key, or the world's table key;
 * gm: true for the GM key). o.open: resolve without a key too (the Creature Tokens module); off, nothing is sent without one (the
 * main module sends nothing unless a campaign is linked). o.store: {get() -> object, set(object)} for resolve answers (optional).
 */
export function createIdService(o = {}) {
  const fetchFn = o.fetchFn ?? ((...a) => globalThis.fetch(...a));
  const base = () => String((typeof o.baseUrl === "function" ? o.baseUrl() : o.baseUrl) ?? TRANSLATOR_SERVICE_URL).replace(/\/+$/, "");
  const creds = () => (typeof o.credentials === "function" ? o.credentials() : null) || null;
  const timeoutMs = o.timeoutMs ?? 10000;
  const resolved = new Map();          // "<system>|<id>|<tb>" -> {tg, name, token} | null
  const located = new Map();           // tg id -> uuid | null
  const saved = () => { try { return o.store?.get?.() ?? {}; } catch { return {}; } };

  /** Map(uuid -> {tg, name, token} | null) for compendium sources. Unknown and non-system sources answer null. */
  async function resolve(uuids) {
    const out = new Map();
    const want = new Map();                                     // system -> Map(cache key -> ref)
    const keep = saved();
    for (const u of new Set(uuids)) {
      const ref = recordRef(u);
      if (!ref) { out.set(u, null); continue; }
      const k = `${ref.system}|${ref.id}|${ref.tb}`;
      if (!resolved.has(k) && Object.prototype.hasOwnProperty.call(keep, k)) resolved.set(k, keep[k]);
      if (!resolved.has(k)) {
        if (!want.has(ref.system)) want.set(ref.system, new Map());
        want.get(ref.system).set(k, ref);
      }
    }
    const c = creds();
    let changed = false;
    if (!c && !o.open) want.clear();
    for (const [system, refs] of want) {
      for (const part of chunks([...refs.entries()], c ? RESOLVE_BATCH : OPEN_RESOLVE_BATCH)) {
        const body = {system, ids: part.map(([, r]) => ({id: r.id, tb: r.tb}))};
        if (c) Object.assign(body, {key: c.key, world_id: String(c.worldId)});
        const answer = await post(fetchFn, `${base()}/module/resolve`, body, timeoutMs);
        if (!answer || typeof answer.results !== "object") continue;      // unreachable or refused: ask again next time
        for (const [k, r] of part) {
          const hit = answer.results[r.id];
          const v = hit && isTgId(hit.tg) ? {tg: hit.tg, name: String(hit.name ?? ""), token: isTgId(hit.token) ? hit.token : null} : null;
          resolved.set(k, v);
          keep[k] = v;
          changed = true;
        }
      }
    }
    if (changed && o.store?.set) { try { await o.store.set(keep); } catch { /* not allowed (a player): memory only */ } }
    for (const u of new Set(uuids)) {
      if (out.has(u)) continue;
      const ref = recordRef(u);
      out.set(u, resolved.get(`${ref.system}|${ref.id}|${ref.tb}`) ?? null);
    }
    return out;
  }

  /** Map(tg id -> compendium uuid) for the ids this world's GM asks; empty without the GM key (an unlinked world). */
  async function locate(tgIds) {
    const ids = [...new Set(tgIds)].filter(isTgId);
    const c = creds();
    const missing = ids.filter(i => !located.has(i));
    if (missing.length && c?.gm) {
      for (const part of chunks(missing, LOCATE_BATCH)) {
        const answer = await post(fetchFn, `${base()}/module/locate`, {key: c.key, world_id: String(c.worldId), ids: part}, timeoutMs);
        if (!answer || typeof answer.uuids !== "object") continue;
        for (const i of part) located.set(i, typeof answer.uuids[i] === "string" ? answer.uuids[i] : null);
      }
    }
    const out = new Map();
    for (const i of ids) if (located.get(i)) out.set(i, located.get(i));
    return out;
  }

  return {resolve, locate, _reset() { resolved.clear(); located.clear(); }};
}
