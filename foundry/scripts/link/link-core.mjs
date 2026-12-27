// The campaign link (VTT plan step V4), pure part: no Foundry globals, so the harness tests it with a fake service.
//
// A GM pastes the link key the bot made (`TGK-` + 26 base32 characters) into the General tab. The key stays in that browser (a client
// setting, per world). Two strengths come from it, exactly as the bot's vtt_links_repo and the translator service's module_api:
//   the GM key  = the key, normalized (whitespace stripped at the ends, upper-cased) -- only this may ask /module/status;
//   the table key = hash1 = sha256 hex of the normalized key's UTF-8 -- written to a world setting so players' clients can translate.
//
// POST <service>/module/status {key, world_id}
//   200 {linked: true, world_changed, premium: {character_builder, item_builder, npc_builder}}
//   404 {linked: false}                       unknown or revoked key
//   429 too many failed keys from this IP;  503 the link can't be checked (or isn't configured);  anything else = can't reach.
//
// The last answer is cached; when the service can't be reached the module trusts it for LINK_TRUST_MS (3 days, owner answer 10).

import {LINK_TRUST_MS, TRANSLATOR_SERVICE_URL} from "../constants.mjs";

export const KEY_PREFIX = "TGK-";
export const KEY_RE = /^TGK-[A-Z2-7]{26}$/;
export const PREMIUM_FEATURES = Object.freeze(["character_builder", "item_builder", "npc_builder"]);
/** What a tool may declare in registerTool({needs}). Linking is free; the rest are premium. */
export const NEEDS = Object.freeze(["link", ...PREMIUM_FEATURES]);

// ------------------------------------------------------------------------------------------------------------------------- keys
export function normalizeKey(raw) {
  return String(raw ?? "").trim().toUpperCase();
}

export function isValidKey(raw) {
  return KEY_RE.test(normalizeKey(raw));
}

/** "TGK-••••WXYZ": enough to tell keys apart, never the key. */
export function maskKey(raw) {
  const k = normalizeKey(raw);
  return k ? `${KEY_PREFIX}\u2022\u2022\u2022\u2022${k.slice(-4)}` : "";
}

// SHA-256 without crypto.subtle, for worlds served over plain http (crypto.subtle exists only in secure contexts: https or localhost).
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
  0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
  0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
  0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
  0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

export function sha256HexSync(text) {
  const bytes = new TextEncoder().encode(String(text));
  const bitLen = bytes.length * 8;
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(total - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map(x => x.toString(16).padStart(8, "0")).join("");
}

/** sha256 hex of a string's UTF-8: crypto.subtle when the page has it, else the pure fallback (same answer). */
export async function sha256Hex(text, subtle = globalThis.crypto?.subtle) {
  if (!subtle?.digest) return sha256HexSync(text);
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** The table key (= the service's hash1) for a GM key. */
export function tableKeyFor(key, subtle) {
  return sha256Hex(normalizeKey(key), subtle);
}

// ------------------------------------------------------------------------------------------------------------------------- status
function cleanPremium(value) {
  const out = {};
  if (value && typeof value === "object" && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) out[k] = !!v;
  for (const name of PREMIUM_FEATURES) out[name] = !!out[name];
  return out;
}

/**
 * Ask the service. Resolves (never rejects) to one result:
 *   {kind: "linked", premium, worldChanged, at} | {kind: "not_linked", reason, at}
 *   {kind: "busy", status: 429, at} | {kind: "unreachable", status|null, at}
 */
export async function requestStatus({key, worldId, fetchFn = globalThis.fetch, baseUrl = TRANSLATOR_SERVICE_URL, timeoutMs = 8000,
  now = () => Date.now()}) {
  const at = now();
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(`${String(baseUrl).replace(/\/+$/, "")}/module/status`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({key: normalizeKey(key), world_id: String(worldId)}),
      signal: ctrl?.signal,
    });
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    if (res.status === 404) return {kind: "not_linked", reason: null, at};
    if (res.status === 429) return {kind: "busy", status: 429, at};
    if (res.ok && body?.linked === true) {
      return {kind: "linked", premium: cleanPremium(body.premium), worldChanged: body.world_changed === true, at};
    }
    if (res.ok && body?.linked === false) return {kind: "not_linked", reason: typeof body.reason === "string" ? body.reason : null, at};
    return {kind: "unreachable", status: res.status ?? null, at};
  } catch {
    return {kind: "unreachable", status: null, at};
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True for a result that is an answer from the service (replaces the cached answer); busy / unreachable keep the old one. */
export function isAnswer(result) {
  return result?.kind === "linked" || result?.kind === "not_linked";
}

/**
 * The client cache after a result. Cache shape: {tableKey, answer: {linked, premium, worldChanged, reason} | null, checkedAt, lastTry:
 * {kind, status, at}}. A cache for another key starts over (a new key never borrows the old key's answer).
 */
export function applyResult(cache, result, tableKey) {
  const base = cache?.tableKey === tableKey ? {...cache} : {tableKey, answer: null, checkedAt: null};
  base.lastTry = {kind: result.kind, status: result.status ?? null, at: result.at};
  if (isAnswer(result)) {
    base.answer = result.kind === "linked"
      ? {linked: true, premium: cleanPremium(result.premium), worldChanged: !!result.worldChanged, reason: null}
      : {linked: false, premium: cleanPremium(null), worldChanged: false, reason: result.reason ?? null};
    base.checkedAt = result.at;
  }
  return base;
}

/** What the gates use: {linked, premium, checkedAt, expired}. Linked only from a linked answer at most LINK_TRUST_MS old. */
export function effectiveLink(cache, now = Date.now(), trustMs = LINK_TRUST_MS) {
  const answer = cache?.answer;
  const premium = cleanPremium(null);
  if (!answer?.linked || !Number.isFinite(cache.checkedAt)) return {linked: false, premium, checkedAt: cache?.checkedAt ?? null, expired: false};
  if (now - cache.checkedAt > trustMs) return {linked: false, premium, checkedAt: cache.checkedAt, expired: true};
  return {linked: true, premium: cleanPremium(answer.premium), checkedAt: cache.checkedAt, expired: false};
}

/** The world setting's view (players and GMs without a key): {tableKey, linked, premium, checkedAt} with the same 3-day rule. */
export function effectiveWorldLink(world, now = Date.now(), trustMs = LINK_TRUST_MS) {
  if (!world?.linked) return {linked: false, premium: cleanPremium(null), checkedAt: world?.checkedAt ?? null, expired: false};
  return effectiveLink({answer: {linked: true, premium: world.premium}, checkedAt: world.checkedAt}, now, trustMs);
}

/** The world setting a GM's client writes: the table key and the last answer (display and gating only; no secret in it). */
export function worldRecord(tableKey, cache, now = Date.now()) {
  const eff = effectiveLink(cache, now);
  return {tableKey, linked: !!cache?.answer?.linked, premium: eff.linked ? eff.premium : cleanPremium(null),
    checkedAt: cache?.answer ? cache.checkedAt : null};
}

/**
 * The General tab's status, for a client with a key: {state, lines: [{key, data}], worldChanged}. state:
 *   checking (no answer, no try yet) | not_linked | linked | premium | expired (a linked answer over 3 days old) | unreachable (no answer)
 * Extra lines: the last try failed (unreachable / busy) and the world-moved notice.
 */
export function statusLines(cache, now = Date.now(), formatDate = ms => new Date(ms).toLocaleString(), featureLabel = x => x) {
  const lines = [];
  const answer = cache?.answer ?? null;
  const tryKind = cache?.lastTry?.kind ?? null;
  const failed = (tryKind === "unreachable" || tryKind === "busy") && (!answer || cache.lastTry.at >= cache.checkedAt);
  const eff = effectiveLink(cache, now);
  let state;
  if (!answer) state = tryKind ? "unreachable" : "checking";
  else if (!answer.linked) state = "not_linked";
  else if (eff.expired) state = "expired";
  else state = PREMIUM_FEATURES.some(f => eff.premium[f]) ? "premium" : "linked";
  const head = {checking: "Link.State.Checking", unreachable: "Link.State.NoAnswer", not_linked: "Link.State.NotLinked",
    expired: "Link.State.Expired", linked: "Link.State.Linked", premium: "Link.State.Premium"}[state];
  const list = PREMIUM_FEATURES.filter(f => eff.premium[f]).map(featureLabel).join(", ");
  lines.push({key: head, data: state === "premium" ? {list} : undefined});
  if (failed) {
    if (tryKind === "busy") lines.push({key: "Link.Busy"});
    else if (answer && !eff.expired) lines.push({key: "Link.Unreachable", data: {date: formatDate(cache.checkedAt)}});
    else lines.push({key: "Link.UnreachableNoAnswer"});
  }
  const worldChanged = !!(answer?.linked && answer.worldChanged);
  if (worldChanged) lines.push({key: "Link.Moved"});
  return {state, lines, worldChanged};
}

// ------------------------------------------------------------------------------------------------------------------------- gating
/** null when the tool may be used; else {reason: i18n key}. `link` = effectiveLink(...) / effectiveWorldLink(...). */
export function gateFor(needs, link) {
  if (!needs) return null;
  if (!link?.linked) return {reason: "Link.Needs.Link"};
  if (needs === "link") return null;
  return link.premium?.[needs] ? null : {reason: "Link.Needs.Premium"};
}
