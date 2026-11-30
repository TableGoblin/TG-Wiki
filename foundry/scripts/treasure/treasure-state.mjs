// Treasure Planner, the Foundry part (0.5.0): the world's plans (one per party level, like the bot's treasure plans) in the world
// setting `treasurePlans`, the party's level and size from the world, and handing a list out -- its items from the system's equipment
// compendium (the dataset's opaque keys, resolved as Towns & Shops does) and its coin, onto a character, the party actor or a new
// loot actor (Actors > "Table Goblin Treasure", made only when first needed). Only a GM client writes.

import {FOLDERS, MODULE_ID} from "../constants.mjs";
import {findOrCreateFolder, postCard} from "../foundry/docs.mjs";
import {services} from "../services.mjs";
import {resolveItems, systemItemPacks} from "../towns/town-writer.mjs";
import {parseKey} from "../towns/town-model.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {TOOL_ID, coinsFor, gp, normalizePlans, normalizeTreasureConfig, partyFrom} from "./treasure-model.mjs";

export const PLANS_SETTING = "treasurePlans";
export const NEW_LOOT = "new-loot";

/** The system's town loot dataset (items, keys and the treasure tables). */
export async function loadTreasureData(system = services.system) {
  const ds = await services.data.get(`town-loot-${system}`);
  return {data: ds.data ?? ds, keys: ds.keys?.items ?? []};
}

export function treasureConfig() {
  return normalizeTreasureConfig(services.getConfig()?.[TOOL_ID]);
}

// ---------------------------------------------------------------------------------------------------- plans (world setting)

export function readPlans() {
  try {
    return normalizePlans(game.settings.get(MODULE_ID, PLANS_SETTING));
  } catch {
    return {plans: {}};
  }
}

export function getPlan(level) {
  return readPlans().plans[String(level)] ?? null;
}

export function allPlans() {
  return Object.values(readPlans().plans).sort((a, b) => a.level - b.level);
}

async function writePlans(state) {
  return game.settings.set(MODULE_ID, PLANS_SETTING, state);
}

/** Store a plan as its level's plan (replacing the one before). GM client. */
export async function savePlan(plan) {
  const state = readPlans();
  plan.updated = Date.now();
  state.plans[String(plan.level)] = plan;
  await writePlans(state);
  return plan;
}

export async function removePlan(level) {
  const state = readPlans();
  const had = !!state.plans[String(level)];
  delete state.plans[String(level)];
  await writePlans(state);
  return had;
}

// ---------------------------------------------------------------------------------------------------- the party

const actorLevel = a => Number(a?.level ?? a?.system?.details?.level?.value);

/** The party's members: the world's party actor's characters (PF2e's Party), else the player characters. */
export function partyMembers() {
  const party = game.actors?.party ?? [...(game.actors ?? [])].find(a => a.type === "party") ?? null;
  const members = [...(party?.members ?? [])].filter(a => a?.type === "character");
  if (members.length) return members;
  return [...(game.actors ?? [])].filter(a => a.type === "character" && a.hasPlayerOwner);
}

/** {level, players} from the world, or null when it has no player characters yet. */
export function partyDefaults() {
  return partyFrom(partyMembers().map(a => ({level: actorLevel(a)})));
}

/** Who a list can go to: the party actor(s), the player characters, and a new loot actor. [{value, label, group}] */
export function recipients() {
  const actors = [...(game.actors ?? [])];
  const parties = actors.filter(a => a.type === "party").map(a => ({value: a.uuid, label: a.name, group: "party"}));
  const chars = actors.filter(a => a.type === "character" && (a.hasPlayerOwner || partyMembers().includes(a)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map(a => ({value: a.uuid, label: a.name, group: "character"}));
  return [...parties, ...chars, {value: NEW_LOOT, label: t("Treasure.NewLoot"), group: "loot"}];
}

// ---------------------------------------------------------------------------------------------------- links and giving

/** The compendium uuid a dataset row's key names in this world (no document loaded), or null. */
export function itemUuid(keys, idx, system = services.system, packs = systemItemPacks(system)) {
  const k = parseKey(keys?.[idx]);
  if (!k || k.system !== system) return null;
  const pack = packs.get(k.hash);
  if (!pack) return null;
  const coll = pack.collection ?? `${system}.${pack.metadata?.name}`;
  return `Compendium.${coll}.Item.${k.id}`;
}

/** Item data for a compendium document, as the module's treasure (linked to its entry; a batch keeps its own quantity). */
export function givenItemData(doc, flags) {
  const data = game.items?.fromCompendium ? game.items.fromCompendium(doc, {keepId: false, clearFolder: true}) : doc.toObject();
  delete data._id;
  delete data.folder;
  data._stats = {...(data._stats ?? {}), compendiumSource: doc.uuid};
  data.flags = {...(data.flags ?? {}), [MODULE_ID]: {...(data.flags?.[MODULE_ID] ?? {}), kind: "treasure", ...flags}};
  return data;
}

async function addCoin(actor, cp, system) {
  if (!cp) return true;
  const coins = coinsFor(cp, system);
  const inv = actor?.inventory;
  const fn = inv?.addCurrency ?? inv?.addCoins;
  if (!fn) return false;
  await fn.call(inv, coins);
  return true;
}

async function resolveRecipient(target, plan, list) {
  if (target && typeof target === "object") return target;
  if (!target || target === NEW_LOOT) {
    const folder = await findOrCreateFolder(FOLDERS.treasure, "Actor");
    return Actor.create({
      name: `${list.label} (${plan.name})`.slice(0, 120),
      type: "loot",
      folder: folder.id,
      system: {lootSheetType: "Loot"},
      flags: {[MODULE_ID]: {kind: "treasure-loot", level: plan.level, list: list.id}},
    });
  }
  return (await globalThis.fromUuid?.(target)) ?? game.actors?.get?.(target) ?? null;
}

/**
 * Give a list: its items (from the compendium) and its coin onto `target` (an actor, its uuid, or NEW_LOOT / nothing for a new loot
 * actor), then mark it given (who, when) in the plan. Never twice: a list already given is refused. GM client.
 * Resolves to {actor, items, coin, manual: [names to add by hand], coinByHand} or null.
 */
export async function giveList(level, listId, target, {system = services.system} = {}) {
  if (!services.isGM()) {
    services.notify("warn", "Treasure.GmOnly");
    return null;
  }
  const plan = getPlan(level);
  const list = plan?.encounters.find(e => e.id === listId);
  if (!list) return null;
  if (list.given) {
    services.notify("warn", "Treasure.AlreadyGiven", {name: list.label});
    return null;
  }
  const actor = await resolveRecipient(target, plan, list);
  if (!actor) {
    services.notify("warn", "Treasure.NoRecipient");
    return null;
  }
  const {keys} = await loadTreasureData(system);
  const wanted = list.items.filter(it => !it.estimate && it.idx >= 0).map(it => it.idx);
  const {docs} = await resolveItems(keys, wanted, system);
  const data = [];
  const made = [];
  const manual = [];
  for (const it of list.items) {
    const doc = !it.estimate && it.idx >= 0 ? docs.get(it.idx) : null;
    if (!doc) {
      manual.push(it.estimate ? t("Treasure.ChooseBaseNamed", {name: it.name}) : it.name);
      continue;
    }
    data.push(givenItemData(doc, {level: plan.level, list: list.id}));
    made.push({name: doc.name, uuid: doc.uuid});
  }
  if (data.length) await actor.createEmbeddedDocuments("Item", data);
  const coinOk = await addCoin(actor, list.coin, system);
  // Re-read: the plan may have changed while the items were made (never mark a list another GM gave meanwhile twice).
  const fresh = getPlan(level);
  const row = fresh?.encounters.find(e => e.id === listId);
  if (row && !row.given) {
    Object.assign(row, {given: true, givenTo: actor.name, givenUuid: actor.uuid, givenAt: Date.now()});
    await savePlan(fresh);
  }
  const out = {actor, items: made, coin: list.coin, manual, coinByHand: !coinOk && list.coin > 0};
  await postGiven(fresh ?? plan, list, out, system);
  return out;
}

/** Mark a list given (or not) without handing anything out -- the bot's Mark as given / not given. GM client. */
export async function markList(level, listId, given) {
  if (!services.isGM()) {
    services.notify("warn", "Treasure.GmOnly");
    return null;
  }
  const plan = getPlan(level);
  const row = plan?.encounters.find(e => e.id === listId);
  if (!row) return null;
  row.given = !!given;
  if (given) Object.assign(row, {givenTo: "", givenUuid: "", givenAt: Date.now(), marked: true});
  else for (const k of ["givenTo", "givenUuid", "givenAt", "marked"]) delete row[k];
  await savePlan(plan);
  return row;
}

/** The chat note after a give (the Treasure tab's note setting: the GMs, everyone, or none). */
async function postGiven(plan, list, out, system) {
  const mode = treasureConfig().note;
  if (mode === "off") return null;
  const lines = out.items.map(i => `<li>@UUID[${i.uuid}]{${esc(i.name)}}</li>`);
  if (out.coin) lines.push(`<li>${esc(t("Treasure.CoinLine", {amount: gp(out.coin, system)}))}${out.coinByHand ? ` ${esc(t("Treasure.ByHand"))}` : ""}</li>`);
  const manual = out.manual.length ? `<p class="tgt-hint">${esc(t("Treasure.ManualNote", {names: out.manual.join(", ")}))}</p>` : "";
  const html = `<p>${esc(t("Treasure.GivenNote", {list: list.label, plan: plan.name, actor: out.actor.name}))}</p>`
    + (lines.length ? `<ul>${lines.join("")}</ul>` : "") + manual;
  return postCard({title: t("Treasure.Title"), html, mode: mode === "public" ? "public" : "whisper", kind: "treasure-given",
    credit: t("Treasure.Credit")});
}

