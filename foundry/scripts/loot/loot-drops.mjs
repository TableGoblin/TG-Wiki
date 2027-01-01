// Monster parts and pocket trinkets in Foundry (owner 2026-11-30): two per-encounter toggles in the Combat Tracker header (GMs), and,
// in an encounter with a toggle on, flavor treasure items (no price) on each enemy creature when it is defeated -- once per creature
// per encounter. Only the active GM's client acts. The rules are loot-rules.mjs; nothing here invents data.
//
// Signals: the tracker's defeated mark (updateCombatant), the creature's Hit Points or statuses (updateActor; updateToken for an
// unlinked token's delta), and switching a toggle on (a sweep of the encounter's creatures already defeated). Every path ends in
// settleCombatant, which checks the combat's "done" flag and the creature's own items before adding anything.

import {MODULE_ID} from "../constants.mjs";
import {postCard} from "../foundry/docs.mjs";
import {services} from "../services.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import TGRandom from "../vendor/tg-random.mjs";
import {
  DONE_FLAG, ITEM_KIND, LIGHT_BULK, LOOT_TOOLS, PARTS_ID, TRINKETS_ID, actorFacts, carries, drawTrinket, isDefeated, isEnemy,
  normalizePartsConfig, normalizeTrinketsConfig, partsDatasetName, partsFor, treasureData, trinketName, trinketPool, trinketTraitMap,
} from "./loot-rules.mjs";
import {usableRules} from "./salvage-rule.mjs";

/** The Table Goblin ids of an actor's compendium sources, asked of the service (linked or not); none when it can't be reached, and names
 *  decide (as for a creature with no compendium record). */
async function sourceTgIds(sources) {
  try {
    const got = await services.ids.resolve(sources ?? []);
    return [...got.values()].filter(Boolean).map(v => v.tg);
  } catch {
    return [];
  }
}

const ICONS = {[PARTS_ID]: "🦴", [TRINKETS_ID]: "🪙"};
const settling = new Set();                 // "<combat>:<combatant>" being settled on this client
const unavailable = {};                       // the Starfinder parts dataset was missing (asked again after 10 minutes)

export function lootConfig(tool) {
  const c = services.getConfig() ?? {};
  return tool === PARTS_ID ? normalizePartsConfig(c[PARTS_ID]) : normalizeTrinketsConfig(c[TRINKETS_ID]);
}

/** Is the tool switched on for this encounter (and on in the settings)? */
export function encounterOn(combat, tool) {
  return !!lootConfig(tool).enabled && !!(combat?.getFlag?.(MODULE_ID, tool) ?? combat?.flags?.[MODULE_ID]?.[tool]);
}

function actingGM() {
  const gm = game.users?.activeGM;
  return gm ? gm.id === game.user?.id : !!game.user?.isGM;
}

/** A seeded stream per (encounter, creature, tool): the same creature in the same fight always gets the same answer. */
export function rngFor(...parts) {
  const r = new TGRandom(parts.join(":"));
  return () => r.below(1048576) / 1048576;
}

// ---------------------------------------------------------------------------------------------------- data

/** The monster parts dataset for the world's system, or null (Starfinder until the site publishes salvage-sf2e). */
export async function partsData(system = services.system) {
  if (!services.data || !system) return null;
  const name = partsDatasetName(system);
  if (unavailable[name] && Date.now() - unavailable[name] < 600000) return null;
  try {
    const ds = await services.data.get(name);
    if (!ds?.data?.creatures) throw new Error("no creatures");
    return await withRules(ds, name);
  } catch {
    unavailable[name] = Date.now();
    return null;
  }
}

const merged = new WeakMap();

/** A saved copy from before the rule's tables were published borrows them from the module's bundled copy (when that has them). */
async function withRules(ds, name) {
  if (usableRules(ds)) return ds;
  if (merged.has(ds)) return merged.get(ds);
  let out = ds;
  try {
    const rules = usableRules(await services.data.bundled?.(name));
    if (rules) out = {...ds, data: {...ds.data, rules}};
  } catch { /* no bundled copy (Starfinder before it ships): the creatures the data lists only */ }
  merged.set(ds, out);
  return out;
}

export function _resetLootData() {
  for (const k of Object.keys(unavailable)) delete unavailable[k];
}

async function trinketData() {
  return services.data ? services.data.get("trinkets") : null;
}

function systemAncestryTraits() {
  const cfg = globalThis.CONFIG ?? {};
  const out = new Set();
  for (const scope of [cfg[String(services.system ?? "").toUpperCase()], cfg.PF2E]) {
    for (const k of Object.keys(scope?.ancestryTraits ?? {})) out.add(k);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- the items

function hasItemsFrom(actor, tool, combatId) {
  const kind = ITEM_KIND[tool];
  return [...(actor?.items ?? [])].some(i => {
    const f = i.flags?.[MODULE_ID];
    return f?.kind === kind && (!combatId || f.combat === combatId);
  });
}

function partHtml(part, facts, dc) {
  return `<p>${esc(t("Parts.ItemText", {creature: facts.baseName}))}</p>`
    + (part.skills.length && dc ? `<p><em>${esc(t("Parts.ItemSalvage", {skills: part.skills.join(", "), dc}))}</em></p>` : "");
}

/**
 * Monster parts for an actor: {items, reason, unavailable}. opts: {combat, combatant, mode} (mode defaults to the tab's).
 * reason: "never" | "no-traits" | "no-parts" | "unlisted" | null. An unlisted creature is worked out from its own traits (salvage-rule.mjs).
 */
export async function addParts(actor, {combat = null, combatant = null, mode} = {}) {
  const facts = actorFacts(actor);
  const ds = await partsData();
  if (!ds) return {items: [], reason: null, unavailable: true, facts};
  facts.tgIds = await sourceTgIds(facts.sources);
  const cfg = lootConfig(PARTS_ID);
  const rng = rngFor(combat?.id ?? "none", combatant?.id ?? actor?.id ?? "", PARTS_ID, combat ? "" : Date.now());
  const out = partsFor(ds, facts, {mode: mode ?? cfg.mode, rng, actor, system: services.system});
  if (!out.parts.length) return {items: [], reason: out.reason ?? "unlisted", facts};
  const data = out.parts.map(p => treasureData({
    name: p.name, html: partHtml(p, facts, out.dc), level: facts.level, bulk: LIGHT_BULK, moduleId: MODULE_ID,
    flags: {kind: ITEM_KIND[PARTS_ID], combat: combat?.id ?? null, combatant: combatant?.id ?? null, from: facts.name},
  }));
  const items = await actor.createEmbeddedDocuments("Item", data);
  return {items: items ?? [], reason: null, facts};
}

/** A pocket trinket for an actor: {items, reason}. opts: {combat, combatant, useChance (default true)}. reason: "no-pool" | "no-carry". */
export async function addTrinket(actor, {combat = null, combatant = null, useChance = true} = {}) {
  const facts = actorFacts(actor);
  const ds = await trinketData();
  const cfg = lootConfig(TRINKETS_ID);
  const pool = trinketPool(facts, trinketTraitMap(ds), systemAncestryTraits());
  if (pool === null) return {items: [], reason: "no-pool", facts};
  const rng = rngFor(combat?.id ?? "none", combatant?.id ?? actor?.id ?? "", TRINKETS_ID, combat ? "" : Date.now());
  if (useChance && !carries(cfg.chance, rng)) return {items: [], reason: "no-carry", facts};
  const found = drawTrinket(ds, pool, {silly: cfg.silly, hooks: cfg.hooks, rng});
  if (!found) return {items: [], reason: "no-pool", facts};
  const html = `<p>${esc(found.text)}</p><p><em>${esc(t("Trinkets.ItemText"))}</em></p>`;
  const items = await actor.createEmbeddedDocuments("Item", [treasureData({
    name: trinketName(found.text), html, level: 0, bulk: 0, moduleId: MODULE_ID,
    flags: {kind: ITEM_KIND[TRINKETS_ID], combat: combat?.id ?? null, combatant: combatant?.id ?? null, from: facts.name, list: found.list},
  })]);
  return {items: items ?? [], reason: null, facts};
}

// ---------------------------------------------------------------------------------------------------- the chat note

function itemLink(item) {
  const uuid = item?.uuid;
  return uuid ? `@UUID[${uuid}]{${String(item.name).replace(/[{}\]]/g, "")}}` : esc(item?.name ?? "");
}

const NOTE_KEYS = {"unlisted": "Parts.NoteUnlisted", "no-traits": "Parts.NoteNoTraits", "no-parts": "Parts.NoteNoParts"};

/** The note's lines for one creature: [{tool, html}]. */
export function noteLines(results) {
  const lines = [];
  for (const [tool, r] of Object.entries(results)) {
    const who = esc(r.facts?.name ?? "");
    if (r.items?.length) {
      const key = tool === PARTS_ID ? "Parts.NoteAdded" : "Trinkets.NoteAdded";
      lines.push({tool, html: `${ICONS[tool]} ${esc(t(key, {creature: "\u0000"})).replace("\u0000", `<strong>${who}</strong>`)} ${r.items.map(itemLink).join(", ")}`});
    } else if (tool === PARTS_ID && r.unavailable) {
      lines.push({tool, html: `${ICONS[tool]} ${esc(t("Parts.Unavailable"))}`});
    } else if (tool === PARTS_ID && NOTE_KEYS[r.reason]) {
      lines.push({tool, html: `${ICONS[tool]} ${esc(t(NOTE_KEYS[r.reason], {creature: "\u0000"})).replace("\u0000", `<strong>${who}</strong>`)}`});
    }
  }
  return lines;
}

async function postNotes(results) {
  const byMode = new Map();
  for (const line of noteLines(results)) {
    const mode = lootConfig(line.tool).note;
    if (mode === "off") continue;
    if (!byMode.has(mode)) byMode.set(mode, []);
    byMode.get(mode).push(line.html);
  }
  const posted = [];
  for (const [mode, lines] of byMode) {
    posted.push(await postCard({title: t("Loot.NoteTitle"), html: lines.map(l => `<p>${l}</p>`).join(""),
      mode: mode === "public" ? "public" : "whisper", kind: "loot-note"}));
  }
  return posted;
}

// ---------------------------------------------------------------------------------------------------- the encounter

function doneFor(combat, combatantId) {
  return combat?.getFlag?.(MODULE_ID, DONE_FLAG)?.[combatantId] ?? combat?.flags?.[MODULE_ID]?.[DONE_FLAG]?.[combatantId] ?? {};
}

/**
 * Settle one combatant: when it is a defeated enemy in an encounter with a tool on, add that tool's items once. Resolves to
 * {results, notes} or null when nothing was due. Only the active GM's client acts.
 */
export async function settleCombatant(combat, combatant) {
  if (!services.system || !combat || !combatant || !actingGM()) return null;
  const tools = LOOT_TOOLS.filter(tool => encounterOn(combat, tool));
  if (!tools.length) return null;
  const actor = combatant.actor;
  if (!actor) return null;
  const facts = actorFacts(actor);
  if (!isDefeated(facts, combatant) || !isEnemy(facts, combatant.token?.disposition ?? actor.prototypeToken?.disposition)) return null;
  const key = `${combat.id}:${combatant.id}`;
  if (settling.has(key)) return null;
  settling.add(key);
  try {
    const done = doneFor(combat, combatant.id);
    const results = {};
    const marks = {};
    for (const tool of tools) {
      if (done[tool]) continue;
      marks[`flags.${MODULE_ID}.${DONE_FLAG}.${combatant.id}.${tool}`] = true;
      if (hasItemsFrom(actor, tool, combat.id)) continue;            // the creature already carries this encounter's items
      results[tool] = tool === PARTS_ID ? await addParts(actor, {combat, combatant}) : await addTrinket(actor, {combat, combatant});
    }
    if (!Object.keys(marks).length) return null;
    if (results[PARTS_ID]?.unavailable) {                            // say "not available for Starfinder yet" once per encounter
      if (combat.getFlag?.(MODULE_ID, "partsUnavailableNoted")) delete results[PARTS_ID];
      else marks[`flags.${MODULE_ID}.partsUnavailableNoted`] = true;
    }
    await combat.update(marks);
    const notes = await postNotes(results);
    return {results, notes};
  } catch (err) {
    console.error(`${MODULE_ID} | monster parts / trinkets`, err);
    return null;
  } finally {
    settling.delete(key);
  }
}

/** Every defeated enemy already in the encounter (a toggle switched on mid-fight). Runs one creature at a time. */
export async function sweepCombat(combat) {
  const out = [];
  for (const c of combat?.combatants ?? []) {
    const r = await settleCombatant(combat, c);
    if (r) out.push(r);
  }
  return out;
}

function combatsWith(predicate) {
  const out = [];
  for (const combat of game.combats ?? []) {
    if (!LOOT_TOOLS.some(tool => encounterOn(combat, tool))) continue;
    for (const c of combat.combatants ?? []) if (predicate(c)) out.push([combat, c]);
  }
  return out;
}

async function settleMatching(predicate) {
  for (const [combat, c] of combatsWith(predicate)) await settleCombatant(combat, c);
}

/** Switch a tool on or off for an encounter (GMs). Switching on sweeps the creatures already defeated. */
export async function toggleEncounter(combat, tool, on = null) {
  if (!combat || !LOOT_TOOLS.includes(tool) || !game.user?.isGM) return null;
  const next = on ?? !combat.getFlag?.(MODULE_ID, tool);
  await combat.setFlag(MODULE_ID, tool, !!next);
  if (next) await sweepCombat(combat);
  return !!next;
}

/** The Combat Tracker header's toggles (GMs; tools on in the settings). */
export function toggleBarHTML(combat) {
  const buttons = LOOT_TOOLS.filter(tool => lootConfig(tool).enabled).map(tool => {
    const on = !!combat?.getFlag?.(MODULE_ID, tool);
    const label = t(tool === PARTS_ID ? "Parts.Toggle" : "Trinkets.Toggle");
    const tip = t(on ? "Loot.ToggleOn" : "Loot.ToggleOff", {tool: label});
    return `<button type="button" class="tgt-enc-toggle${on ? " active" : ""}" data-tgt-loot="${tool}" aria-pressed="${on}"`
      + ` data-tooltip="${esc(tip)}" title="${esc(tip)}">${ICONS[tool]} ${esc(label)}</button>`;
  });
  return buttons.length ? `<div class="tgt-encounter-toggles">${buttons.join("")}</div>` : "";
}

function onRenderTracker(app, html) {
  if (!services.system || !game.user?.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element;
  if (!root?.querySelector) return;
  root.querySelector(".tgt-encounter-toggles")?.remove();
  const combat = app?.viewed ?? game.combat;
  if (!combat) return;
  const bar = toggleBarHTML(combat);
  if (!bar) return;
  const header = root.querySelector(".combat-tracker-header") ?? root.querySelector("header") ?? root;
  header.insertAdjacentHTML("beforeend", bar);
  for (const btn of header.querySelectorAll(".tgt-encounter-toggles [data-tgt-loot]")) {
    btn.addEventListener("click", ev => {
      ev.preventDefault();
      ev.stopPropagation();
      toggleEncounter(combat, btn.dataset.tgtLoot);
    });
  }
}

/** A new encounter starts with each tool as the settings say (preCreateCombat, on the client creating it). */
function onPreCreateCombat(combat, data, options, userId) {
  if (!services.system || (userId && userId !== game.user?.id)) return;
  const flags = {};
  for (const tool of LOOT_TOOLS) {
    const cfg = lootConfig(tool);
    if (cfg.enabled && cfg.newEncounters && data?.flags?.[MODULE_ID]?.[tool] === undefined) flags[tool] = true;
  }
  if (Object.keys(flags).length) combat.updateSource({flags: {[MODULE_ID]: flags}});
}

function hpOrStatusChanged(changes) {
  const s = changes?.system;
  return !!(s?.attributes?.hp || changes?.statuses || changes?.effects || changes?.items);
}

export function installLootHooks() {
  Hooks.on("renderCombatTracker", onRenderTracker);
  Hooks.on("preCreateCombat", onPreCreateCombat);
  Hooks.on("updateCombatant", (combatant, changes) => {
    if (changes && "defeated" in changes && changes.defeated) settleCombatant(combatant.combat ?? combatant.parent, combatant);
  });
  Hooks.on("updateActor", (actor, changes) => {
    if (!hpOrStatusChanged(changes)) return;
    const tokenId = actor.isToken ? actor.token?.id : null;
    settleMatching(c => (tokenId ? c.tokenId === tokenId : c.actorId === actor.id && c.token?.actorLink !== false));
  });
  Hooks.on("updateToken", (token, changes) => {
    if (!changes?.delta && !changes?.actorData) return;
    settleMatching(c => c.tokenId === token.id);
  });
  Hooks.on("createActiveEffect", effect => {                  // the dead status as an effect on the creature
    const actor = effect?.parent;
    if (!actor || actor.documentName !== "Actor" || !effect.statuses?.has?.("dead")) return;
    const tokenId = actor.isToken ? actor.token?.id : null;
    settleMatching(c => (tokenId ? c.tokenId === tokenId : c.actorId === actor.id));
  });
}

/** For macros (GM client): add the tool's items to an actor now (outside the encounter toggles). */
export async function forActor(tool, actor, opts = {}) {
  if (!services.system) return null;
  if (!game.user?.isGM) {
    services.notify("warn", "Loot.GmOnly");
    return null;
  }
  const real = actor?.actor ?? actor;                         // a token or token document works too
  if (!real?.createEmbeddedDocuments) return null;
  const combat = opts.combat ?? null;
  const r = tool === PARTS_ID ? await addParts(real, {combat, mode: opts.mode}) : await addTrinket(real, {combat, useChance: !!opts.useChance});
  await postNotes({[tool]: r});
  return r;
}
