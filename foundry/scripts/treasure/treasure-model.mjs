// Treasure Planner, the pure part (0.5.0): the site's Treasure planner (docs/treasure.html, D1048 / D1053) ported to plain functions.
// A level's treasure for the party from GM Core's Party Treasure by Level (town-loot-<system>.json: treasure.byLevel), each permanent
// and consumable slot rolled on that level's treasure table (PF2e: treasure.tables, as the bot's /tgm treasure) -- or, for Starfinder
// (no treasure tables), a random Starfinder item of the slot's level and kind -- then split across the encounters by value. Items
// carry their row index in the dataset (`idx`) so the Foundry part can hand them out from the system's compendium (the opaque keys).
// No Foundry globals: the browser harness runs all of it.

import TF from "../vendor/treasure-file.mjs";

export const TOOL_ID = "treasure";
export const TRIES = 20;
export const NOTE_MODES = Object.freeze(["gm", "public", "off"]);
export const DEFAULTS = Object.freeze({encounters: 6, uncommon: false, rare: false, note: "gm"});
export const MAX_ENCOUNTERS = 20;
export const MAX_PLAYERS = 10;

const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

/** Settings-tab defaults, cleaned. */
export function normalizeTreasureConfig(c) {
  const src = c && typeof c === "object" ? c : {};
  return {
    encounters: clampInt(src.encounters, 1, MAX_ENCOUNTERS, DEFAULTS.encounters),
    uncommon: src.uncommon === undefined ? DEFAULTS.uncommon : !!src.uncommon,
    rare: src.rare === undefined ? DEFAULTS.rare : !!src.rare,
    note: NOTE_MODES.includes(src.note) ? src.note : DEFAULTS.note,
  };
}

/** The window's inputs, cleaned (level 1-20, players 1-10, encounters 1-20, the two rarity boxes). */
export function normalizeInputs(v, fallback = {}) {
  const src = v && typeof v === "object" ? v : {};
  const f = {level: 1, players: 4, ...DEFAULTS, ...fallback};
  return {
    level: clampInt(src.level ?? f.level, 1, 20, 1),
    players: clampInt(src.players ?? f.players, 1, MAX_PLAYERS, 4),
    encounters: clampInt(src.encounters ?? f.encounters, 1, MAX_ENCOUNTERS, DEFAULTS.encounters),
    uncommon: !!(src.uncommon ?? f.uncommon),
    rare: !!(src.rare ?? f.rare),
  };
}

/** The party's level and size from its members ([{level}]): the rounded average level (1-20) and the count (1-10); null if none. */
export function partyFrom(members) {
  const levels = (members ?? []).map(m => Number(m?.level)).filter(n => Number.isFinite(n));
  if (!levels.length) return null;
  const avg = levels.reduce((s, n) => s + n, 0) / levels.length;
  return {level: clampInt(avg, 1, 20, 1), players: clampInt(levels.length, 1, MAX_PLAYERS, 4)};
}

/** Copper as the site shows it: "125 gp" / "0.5 gp"; Starfinder amounts in credits (Party Treasure x10, 1 credit = 1 sp). */
export function gp(cp, system) {
  const n = Number(cp) || 0;
  if (system === "sf2e") return `${Math.round(n / 10).toLocaleString("en-US")} credits`;
  return `${(Math.round(n) / 100).toLocaleString("en-US", {maximumFractionDigits: 2})} gp`;
}

/** Copper as coins for the system's inventory: {gp, sp, cp} (PF2e) or {credits} (Starfinder). */
export function coinsFor(cp, system) {
  const n = Math.max(0, Math.round(Number(cp) || 0));
  if (system === "sf2e") return {credits: Math.round(n / 10)};
  const out = {gp: Math.floor(n / 100), sp: Math.floor((n % 100) / 10), cp: n % 10};
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

/** The byLevel row of the dataset for a level, or null. */
export function levelRow(data, level) {
  return data?.treasure?.byLevel?.[String(level)] ?? null;
}

/** GM Core's coin for the level and party size (the bot's currency_for_level, D438): items don't change with party size. */
export function currency(data, level, players) {
  const row = levelRow(data, level);
  if (!row) return 0;
  return Math.max(1, row.currency + (players - 4) * row.per_extra_pc);
}

/** The level's budget: the items it calls for and the coin, in copper. */
export function budget(data, level, players) {
  const row = levelRow(data, level);
  if (!row) return null;
  const count = kind => Object.values(row[kind] ?? {}).reduce((s, n) => s + n, 0);
  return {level, players, permanent: count("permanent"), consumable: count("consumable"), coin: currency(data, level, players) * 100,
    total: row.total * 100};
}

const allowedRarity = (rarity, opts) => rarity === "common" || (rarity === "uncommon" && !!opts.uncommon) || (rarity === "rare" && !!opts.rare);

const medians = new WeakMap();
/** A rune or material result ("Magic Armor (+1)") names no single item: valued at its table's median price, as a guide. */
export function typicalPrice(data, key) {
  let cache = medians.get(data);
  if (!cache) medians.set(data, (cache = {}));
  if (cache[key] != null) return cache[key];
  const items = data.items ?? [];
  const prices = (data.treasure?.tables?.[key]?.results ?? []).filter(r => r[3] >= 0).map(r => items[r[3]]?.[2] ?? 0)
    .sort((a, b) => a - b);
  return (cache[key] = prices.length ? prices[Math.floor(prices.length / 2)] : 0);
}

function rollOnce(table, rng) {
  const roll = 1 + Math.floor(rng() * table.faces);
  let hit = table.results.find(r => r[0] <= roll && roll <= r[1]);
  if (!hit) {
    hit = table.results.reduce((best, r) => {
      const d = Math.min(Math.abs(r[0] - roll), Math.abs(r[1] - roll));
      return !best || d < best[0] ? [d, r] : best;
    }, null)[1];
  }
  return hit;
}

/** Is a dataset row a consumable (the site's test: the consumable flag, or the consumable / ammunition category)? */
export function isConsumableRow(it) {
  return it[6] === 1 || it[3] === "consumable" || it[3] === "ammo";
}

/** A Starfinder slot: a random Starfinder item of the slot's level and kind, stepping down a level when none is allowed (D1053). */
export function rollSfItem(data, level, kind, opts = {}, rng = Math.random) {
  const items = data.items ?? [];
  for (let lvl = level; lvl >= 0; lvl--) {
    const pool = [];
    items.forEach((it, i) => {
      if (it[1] === lvl && it[2] > 0 && allowedRarity(it[4], opts) && (kind === "consumable") === isConsumableRow(it)) pool.push(i);
    });
    if (pool.length) {
      const i = pool[Math.floor(rng() * pool.length)];
      const it = items[i];
      return {name: it[0], level: it[1], price: it[2], estimate: false, rarity: it[4], kind, table: level, sys: "sf2e", idx: i};
    }
  }
  return null;
}

/** One slot of a level and kind: the level's treasure table (PF2e), rerolling a rarity that isn't allowed up to 20 times. */
export function rollItem(data, system, level, kind, opts = {}, rng = Math.random) {
  if (system === "sf2e") return rollSfItem(data, level, kind, opts, rng);
  const key = `${level}-${kind}`;
  const table = data.treasure?.tables?.[key];
  if (!table) return null;
  const items = data.items ?? [];
  for (let i = 0; i < TRIES; i++) {
    const r = rollOnce(table, rng);
    const it = r[3] >= 0 ? items[r[3]] : null;
    if (!it || allowedRarity(it[4], opts)) {
      return it
        ? {name: it[0], level: it[1], price: it[2], estimate: false, rarity: it[4], kind, table: level, idx: r[3]}
        : {name: r[2], level, price: typicalPrice(data, key), estimate: true, rarity: "", kind, table: level, idx: -1};
    }
  }
  return null;
}

/** The split, balanced by value (the site's): biggest item first to the encounter worth least, then coin water-filled into the
 *  lowest encounters, rounded to whole gold (the spare copper to the first). */
export function split(items, coinCp, n) {
  const enc = [];
  for (let i = 0; i < n; i++) enc.push({items: [], coin: 0, value: 0});
  items.slice().sort((a, b) => b.price - a.price).forEach(it => {
    const low = enc.reduce((m, e) => (e.value < m.value ? e : m), enc[0]);
    low.items.push(it);
    low.value += it.price;
  });
  let left = coinCp;
  const order = enc.slice().sort((a, b) => a.value - b.value);
  for (let k = 0; k < order.length && left > 0; k++) {
    const next = k + 1 < order.length ? order[k + 1].value : Infinity;
    const group = order.slice(0, k + 1);
    const need = (next - group[group.length - 1].value) * group.length;
    if (next === Infinity || need >= left) {
      const each = Math.floor(left / group.length);
      const extra = left - each * group.length;
      group.forEach((e, j) => {
        const add = each + (j < extra ? 1 : 0);
        e.coin += add;
        e.value += add;
      });
      left = 0;
    } else {
      group.forEach(e => {
        const add = next - e.value;
        e.coin += add;
        e.value += add;
      });
      left -= need;
    }
  }
  let spare = 0;
  enc.forEach(e => {
    const whole = Math.floor(e.coin / 100) * 100;
    spare += e.coin - whole;
    e.value -= e.coin - whole;
    e.coin = whole;
  });
  enc[0].coin += spare;
  enc[0].value += spare;
  return enc;
}

/** Roll a level's treasure and split it: the plan (with a name, list ids and labels, as the site's file wants). */
export function rollPlan(data, system, inputs, rng = Math.random) {
  const o = normalizeInputs(inputs);
  const row = levelRow(data, o.level);
  if (!row) return null;
  const items = [];
  for (const kind of ["permanent", "consumable"]) {
    Object.keys(row[kind] ?? {}).map(Number).sort((a, b) => b - a).forEach(lvl => {
      for (let c = 0; c < row[kind][lvl]; c++) {
        const it = rollItem(data, system, lvl, kind, o, rng);
        if (it) items.push(it);
      }
    });
  }
  const coin = currency(data, o.level, o.players) * 100;
  return TF.ensure({level: o.level, players: o.players, total: row.total, coin, system, encounters: split(items, coin, o.encounters)});
}

/** Roll one item again (not on a given list): the same table level and kind. Returns the new item or null. */
export function rerollItem(plan, listIndex, itemIndex, data, system, opts = {}, rng = Math.random) {
  const enc = plan?.encounters?.[listIndex];
  const old = enc?.items?.[itemIndex];
  if (!old || enc.given) return null;
  const fresh = rollItem(data, system, old.table ?? old.level, old.kind, opts, rng);
  if (!fresh) return null;
  enc.items[itemIndex] = fresh;
  enc.value += fresh.price - old.price;
  return fresh;
}

/** Split again into n encounters: given lists stay as they are and out of the split; the rest keep their ids and labels by position. */
export function resplitPlan(plan, n) {
  return TF.resplit(plan, clampInt(n, 1, MAX_ENCOUNTERS, 1), split);
}

/** A new party size: coin changes with it (items don't), never below what given lists already paid; then split again. */
export function resizeParty(plan, data, players) {
  plan.players = clampInt(players, 1, MAX_PLAYERS, 4);
  const given = plan.encounters.filter(e => e.given).reduce((s, e) => s + e.coin, 0);
  plan.coin = Math.max(given, currency(data, plan.level, plan.players) * 100);
  return resplitPlan(plan, plan.encounters.length);
}

/** Totals for the plan's head: item count and value, coin, how many lists were given and what they were worth. */
export function planTotals(plan) {
  let itemsValue = 0;
  let count = 0;
  let givenValue = 0;
  let givenLists = 0;
  for (const e of plan?.encounters ?? []) {
    for (const it of e.items) {
      itemsValue += it.price;
      count++;
    }
    if (e.given) {
      givenLists++;
      givenValue += e.value;
    }
  }
  return {count, itemsValue, coin: plan?.coin ?? 0, lists: plan?.encounters?.length ?? 0, givenLists, givenValue,
    value: itemsValue + (plan?.coin ?? 0)};
}

/** The dataset's name -> row lookup (lowercase), for a plan file read back: {price, rarity, sys, idx}. */
export function nameIndex(data, system) {
  const out = new Map();
  (data.items ?? []).forEach((it, i) => {
    const k = String(it[0]).toLowerCase();
    if (!out.has(k)) out.set(k, {price: it[2], rarity: it[4], sys: system === "sf2e" ? "sf2e" : undefined, idx: i});
  });
  return out;
}

/** A Table Goblin treasure file (the site's or the bot's export) read into a plan for this world's system; items get their `idx`. */
export function planFromFile(raw, data, system) {
  const names = nameIndex(data, system);
  const priceOf = name => names.get(String(name).toLowerCase()) ?? null;
  const got = TF.fromFile(raw, priceOf);
  const plan = got.plan;
  plan.system = system;
  plan.total = levelRow(data, plan.level)?.total ?? 0;
  for (const e of plan.encounters) {
    for (const it of e.items) {
      const known = it.estimate ? null : priceOf(it.name);
      it.idx = known ? known.idx : -1;
    }
  }
  return plan;
}

/** The plan as the site's file (format tablegoblin-treasure), and its file name. */
export function planToFile(plan, system) {
  return {data: TF.toFile(plan, [system]), name: TF.fileName(plan)};
}

/** The plan as plain text (the site's Copy as text). */
export function planText(plan, system, L) {
  if (!plan) return "";
  const out = [`${plan.name}: ${L.level} ${plan.level}, ${plan.players} ${L.players}, ${plan.encounters.length} ${L.encounters}`, ""];
  plan.encounters.forEach((e, i) => {
    out.push(`${e.label || `${L.encounter} ${i + 1}`} (${L.about} ${gp(e.value, system)})${e.given ? ` -- ${L.given}` : ""}`);
    for (const it of e.items) {
      out.push(`  - ${it.name} (${it.kind === "consumable" ? L.consumable : L.permanent}, ${L.level} ${it.level}, ${it.estimate ? `${L.about} ` : ""}`
        + `${gp(it.price, system)})${it.rarity && it.rarity !== "common" ? ` [${it.rarity}]` : ""}`);
    }
    out.push(`  - ${L.coin}: ${gp(e.coin, system)}`, "");
  });
  return out.join("\n");
}

/** Clean a stored plan list (world setting): keeps only plans with a level and encounters, one per level. */
export function normalizePlans(raw) {
  const src = raw && typeof raw === "object" && raw.plans && typeof raw.plans === "object" ? raw.plans : {};
  const plans = {};
  for (const [k, p] of Object.entries(src)) {
    if (!p || typeof p !== "object" || !Array.isArray(p.encounters)) continue;
    const level = clampInt(p.level ?? k, 1, 20, null);
    if (level === null) continue;
    TF.ensure(p);
    p.level = level;
    plans[String(level)] = p;
  }
  return {plans};
}

export {TF};
