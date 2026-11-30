// Monster parts and pocket trinkets -- the pure rules (no Foundry globals, so the browser harness tests them on plain objects).
//
// Both are flavor, never loot: when a creature on the enemy side is defeated in an encounter the GM switched the tool on for, the
// module puts treasure items with NO price on that creature (its token's actor for an unlinked token), so the party can loot them.
//
// Monster parts follow the site's Monster Parts page and the bot's Salvage rule (the dataset "salvage" for Pathfinder, "salvage-sf2e"
// for Starfinder once the site publishes it): a creature row is [name, base, level, rarity, size, pack, traits, dc, loreIndirect,
// loreDirect, [[skill, [word...]]...]]; a part is named after the creature ("Griffon Talon"), has the creature's level, Light Bulk.
// Humanoids and giants never give parts (the data doesn't list them). A creature the data doesn't list (an older creature, a homebrew
// one) is worked out from its own traits, level, Strikes and abilities by the same rule (salvage-rule.mjs, the dataset's `rules`). Pocket trinkets follow the bot's rule (pocket_trinkets.py) and the
// site's draw (vendor/trinket-draw.mjs): a creature with an ancestry trait, or the humanoid trait, and not mindless, carries one
// trinket on a chance roll (the bot's d4: on a 4, so 25% by default; the GM's tab sets the percent), half the time from its ancestry's
// own list when there is one.

import TGTrinketDraw from "../vendor/trinket-draw.mjs";
import {computeCreature, salvageFacts, usableRules} from "./salvage-rule.mjs";

export const PARTS_ID = "monster-parts";
export const TRINKETS_ID = "trinkets";
export const LOOT_TOOLS = Object.freeze([PARTS_ID, TRINKETS_ID]);
export const NOTE_MODES = Object.freeze(["gm", "public", "off"]);
export const PART_MODES = Object.freeze(["all", "one"]);
export const DONE_FLAG = "lootDone";            // combat flag: {combatantId: {"monster-parts": true, trinkets: true}}
export const ITEM_KIND = Object.freeze({[PARTS_ID]: "monster-part", [TRINKETS_ID]: "trinket"});
export const NEVER_PART_TRAITS = Object.freeze(["humanoid", "giant"]);
export const LIGHT_BULK = 0.1;

export const PARTS_DEFAULTS = Object.freeze({
  enabled: true,           // the Combat Tracker shows the encounter toggle (nothing happens until a GM switches an encounter on)
  newEncounters: false,    // owner 2026-11-30: new encounters start with the tool off unless the GM says otherwise
  mode: "all",             // all: every part the creature can give | one: one random part (a success on the salvage check)
  note: "gm",              // the chat note listing what was added: gm (whispered) | public | off
});

export const TRINKETS_DEFAULTS = Object.freeze({
  enabled: true,
  newEncounters: false,
  chance: 25,              // percent: the bot's rule is a d4, carrying one on a 4
  silly: true,             // keep the crude or goofy trinkets (the bot's filter, default include)
  hooks: true,             // keep the trinkets that hint at a story
  note: "gm",
});

const pick = (v, list, d) => (list.includes(v) ? v : d);
const bool = (v, d) => (typeof v === "boolean" ? v : d);

export function normalizePartsConfig(c) {
  const s = c && typeof c === "object" ? c : {};
  return {
    enabled: bool(s.enabled, PARTS_DEFAULTS.enabled),
    newEncounters: bool(s.newEncounters, PARTS_DEFAULTS.newEncounters),
    mode: pick(s.mode, PART_MODES, PARTS_DEFAULTS.mode),
    note: pick(s.note, NOTE_MODES, PARTS_DEFAULTS.note),
  };
}

export function normalizeTrinketsConfig(c) {
  const s = c && typeof c === "object" ? c : {};
  const n = Math.round(Number(s.chance));
  return {
    enabled: bool(s.enabled, TRINKETS_DEFAULTS.enabled),
    newEncounters: bool(s.newEncounters, TRINKETS_DEFAULTS.newEncounters),
    chance: Number.isFinite(n) && s.chance !== "" && s.chance !== null ? Math.min(100, Math.max(0, n)) : TRINKETS_DEFAULTS.chance,
    silly: bool(s.silly, TRINKETS_DEFAULTS.silly),
    hooks: bool(s.hooks, TRINKETS_DEFAULTS.hooks),
    note: pick(s.note, NOTE_MODES, TRINKETS_DEFAULTS.note),
  };
}

/** The site dataset a world's monster parts come from. */
export function partsDatasetName(system) {
  return system === "sf2e" ? "salvage-sf2e" : "salvage";
}

// ---------------------------------------------------------------------------------------------------- the creature's facts

const slug = v => String(v ?? "").trim().toLowerCase().replace(/\s+/g, "-");

/** What the rules read from a PF2e / SF2e actor (a plain object works): name, level, traits, side, source. */
export function actorFacts(actor) {
  const sys = actor?.system ?? {};
  const traits = (Array.isArray(sys.traits?.value) ? sys.traits.value : [...(actor?.traits ?? [])]).map(slug).filter(Boolean);
  const level = Number(actor?.level ?? sys.details?.level?.value ?? 0) || 0;
  const hp = actor?.hitPoints ?? sys.attributes?.hp ?? null;
  const base = actor?.token?.baseActor ?? actor?.baseActor ?? null;
  const sources = [actor?._stats?.compendiumSource, actor?.flags?.core?.sourceId, actor?.sourceId, base?._stats?.compendiumSource,
    base?.flags?.core?.sourceId].filter(s => typeof s === "string" && s);
  return {
    name: String(actor?.name ?? "Creature"),
    baseName: String(base?.name ?? actor?.name ?? "Creature"),
    level,
    traits,
    rarity: slug(sys.traits?.rarity ?? "common") || "common",
    type: actor?.type ?? null,
    alliance: actor?.alliance !== undefined ? actor.alliance : sys.details?.alliance,
    playerOwned: !!actor?.hasPlayerOwner,
    hp: hp ? {value: Number(hp.value), max: Number(hp.max)} : null,
    dead: !!(actor?.statuses?.has?.("dead") || actor?.statuses?.has?.("defeated")),
    sources,
  };
}

/** On the enemy side: an NPC no player owns, in the system's "opposition" alliance (or, without one, on a hostile token). */
export function isEnemy(facts, disposition = null) {
  if (!facts || facts.type !== "npc" || facts.playerOwned) return false;
  if (facts.alliance === "opposition") return true;
  if (facts.alliance === "party" || facts.alliance === null) return false;
  return Number(disposition) === -1;
}

/** Defeated: the tracker's defeated mark, the dead status, or 0 Hit Points. */
export function isDefeated(facts, combatant = null) {
  if (combatant?.isDefeated === true || combatant?.defeated === true) return true;
  if (facts?.dead) return true;
  const hp = facts?.hp;
  return !!hp && Number.isFinite(hp.value) && Number.isFinite(hp.max) && hp.max > 0 && hp.value <= 0;
}

// ---------------------------------------------------------------------------------------------------- monster parts

/** "Manticore 2" -> "Manticore", "Elite Manticore" -> "Manticore", "Goblin Warrior (BB)" -> "Goblin Warrior" (salvage.py base_name). */
export function baseName(name) {
  let s = String(name ?? "").trim();
  s = s.replace(/\s*\([^)]*\)/g, "").replace(/\s+\d+$/, "").replace(/^(elite|weak)\s+/i, "");
  return s.replace(/\s+/g, " ").trim() || "Creature";
}

/** FNV-1a 32-bit over UTF-8, 8 hex digits (the data keys' pack hash). */
export function packHash(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(text ?? ""))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** "Compendium.<package>.<pack>.Actor.<id>" -> "<pack hash>.<id>", else null. */
export function sourceKey(uuid) {
  const m = /^Compendium\.[^.]+\.([^.]+)\.(?:Actor\.)?([A-Za-z0-9]{16})$/.exec(String(uuid ?? ""));
  return m ? `${packHash(m[1])}.${m[2]}` : null;
}

const indexes = new WeakMap();

/** {rows, byKey: Map("<hash>.<id>" -> row index), byName: Map(lower name -> [row index])} for a salvage dataset (cached). */
export function salvageIndex(ds) {
  if (!ds || typeof ds !== "object") return null;
  if (indexes.has(ds)) return indexes.get(ds);
  const data = ds.data ?? ds;
  const rows = Array.isArray(data.creatures) ? data.creatures : [];
  const byKey = new Map();
  (ds.keys?.creatures ?? []).forEach((k, i) => {
    const m = /^[a-z0-9]+:([0-9a-f]{8}\.[A-Za-z0-9]{16})$/.exec(String(k ?? ""));
    if (m && !byKey.has(m[1])) byKey.set(m[1], i);
  });
  const byName = new Map();
  rows.forEach((r, i) => {
    const k = String(r[0]).toLowerCase();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(i);
  });
  const out = {data, rows, byKey, byName};
  indexes.set(ds, out);
  return out;
}

/** The creature's row index: by its compendium source first, else by name (its own, then the base name), the nearest level. */
export function findCreature(index, facts) {
  if (!index) return -1;
  for (const s of facts.sources ?? []) {
    const k = sourceKey(s);
    if (k && index.byKey.has(k)) return index.byKey.get(k);
  }
  for (const name of [facts.name, facts.baseName, baseName(facts.name), baseName(facts.baseName)]) {
    const hits = index.byName.get(String(name).toLowerCase());
    if (!hits?.length) continue;
    return [...hits].sort((a, b) => Math.abs(index.rows[a][2] - facts.level) - Math.abs(index.rows[b][2] - facts.level))[0];
  }
  return -1;
}

/**
 * The base a row's parts join, carrying `own` (the actor's own name, as the installed system calls it) in place of the site's display
 * name (owner 2026-11-30: the site may rename a creature, the module keeps the system's names): "{} of the Frost <name>" keeps its
 * flavor word. Without `own`, the row's base as published.
 */
export function rowBase(row, own = null) {
  const base = String(row?.[1] ?? row?.[0] ?? "");
  if (!own) return base;
  const listed = baseName(row?.[0]);
  return base.endsWith(listed) ? base.slice(0, base.length - listed.length) + own : base.includes("{}") ? `{} of the ${own}` : own;
}

/** A part's name: the row's base with "{}" filled ("Hand of the Sentinel"), else "<base> <word>" (salvage.py part_name_for). */
export function partName(row, word, own = null) {
  const base = rowBase(row, own);
  return base.includes("{}") ? base.replace("{}", word) : `${base} ${word}`;
}

/** Every part the creature can give, once each, in the data's order: [{name, word, skills: [labels]}]. own: the actor's own name. */
export function creatureParts(data, row, own = null) {
  const out = new Map();
  for (const [skill, words] of row?.[10] ?? []) {
    const label = data.skills?.[skill]?.[1] ?? String(skill);
    for (const w of words) {
      const word = data.words?.[w] ?? String(w);
      if (!out.has(word)) out.set(word, {name: partName(row, word, own), word, skills: []});
      if (!out.get(word).skills.includes(label)) out.get(word).skills.push(label);
    }
  }
  return [...out.values()];
}

/** Why a creature gives no parts by the rule (humanoid / giant), or null. */
export function neverParts(facts) {
  return NEVER_PART_TRAITS.find(t => facts.traits.includes(t)) ?? null;
}

/** Parts from a {skill: [word]} map: [{name, word, skills: [labels]}], once each, in the rule's order. */
export function partsFromWords(data, base, bySkill) {
  const labels = new Map((data?.skills ?? []).map(([k, label]) => [k, label]));
  const out = new Map();
  for (const [skill, words] of Object.entries(bySkill ?? {})) {
    const label = labels.get(skill) ?? skill.charAt(0).toUpperCase() + skill.slice(1);
    for (const word of words) {
      if (!out.has(word)) out.set(word, {name: partName([null, base], word), word, skills: []});
      if (!out.get(word).skills.includes(label)) out.get(word).skills.push(label);
    }
  }
  return [...out.values()];
}

/**
 * The parts for a defeated creature: {row, dc, parts: [{name, word, skills}], reason, computed}. A listed creature gives its row; any
 * other is worked out from the actor (opts.actor) by the rule when the dataset carries rules this module can follow. reason: "never"
 * (humanoid / giant), "no-traits" (an unlisted creature with no traits to work from), "no-parts" (the rule gives it nothing),
 * "unlisted" (no row and no rules), or null. mode "one": one random part; "all": every part.
 */
export function partsFor(ds, facts, {mode = "all", rng = Math.random, actor = null, system = null} = {}) {
  if (neverParts(facts)) return {row: null, dc: null, parts: [], reason: "never"};
  const index = salvageIndex(ds);
  const i = findCreature(index, facts);
  let parts;
  let dc;
  let row = null;
  let computed = false;
  if (i >= 0) {
    row = index.rows[i];
    parts = creatureParts(index.data, row, baseName(facts.baseName ?? facts.name));   // the system's own name, not the site's
    dc = row[7];
  } else {
    const rules = usableRules(ds);
    if (!rules || !actor) return {row: null, dc: null, parts: [], reason: "unlisted"};
    if (!facts.traits.length) return {row: null, dc: null, parts: [], reason: "no-traits"};
    const sys = system ?? ds?.system ?? rules.system ?? "pf2e";
    const f = salvageFacts(actor, sys, {name: facts.baseName ?? facts.name, level: facts.level});
    const c = computeCreature(rules, f);
    parts = partsFromWords(index?.data ?? ds?.data, c.base, c.bySkill);
    dc = c.dc;
    computed = true;
    if (!parts.length) return {row: null, dc, parts: [], reason: "no-parts", computed};
  }
  if (mode === "one" && parts.length > 1) parts = [parts[Math.floor(rng() * parts.length)]];
  return {row, dc, parts, reason: parts.length ? null : "unlisted", computed};
}

// ---------------------------------------------------------------------------------------------------- pocket trinkets

/** {trait slug -> the ancestry list's name} from the trinkets dataset's keys (iruxi / lizardfolk, grippli / tripkee ...). */
export function trinketTraitMap(ds) {
  const data = ds?.data ?? ds ?? {};
  const out = new Map();
  (data.ancestries ?? []).forEach(([name], i) => {
    for (const s of ds?.keys?.ancestries?.[i] ?? [slug(name)]) out.set(slug(s), name);
    out.set(slug(name), out.get(slug(name)) ?? name);
  });
  return out;
}

/**
 * Which list a creature draws from: the ancestry's name (an ancestry trait with its own list), "" (the general list: an ancestry with
 * no list of its own, or humanoid with no ancestry), or null (mindless, or neither). ancestryTraits: the system's ancestry trait slugs.
 */
export function trinketPool(facts, traitMap, ancestryTraits = []) {
  const traits = facts.traits;
  if (traits.includes("mindless")) return null;
  for (const t of traits) if (traitMap.has(t)) return traitMap.get(t);
  const known = new Set([...ancestryTraits].map(slug));
  if (traits.some(t => known.has(t))) return "";
  return traits.includes("humanoid") ? "" : null;
}

/** The chance roll: carries one when a d100 (1-100) is at or under the percent. 25% = the bot's d4-on-a-4. */
export function carries(chance, rng = Math.random) {
  return Math.floor(rng() * 100) + 1 <= Math.max(0, Math.min(100, Number(chance) || 0));
}

/** One trinket for the pool ({text, list}) by the site's draw, or null when the filters leave none. */
export function drawTrinket(ds, pool, {silly = true, hooks = true, rng = Math.random} = {}) {
  const data = ds?.data ?? ds;
  return TGTrinketDraw.draw(data, pool || "", {silly, hooks}, rng);
}

/** A short item name for a trinket: its text without the final period; a long one cut at a word, with an ellipsis. */
export function trinketName(text, max = 60) {
  const s = String(text ?? "").trim().replace(/[.!]$/, "");
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > 20 ? cut.slice(0, at) : cut).replace(/[,;:\s]+$/, "")}…`;
}

// ---------------------------------------------------------------------------------------------------- the items

/** Treasure item data with no price (flavor, not loot), flagged as the module's. */
export function treasureData({name, html, level = 0, bulk = 0, moduleId, flags}) {
  return {
    name,
    type: "treasure",
    system: {
      description: {value: html},
      price: {value: {}},
      quantity: 1,
      level: {value: Math.max(0, Number(level) || 0)},
      bulk: {value: bulk},
      traits: {value: [], rarity: "common"},
    },
    flags: {[moduleId]: {...flags, flavor: true}},
  };
}
