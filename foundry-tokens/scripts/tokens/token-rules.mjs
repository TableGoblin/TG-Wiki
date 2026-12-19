// Creature tokens: the pure rules -- the options, which images count as a DEFAULT icon (the only art the module ever replaces), and
// the lookup from a creature to Table Goblin's token art. No Foundry globals at import time (the browser harness tests this file).
//
// The data is the site's creature-tokens dataset (names and file names only; the images stay on tablegoblin.com):
//   data.tokens: [[file stem, label, [[creature name, level, system], ...], [creature type, ...], game], ...]
//     General art (no creature match, type "general") has an empty creature list and its game ("pf2e"/"sf2e") as the 5th element.
//   keys.creatures: parallel to each token's creature list -- "<system>:<pack hash>.<id>" of the creature's compendium document, or null
//   images: {path: "creature-tokens/", ext: ".webp"} -- relative to the site root
// Matching: the compendium document first (exact), then the creature's name within the world's game; "Weak " / "Elite " in front of
// a name matches the base creature. Only non-unique creatures are in the list, so a named NPC never gets one by accident.

import {ROLES} from "../constants.mjs";

export const DATASET = "creature-tokens";
export const DEFAULT_FOLDER = "TableGoblinTokens";

export const TOKENS_DEFAULTS = Object.freeze({
  auto: false,               // placing a creature token with a default icon gives it the art (off by default)
  actor: true,               // also give the creature's world actor the art (portrait and prototype token), each only when default
  folder: DEFAULT_FOLDER,    // where downloaded images are saved, in the user Data folder (outside any world)
  role: ROLES.GAMEMASTER,    // the lowest role that may open the token window (a GM always may; only GMs apply art)
});

const ROLE_VALUES = Object.values(ROLES);

/** FNV-1a 32-bit hex of a pack name: the dataset's compendium keys use it. */
export function packHash(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(text ?? ""))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

const bool = (v, d) => (typeof v === "boolean" ? v : d);

/** A clean folder path in the user Data folder: no leading/trailing slashes, no "." or ".." parts, no backslashes. */
export function normalizeFolder(v) {
  const parts = String(v ?? "").replace(/\\/g, "/").split("/").map(p => p.trim()).filter(Boolean);
  if (!parts.length || parts.some(p => p === "." || p === "..")) return DEFAULT_FOLDER;
  return parts.join("/");
}

export function normalizeRole(v) {
  const n = Number(v);
  return ROLE_VALUES.includes(n) ? n : TOKENS_DEFAULTS.role;
}

export function normalizeTokensConfig(c) {
  const s = c && typeof c === "object" ? c : {};
  return {
    auto: bool(s.auto, TOKENS_DEFAULTS.auto),
    actor: bool(s.actor, TOKENS_DEFAULTS.actor),
    folder: normalizeFolder(s.folder),
    role: normalizeRole(s.role),
  };
}

/** May a user of `role` open the token window? A GM always may. */
export function mayOpen(config, role) {
  return Number(role) >= ROLES.GAMEMASTER || Number(role) >= normalizeRole(config?.role);
}
// ---------------------------------------------------------------------------------------------------- default icons

/** Foundry's own placeholder and the Pathfinder / Starfinder systems' default actor and token icons. */
export const CORE_DEFAULTS = Object.freeze(["icons/svg/mystery-man.svg"]);
const SYSTEM_DEFAULT = /^systems\/(?:pf2e|sf2e)\/icons\/default-icons\/[\w-]+\.(?:svg|webp|png)$/i;

/** A path as stored in a document, for comparing: no origin, no leading slash, no query, URL-decoded. */
export function cleanPath(src) {
  let s = String(src ?? "").trim();
  s = s.replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/+/, "").split(/[?#]/)[0];
  try { s = decodeURIComponent(s); } catch { /* keep it as it is */ }
  return s;
}

/** Is this image a default icon (nothing a GM or an art module chose)? Empty counts as default. `extra`: more default paths seen at
 *  runtime (CONST.DEFAULT_TOKEN, the system's getDefaultArtwork). Anything else -- including any art module's image -- is not. */
export function isDefaultArt(src, extra = []) {
  const p = cleanPath(src);
  if (!p) return true;
  if (CORE_DEFAULTS.includes(p) || SYSTEM_DEFAULT.test(p)) return true;
  return extra.some(x => x && cleanPath(x) === p);
}

// ---------------------------------------------------------------------------------------------------- names and keys

/** "Elite Red Dragon (Adult)" -> "red dragon adult"; "Weak Will-o'-Wisp" -> "will o wisp". */
export function normName(name) {
  let s = String(name ?? "").trim().replace(/^(?:weak|elite)\s+/i, "");
  s = s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ");
  return s.trim().replace(/\s+/g, " ");
}

/** "Compendium.<package>.<pack>.Actor.<id>" -> "<package>:<pack hash>.<id>" (the dataset's key), else null. */
export function sourceKey(source) {
  const m = /^Compendium\.([^.]+)\.([^.]+)\.Actor\.([^.]+)$/.exec(String(source ?? ""));
  return m ? `${m[1]}:${packHash(m[2])}.${m[3]}` : null;
}

/** An alternate drawing ("goblin_warrior-ROG") loses to the main one for the same creature. */
const isAlt = stem => /-ROG$/.test(stem);

const indexes = new WeakMap();

/**
 * {tokens: [{stem, label, creatures: [{name, level, system}], types: [creature type trait]}], byKey: Map(key -> stem), byName: Map("<system>|<name>" -> stem),
 *  images: {path, ext}} for a creature-tokens dataset (cached per dataset object).
 */
export function tokenIndex(ds) {
  if (!ds || typeof ds !== "object") return null;
  if (indexes.has(ds)) return indexes.get(ds);
  const rows = Array.isArray(ds.data?.tokens) ? ds.data.tokens : [];
  const keys = Array.isArray(ds.keys?.creatures) ? ds.keys.creatures : [];
  const byKey = new Map();
  const byName = new Map();
  const tokens = [];
  // Several drawings can fit one creature: the one named after it wins, then a main drawing over an alternate, then the first.
  const rank = (stem, name) => (normName(stem.replace(/-ROG$/, "").replace(/_/g, " ")) === normName(name) ? 2 : 0) + (isAlt(stem) ? 0 : 1);
  const claim = (map, k, stem, name) => {
    const have = map.get(k);
    if (!have || rank(stem, name) > rank(have, name)) map.set(k, stem);
  };
  rows.forEach((row, i) => {
    const [stem, label, list, types, game] = Array.isArray(row) ? row : [];
    if (typeof stem !== "string" || !stem) return;
    const creatures = (Array.isArray(list) ? list : []).map(([name, level, system]) => ({name: String(name), level: Number(level), system}));
    const tok = {stem, label: String(label ?? stem), creatures, types: (Array.isArray(types) ? types : []).map(String)};
    if (!creatures.length) {                       // general art: never matched to a creature, only picked by hand in the gallery
      tok.general = true;
      tok.game = game === "sf2e" ? "sf2e" : "pf2e";
      if (!tok.types.includes(GENERAL)) tok.types.push(GENERAL);
    }
    tokens.push(tok);
    creatures.forEach((c, j) => {
      claim(byName, `${c.system}|${normName(c.name)}`, stem, c.name);
      const k = keys[i]?.[j];
      if (typeof k === "string" && k) claim(byKey, k, stem, c.name);
    });
  });
  const images = {path: String(ds.images?.path ?? "creature-tokens/"), ext: String(ds.images?.ext ?? ".webp")};
  const out = {tokens, byKey, byName, images, byStem: new Map(tokens.map(x => [x.stem, x]))};
  indexes.set(ds, out);
  return out;
}

/**
 * The token art for a creature, or null. who: {name, sources: [compendium source strings], system}. The compendium document wins;
 * then the name within the world's game.
 */
export function findToken(index, {name, sources = [], system} = {}) {
  if (!index) return null;
  for (const s of sources) {
    const k = sourceKey(s);
    if (k && index.byKey.has(k)) return index.byStem.get(index.byKey.get(k)) ?? null;
  }
  const n = normName(name);
  if (!n || !system) return null;
  const stem = index.byName.get(`${system}|${n}`);
  return stem ? index.byStem.get(stem) ?? null : null;
}

/** The image's file name ("goblin_warrior.webp"). */
export function fileName(index, stem) {
  return `${stem}${index?.images?.ext ?? ".webp"}`;
}

/** The site root for an API base ("https://tablegoblin.com/api/v1/" -> "https://tablegoblin.com/"). */
export function siteRoot(apiBase) {
  try { return new URL("../../", new URL(apiBase)).href; } catch { return "https://tablegoblin.com/"; }
}

/** The image on the site. */
export function remoteUrl(index, stem, apiBase) {
  return siteRoot(apiBase) + (index?.images?.path ?? "creature-tokens/") + fileName(index, stem);
}

/** The type of general art (tokens with no creature match), last in the window like on the site. */
export const GENERAL = "general";

/** The creature types the window offers, in the site catalog's order. */
export const TOKEN_TYPES = Object.freeze(["aberration", "animal", "astral", "beast", "celestial", "construct", "dragon", "dream", "elemental",
  "ethereal", "fey", "fiend", "fungus", "giant", "humanoid", "monitor", "ooze", "plant", "spirit", "time", "undead", GENERAL]);

/** Whether a token belongs to a game (null = any): a creature in it, or general art drawn for it. */
function inGame(tok, system) {
  if (!system) return true;
  return tok.general ? tok.game === system : tok.creatures.some(c => c.system === system);
}

/** {type: number of tokens} among the tokens with a creature in `system` (all games when null). */
export function typeCounts(index, system = null) {
  const out = {};
  for (const tok of index?.tokens ?? []) {
    if (!inGame(tok, system)) continue;
    for (const ty of tok.types ?? []) out[ty] = (out[ty] ?? 0) + 1;
  }
  return out;
}

/** The gallery's filter: text (label or creature name), game, level range, creature types (any of them; none picked = all).
 *  General art has no level, so a level filter hides it (as on the site). */
export function filterTokens(index, {text = "", system = null, min = null, max = null, types = []} = {}) {
  if (!index) return [];
  const want = Array.isArray(types) ? types : [];
  const q = normName(text);
  const lo = min === null || min === "" || !Number.isFinite(Number(min)) ? -Infinity : Number(min);
  const hi = max === null || max === "" || !Number.isFinite(Number(max)) ? Infinity : Number(max);
  return index.tokens.filter(tok => {
    if (tok.general) {
      if (!inGame(tok, system) || lo !== -Infinity || hi !== Infinity) return false;
      if (want.length && !want.includes(GENERAL)) return false;
      return !q || normName(tok.label).includes(q);
    }
    const cs = tok.creatures.filter(c => (!system || c.system === system) && c.level >= lo && c.level <= hi);
    if (!cs.length) return false;
    if (want.length && !want.some(ty => tok.types?.includes(ty))) return false;
    if (!q) return true;
    return normName(tok.label).includes(q) || cs.some(c => normName(c.name).includes(q));
  });
}
