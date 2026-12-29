// The chat language tag (VTT plan step V5), pure part: no Foundry globals, so the harness tests it with a fake service.
//
// A typist writes `Ready your axes! | dwarven` (also `| lang dwarven`, `| language: dwarven`) -- the Discord bot's tag forms
// (language_tag.py). The tag is the LAST thing in the line. The short form `| elven` counts only for a name that is a language; the
// long form `| lang xyz` with an unknown name is refused. `| common` posts the line in plain English.
//
// Languages come from the translator service (GET /languages -> {languages: [{id, name, setting, description, typed_as}], disclaimer}),
// never from the bot. Each is one of Table Goblin's own languages: `name` is our name for it (Eliren, Sloggak ...); `typed_as` (generic
// names) is empty while the service's built-in-names switch is off (owner 2026-12-28: "Keep them off").
//
// Owner 2026-12-28 -- aliases: the GM gives any of our languages aliases, the names their game uses (goblin, tengu), on the Languages tab
// (a world setting: {service id: [alias, ...]}). A TYPED tag takes our name or a GM alias only (and Common); a language the translator
// doesn't list keeps the game system's own names, so it is refused as unlisted. An actor's language slugs (`system.details.languages.value`,
// read live from the installed system -- the module ships no list of setting language names) still match by the system's names, the
// service's ids and the bot's legacy aliases, and a GM alias counts there too.
//
// POST <service>/module/translate {key, world_id, language, text, anyway?}   (key = the GM key, else the world's table key)
//   200 {target, translation, pronunciation, pronunciation_approximate, untranslated, mode, missing}
//   404 not linked;  403 / 409 {linked: false, reason} another world (or none yet);  429 busy;  400 unknown language;  413 too long;
//   503 / anything else / no answer = the translator can't be reached.
// The text is sent only while a campaign is linked. Keys are never logged or shown.

import {TRANSLATOR_SERVICE_URL} from "../constants.mjs";

export const MAX_ENGLISH = 1000;                      // the service's MAX_TEXT
export const COMMON_ID = "common";
const COMMON_NAMES = ["common", "taldane", "pact common"];

// The bot's aliases (language_tag.ALIASES): a name a player may type -> the language it means. Legacy names stay readable.
export const ALIASES = Object.freeze({
  "dwarvish": "dwarven", "elvish": "elven", "elf": "elven", "dwarf": "dwarven", "giant": "jotun", "undercommon": "sakvroth",
  "sylvan": "fey", "gnome": "gnomish", "orc": "orcish", "kasathan": "kasatha", "terran": "petran", "aquan": "thalassic",
  "auran": "sussuran", "ignan": "pyric", "celestial": "empyrean", "infernal": "diabolic", "abyssal": "chthonian",
  "draconian": "draconic", "halfling's": "halfling",
});

export const ANOTHER_WORLD = "linked to another world";     // module_api.ANOTHER_WORLD
export const NO_WORLD = "not linked to a world yet";         // module_api.NO_WORLD

// ------------------------------------------------------------------------------------------------------------------------- names
export function norm(text) {
  return String(text ?? "").toLowerCase().replace(/\u2019/g, "'").replace(/[_-]/g, " ").split(/\s+/).filter(Boolean).join(" ");
}

/** The GM's aliases, cleaned: {service id: [alias, ...]} -- strings only, trimmed, up to ALIAS_MAX per language, each alias once. Pure. */
export const ALIAS_MAX = 10;
export const ALIAS_LEN = 40;
export function cleanAliases(aliases) {
  const out = {};
  if (!aliases || typeof aliases !== "object" || Array.isArray(aliases)) return out;
  const seen = new Set();
  for (const [id, list] of Object.entries(aliases)) {
    if (typeof id !== "string" || !id || !Array.isArray(list)) continue;
    const keep = [];
    for (const a of list) {
      const name = String(typeof a === "string" ? a : "").replace(/\s+/g, " ").trim().slice(0, ALIAS_LEN);
      const k = norm(name);
      if (!name || !/\p{L}/u.test(name) || seen.has(k) || keep.length >= ALIAS_MAX) continue;
      seen.add(k);
      keep.push(name);
    }
    if (keep.length) out[id] = keep;
  }
  return out;
}

/** "goblin, Tengu; tengu" -> ["goblin", "Tengu"] (comma, semicolon or new line; each once). Pure. */
export function splitAliases(text) {
  const out = [];
  const seen = new Set();
  for (const part of String(text ?? "").split(/[,;\n]/)) {
    const name = part.replace(/\s+/g, " ").trim().slice(0, ALIAS_LEN);
    if (name && !seen.has(norm(name))) { seen.add(norm(name)); out.push(name); }
  }
  return out;
}

/**
 * The language table: {lookup, typed, rows}. lookup = Map(norm name -> id) for an actor's slugs (everything); typed = the names a typed
 * tag may use (Common, our names, the GM's aliases, a system-only language's own names). `service` = the translator's list (ids are
 * the service's ids); `systemNames` = {slug: label} from the game system (a slug the service lacks stays, unlisted); `aliases` = the
 * GM's {service id: [alias, ...]}.
 */
export function buildTable(service = [], systemNames = {}, aliases = {}) {
  const lookup = new Map();
  const typed = new Map();
  const rows = new Map();
  const add = (name, id, tag = false) => {
    const k = norm(name);
    if (!k) return;
    if (!lookup.has(k)) lookup.set(k, id);
    if (tag && !typed.has(k)) typed.set(k, id);
  };
  rows.set(COMMON_ID, {id: COMMON_ID, name: "Common", service: false});
  for (const n of COMMON_NAMES) add(n, COMMON_ID, true);
  const offered = new Set((Array.isArray(service) ? service : []).map(r => String(r?.id ?? "").trim()).filter(Boolean));
  // The GM's aliases first: in a tag and on a sheet they mean our language.
  for (const [id, list] of Object.entries(cleanAliases(aliases))) {
    if (!offered.has(id)) continue;
    for (const alias of list) if (norm(alias) !== COMMON_ID) add(alias, id, true);
  }
  for (const row of Array.isArray(service) ? service : []) {
    const id = String(row?.id ?? "").trim();
    if (!id) continue;
    const parts = String(row.name ?? id).split(" / ").map(s => s.trim()).filter(Boolean);
    rows.set(id, {id, name: parts.at(-1) ?? id, service: true, setting: String(row.setting ?? ""),
      description: String(row.description ?? "")});
    for (const p of parts) add(p, id, true);                                          // our name
    for (const p of Array.isArray(row.typed_as) ? row.typed_as : []) add(p, id, true); // built-in names (only while the service sends them)
    add(id, id);
  }
  const table = {lookup, typed, rows};
  for (const [alias, target] of Object.entries(ALIASES)) {
    const id = resolve(table, target);
    if (id) add(alias, id);
  }
  for (const [slug, label] of Object.entries(systemNames ?? {})) {
    const known = resolve(table, slug) ?? resolve(table, label);
    if (known) {                                                                      // one half matched: the other means it too (a sheet)
      add(slug, known);
      add(label, known);
      continue;
    }
    const id = norm(slug).replace(/ /g, "-");
    if (!id) continue;
    rows.set(id, {id, name: String(label || slug), service: false});
    add(slug, id, true);                                                              // a system-only language: typed, then refused as unlisted
    add(label, id, true);
  }
  for (const [alias, target] of Object.entries(ALIASES)) {     // an alias of a system-only language
    const id = resolve(table, target);
    if (id) add(alias, id);
  }
  return table;
}

/** A name or actor language slug -> its id in the table, or null. {typed: true} = from a chat tag: our names and the GM's aliases only. */
export function resolve(table, name, {typed = false} = {}) {
  const k = norm(name);
  if (!k) return null;
  if (typed) return table.typed?.get(k) ?? table.typed?.get(k.replace(/'/g, "")) ?? null;
  const hit = table.lookup.get(k) ?? table.lookup.get(k.replace(/'/g, ""));
  if (hit) return hit;
  const alias = ALIASES[k];
  return alias ? table.lookup.get(norm(alias)) ?? null : null;
}

/** Why `list` can't be the aliases of `id` -- {alias, owner} (owner = the language that has it, or whose name it is) -- or null. Pure. */
export function aliasClash(id, list, aliases, service = []) {
  const others = cleanAliases(aliases);
  for (const alias of list) {
    const k = norm(alias);
    if (k === COMMON_ID) return {alias, owner: "Common"};
    for (const row of Array.isArray(service) ? service : []) {
      if (String(row?.id) === id) continue;
      if (String(row?.name ?? "").split(" / ").some(p => norm(p) === k)) return {alias, owner: String(row.name)};
      if ((others[row?.id] ?? []).some(a => norm(a) === k)) return {alias, owner: String(row.name)};
    }
  }
  return null;
}

export function displayName(table, id) {
  return table.rows.get(id)?.name ?? String(id ?? "").split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** True when the translator service lists the language. */
export function inService(table, id) {
  return !!table.rows.get(id)?.service;
}

// ------------------------------------------------------------------------------------------------------------------------- parsing
export const LANG_TAIL_RE = /\s*\|\s*(?:(?<long>lang(?:uage)?)\b\s*:?\s*)?(?<name>[A-Za-z][A-Za-z' ()-]{0,39}?)\s*$/i;

/**
 * {head, tag} for a line. tag: {language: id} | {common: true} | {unknown: name} | null. A short-form `| word` that names no
 * language leaves the text untouched (tag null, head = the text).
 */
export function splitTail(text, table) {
  const s = String(text ?? "");
  const m = LANG_TAIL_RE.exec(s);
  if (!m) return {head: s, tag: null};
  const raw = m.groups.name.trim();
  const id = resolve(table, raw, {typed: true});
  const head = s.slice(0, m.index);
  if (id === COMMON_ID) return {head, tag: {common: true}};
  if (id) return {head, tag: {language: id}};
  if (m.groups.long) return {head, tag: {unknown: raw}};
  return {head: s, tag: null};
}

/** True when the line ends with something shaped like a tag (`| word`), known or not. Cheap: no table. */
export function looksTagged(text) {
  return LANG_TAIL_RE.test(String(text ?? ""));
}

/**
 * The chat box's line as plain text. VTT v14's chat box is a rich-text editor, so the hook gets HTML ("<p>Hi | goblin</p>"); older
 * versions give the typed text. Paragraphs and <br> become line breaks, the common entities are decoded, and any other markup (bold,
 * links) is kept as typed. A line that isn't wrapped in <p> is returned unchanged.
 */
export function plainChat(message) {
  const s = String(message ?? "");
  if (!/^\s*<p[\s>]/i.test(s)) return s;
  return s.trim()
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
    .replace(/^<p[^>]*>/i, "")
    .replace(/<\/p>$/i, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** A chat line the hook may take: plain text, or `/ic text`. {prefix, body} or null for any other chat command. */
export function chatBody(message) {
  const s = String(message ?? "");
  const trimmed = s.trimStart();
  if (!trimmed.startsWith("/")) return {prefix: "", body: s};
  const m = /^\/ic\s+/i.exec(trimmed);
  return m ? {prefix: m[0], body: trimmed.slice(m[0].length)} : null;
}

// ------------------------------------------------------------------------------------------------------------------------- who knows it
/** The actor's language slugs (PF2e / SF2e: system.details.languages.value). */
export function actorLanguages(actor) {
  const value = actor?.system?.details?.languages?.value;
  if (Array.isArray(value)) return value.map(String);
  if (value instanceof Set) return [...value].map(String);
  return [];
}

export function knows(table, actor, id) {
  if (!actor || !id) return false;
  return actorLanguages(actor).some(slug => resolve(table, slug) === id);
}

/** The user owns the actor (OWNER): Foundry's testUserPermission when present, else the ownership map. */
export function owns(actor, user) {
  if (!actor || !user) return false;
  if (typeof actor.testUserPermission === "function") return !!actor.testUserPermission(user, "OWNER");
  const own = actor.ownership ?? {};
  return (own[user.id] ?? own.default ?? 0) >= 3;
}

/**
 * Who reads the English: every GM, and each player who owns a character (type "character") that knows the language. Each user once
 * (the speaker too, if they qualify). Ids in the users' order.
 */
export function readerIds({table, users = [], actors = [], id}) {
  const out = [];
  const pcs = [...actors].filter(a => a?.type === "character" && knows(table, a, id));
  for (const u of users) {
    if (!u?.id || out.includes(u.id)) continue;
    if (u.isGM || pcs.some(a => owns(a, u))) out.push(u.id);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------------------- segments
// Kept exactly as typed (never sent): URLs, *stage directions* / _stage directions_, `code`, @Links[...]{...}, [[inline rolls]],
// HTML tags.
export const PROTECTED_RE = /https?:\/\/\S+|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*|(?<![\p{L}\p{N}_])_[^_\n]+_(?![\p{L}\p{N}_])|`[^`\n]+`|@\w+\[[^\]\n]*\](?:\{[^}\n]*\})?|\[\[[^\]\n]*\]\]|<[^>\n]+>/gu;

/** [{speech: bool, text}] in order. */
export function segments(text) {
  const out = [];
  const s = String(text ?? "");
  let pos = 0;
  for (const m of s.matchAll(PROTECTED_RE)) {
    if (m.index > pos) out.push({speech: true, text: s.slice(pos, m.index)});
    out.push({speech: false, text: m[0]});
    pos = m.index + m[0].length;
  }
  if (pos < s.length) out.push({speech: true, text: s.slice(pos)});
  return out;
}

/** [lead, core, trail]: the lead runs to the first letter or digit, the trail is the trailing whitespace. */
export function edges(chunk) {
  const start = chunk.search(/[\p{L}\p{N}]/u);
  if (start < 0) return [chunk, "", ""];
  const core = chunk.slice(start).trimEnd();
  return [chunk.slice(0, start), core, chunk.slice(start + core.length)];
}

// ------------------------------------------------------------------------------------------------------------------------- the service
async function postJson(url, body, fetchFn, timeoutMs) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(url, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
      signal: ctrl?.signal});
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    return {status: res.status, ok: res.ok, body: json};
  } catch {
    return {status: null, ok: false, body: null};
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** GET /languages -> {languages: [{id, name, setting, description, typed_as}], disclaimer}, or null when it can't be read. */
export async function fetchLanguageInfo({fetchFn = globalThis.fetch, baseUrl = TRANSLATOR_SERVICE_URL, timeoutMs = 8000} = {}) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(`${String(baseUrl).replace(/\/+$/, "")}/languages`, {method: "GET", signal: ctrl?.signal});
    if (!res.ok) return null;
    const body = await res.json();
    if (!Array.isArray(body?.languages)) return null;
    return {languages: body.languages.filter(r => r && typeof r.id === "string"),
      disclaimer: typeof body.disclaimer === "string" ? body.disclaimer : ""};
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** GET /languages -> the list ([{id, name, setting, ...}]), or null when it can't be read. */
export async function fetchLanguages(opts = {}) {
  return (await fetchLanguageInfo(opts))?.languages ?? null;
}

/** One /module/translate call. {kind: "ok", result} | {kind: error kind}. Error kinds match REFUSALS. */
export async function requestTranslate({key, worldId, language, text, anyway = false, fetchFn = globalThis.fetch,
  baseUrl = TRANSLATOR_SERVICE_URL, timeoutMs = 15000}) {
  const body = {key: String(key ?? "").trim(), world_id: String(worldId ?? ""), language, text};
  if (anyway) body.anyway = true;
  const res = await postJson(`${String(baseUrl).replace(/\/+$/, "")}/module/translate`, body, fetchFn, timeoutMs);
  if (res.ok && typeof res.body?.translation === "string") return {kind: "ok", result: res.body};
  if (res.status === 404) return {kind: "not_linked"};
  if (res.status === 403 || res.status === 409) return {kind: res.body?.reason === NO_WORLD ? "no_world" : "other_world"};
  if (res.status === 429) return {kind: "busy"};
  if (res.status === 400 && /unknown language/i.test(String(res.body?.error ?? ""))) return {kind: "unknown_language"};
  if (res.status === 413) return {kind: "too_long"};
  return {kind: "unreachable"};
}

/**
 * The whole line: each speech segment translated (protected parts kept), one call per segment, in order. Resolves to
 * {kind: "ok", html, said, approximate, missing} (html = the public line, speech escaped; said = the pronunciation) or the first
 * error {kind}. No speech at all -> {kind: "empty"}.
 */
export async function translateLine({text, language, key, worldId, anyway = false, fetchFn, baseUrl}) {
  const shown = [];
  const said = [];
  const missing = [];
  let approximate = false;
  let spoke = false;
  for (const seg of segments(text)) {
    const [lead, core, trail] = seg.speech ? edges(seg.text) : ["", seg.text, ""];
    if (!seg.speech || !/[\p{L}\p{N}]/u.test(core)) {
      shown.push(seg.speech ? escapeHtml(seg.text) : seg.text);
      said.push(seg.text);
      continue;
    }
    spoke = true;
    const out = await requestTranslate({key, worldId, language, text: core, anyway, fetchFn, baseUrl});
    if (out.kind !== "ok") return {kind: out.kind};
    const r = out.result;
    shown.push(escapeHtml(lead + r.translation + trail));
    said.push(lead + String(r.pronunciation ?? "") + trail);
    if (r.pronunciation_approximate) approximate = true;
    for (const w of r.missing ?? r.untranslated ?? []) {
      const word = String(w).toLowerCase();
      if (!missing.includes(word)) missing.push(word);
    }
  }
  if (!spoke) return {kind: "empty"};
  return {kind: "ok", html: shown.join("").trim(), said: said.join("").trim(), approximate, missing};
}

// ------------------------------------------------------------------------------------------------------------------------- refusals
/** An error kind -> its i18n key (every one is a single line; the typed text stays in the chat box). */
export const REFUSALS = Object.freeze({
  needs_link: "Lang.NeedsLink",
  not_linked: "Lang.NeedsLink",
  unreachable: "Lang.Unreachable",
  other_world: "Lang.OtherWorld",
  no_world: "Lang.NoWorld",
  busy: "Lang.Busy",
  unknown_language: "Lang.Unknown",
  too_long: "Lang.TooLong",
  no_speaker: "Lang.NoSpeaker",
  not_known: "Lang.NotKnown",
});

export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"})[c]);
}
