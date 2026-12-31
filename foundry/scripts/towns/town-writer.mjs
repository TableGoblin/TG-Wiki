// Towns & Shops, the VTT part: resolve the shop items' Table Goblin ids (D7455) in the installed system's compendium, then write the
// town into the world -- Journal: "Table Goblin Towns" > [the GM's region] > one entry per town, "<Town> (<Size>)" (an overview page +
// a page per shop); Actors: "Table Goblin Towns" > [region] > "<Town> (<Size>)" > one PF2e/SF2e Loot actor per shop, set to Merchant
// and stocked (owner 2026-11-29; the size, not the level, in titles and a color per region folder: owner 2026-12-01). Runs on a GM client only (the window refuses others). Who sees what: town-model's townVisibility
// (a new town is inactive; town-state.mjs activates one per world).

import {FOLDERS, MODULE_ID} from "../constants.mjs";
import {findOrCreateFolder, folderParentId} from "../foundry/docs.mjs";
import {isTgId, uuidParts} from "../data/tg-ids.mjs";
import {services} from "../services.mjs";
import {actorDescription, journalPages, regionColor, shopSpec, townKey, townTitle, townVisibility} from "./town-model.mjs";

export const TOWNS_ROOT = FOLDERS.towns;

/** The world's compendium for a "<package>.<pack>" collection id (a system's own pack: the package is the system), or null. */
function findPack(collection) {
  const packs = game.packs;
  const direct = typeof packs?.get === "function" ? packs.get(collection) : null;
  if (direct) return direct;
  for (const p of packs ?? []) {
    const m = p.metadata ?? {};
    if ((p.collection ?? `${m.packageName ?? m.system}.${m.name}`) === collection && (m.packageType ?? "system") === "system") return p;
  }
  return null;
}

/**
 * Resolve item indices to compendium documents. keys: the dataset's keys.items (Table Goblin ids, data API v2); indices: item indices
 * wanted. The ids are looked up on Table Goblin's service (POST /module/locate, a linked world's GM only: services.ids); the documents
 * come from this world's own compendiums. Returns {docs: Map(index -> document), missing: Set(index)} -- missing = a null key
 * (bot-built), an unlinked world, another system's record, or no such document; those become plain items as before.
 */
export async function resolveItems(keys, indices, system, ids = services.ids) {
  const docs = new Map();
  const missing = new Set();
  const wanted = [...new Set(indices)];
  const uuids = await ids.locate(wanted.map(i => keys?.[i]).filter(isTgId));
  const byPack = new Map();
  for (const i of wanted) {
    const parts = uuidParts(uuids.get(keys?.[i]));
    const pack = parts && parts.system === system ? findPack(parts.collection) : null;
    if (!pack) {
      missing.add(i);
      continue;
    }
    if (!byPack.has(pack)) byPack.set(pack, new Map());
    const want = byPack.get(pack);
    if (!want.has(parts.id)) want.set(parts.id, []);
    want.get(parts.id).push(i);
  }
  for (const [pack, want] of byPack) {
    let found = [];
    try {
      found = await pack.getDocuments({_id__in: [...want.keys()]});
    } catch {
      for (const id of want.keys()) {
        const d = await pack.getDocument(id).catch(() => null);
        if (d) found.push(d);
      }
    }
    for (const d of found) for (const i of want.get(d.id) ?? []) docs.set(i, d);
    for (const list of want.values()) for (const i of list) if (!docs.has(i)) missing.add(i);
  }
  return {docs, missing};
}

/** Map(index -> compendium uuid) for the indices whose record this world's GM can locate (no document loaded). */
export async function itemUuids(keys, indices, system, ids = services.ids) {
  const wanted = [...new Set(indices)];
  const uuids = await ids.locate(wanted.map(i => keys?.[i]).filter(isTgId));
  const out = new Map();
  for (const i of wanted) {
    const u = uuids.get(keys?.[i]);
    if (u && uuidParts(u)?.system === system) out.set(i, u);
  }
  return out;
}

/** An embedded item's data from a compendium document: its own data, linked to the compendium entry, the stock's quantity applied. */
export function itemData(doc, qty) {
  const data = game.items?.fromCompendium ? game.items.fromCompendium(doc, {keepId: false, clearFolder: true}) : doc.toObject();
  delete data._id;
  delete data.folder;
  data._stats = {...(data._stats ?? {}), compendiumSource: doc.uuid};
  if (data.system && typeof data.system === "object") {
    const per = Number(data.system.quantity) || 1;             // ammunition comes in its own batch (arrows: 10)
    data.system.quantity = per * (Number(qty) || 1);
  }
  data.flags = {...(data.flags ?? {}), [MODULE_ID]: {...(data.flags?.[MODULE_ID] ?? {}), stock: true}};  // module stock: a restock replaces it
  return data;
}

/** The town already in the world (the same seed and picks), by its journal's flag. */
export function findTownJournal(key) {
  return game.journal?.find(j => j.getFlag?.(MODULE_ID, "key") === key) ?? null;
}

/** The town's Actors folder (found by the town's key inside `parent`, so a renamed folder is still found). */
async function townActorFolder(parent, town, key) {
  const found = game.folders.find(f => f.type === "Actor" && folderParentId(f) === parent.id && f.getFlag?.(MODULE_ID, "key") === key);
  if (found) return found;
  return Folder.create({name: townTitle(town.name, town.size, town.level), type: "Actor", folder: parent.id, color: "#2f6b3a",
    flags: {[MODULE_ID]: {kind: "folder", key}}});
}

/** The folder a town's documents go in: "Table Goblin Towns", then the GM's region (when one was typed, in its own color) inside it. */
export async function townFolder(type, region) {
  const root = await findOrCreateFolder(TOWNS_ROOT, type);
  return region ? findOrCreateFolder(region, type, root, {region: true}, regionColor(region)) : root;
}

/** A town's shop pages in shop order (by the merchant's page flag, else the page order: the overview, then a page per shop). */
export function shopPage(journal, n, actor = null) {
  const pages = [...(journal?.pages ?? [])];
  const id = actor?.getFlag?.(MODULE_ID, "page") ?? journal?.getFlag?.(MODULE_ID, "pages")?.[n];
  if (id) {
    const found = pages.find(p => p.id === id);
    if (found) return found;
  }
  return pages.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))[n + 1] ?? null;
}

/**
 * Write a rolled town into the world. Returns {journal, actors, skipped, existing}. With `existing` set the town was already there
 * (same seed and picks): nothing is written, its journal is returned. A new town starts inactive: its journal entry and overview are
 * visible to players (the town's name), its shop pages and merchants are not (townVisibility).
 */
export async function writeTown(town, {tables, loot, system, labels}) {
  const key = townKey(town, system);
  const already = findTownJournal(key);
  if (already) return {journal: already, actors: [], skipped: 0, existing: true};

  const data = loot.data ?? loot;
  const keys = loot.keys?.items ?? [];
  const items = data.items ?? [];
  const wanted = town.shops.flatMap(s => (s.stock ?? []).map(([i]) => i));
  const {docs, missing} = await resolveItems(keys, wanted, system);
  const vis = townVisibility(false);
  const region = town.gmRegion ?? "";

  const actorFolder = await townActorFolder(await townFolder("Actor", region), town, key);
  const shopItems = [];
  const skipped = [];
  const actorData = town.shops.map((shop, n) => {
    const {list, skip, embedded} = shelfItems(shop.stock, docs, missing, items);
    shopItems.push(list);
    skipped.push(skip);
    return {
      name: shop.name,
      type: "loot",
      folder: actorFolder.id,
      ownership: {default: vis.actor},
      system: {
        lootSheetType: "Merchant",
        details: {description: actorDescription(town, shop, tables, system, labels, skip), level: {value: Math.max(0, town.level)}},
      },
      items: embedded,
      flags: {[MODULE_ID]: {kind: "town-shop", key, shop: n, seed: town.seed, marked: true, spec: shopSpec(shop), level: town.level,
        system}},
    };
  });
  const actors = Actor.createDocuments ? await Actor.createDocuments(actorData) : await Promise.all(actorData.map(a => Actor.create(a)));

  const jFolder = await townFolder("JournalEntry", region);
  const pages = journalPages(town, tables, system, {actors: actors.map(a => a?.uuid ?? null), items: shopItems, skipped}, labels);
  const journal = await JournalEntry.create({
    name: townTitle(town.name, town.size, town.level),
    folder: jFolder.id,
    ownership: {default: vis.entry},
    pages: pages.map((p, i) => ({
      name: p.name, type: "text", sort: (i + 1) * 100,
      ownership: {default: i ? vis.shopPage : vis.overview},
      text: {content: p.html, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML},
    })),
    flags: {[MODULE_ID]: {kind: "town", key, seed: town.seed, system, picks: town.picks, level: town.level, size: town.size,
      name: town.name, region, notes: town.notes ?? "", vis: 1, actors: actors.map(a => a?.id ?? null)}},
  });
  const sorted = [...journal.pages].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const pageIds = town.shops.map((s, n) => sorted[n + 1]?.id ?? null);
  await journal.update({[`flags.${MODULE_ID}.pages`]: pageIds});
  for (const [n, a] of actors.entries()) {
    if (a) await a.update({[`flags.${MODULE_ID}.journal`]: journal.id, [`flags.${MODULE_ID}.page`]: pageIds[n]});
  }
  return {journal, actors, skipped: skipped.reduce((n, s) => n + s.length, 0), existing: false};
}

/** A shelf ([[itemIndex, qty]]) as embedded item data, the page's stock list and the skipped names (no compendium entry). */
export function shelfItems(stock, docs, missing, items) {
  const list = [];
  const skip = [];
  const embedded = [];
  for (const [i, qty] of stock ?? []) {
    const doc = docs.get(i);
    if (!doc || missing.has(i)) {
      skip.push(items[i]?.[0] ?? `#${i}`);
      continue;
    }
    embedded.push(itemData(doc, qty));
    list.push({name: doc.name, uuid: doc.uuid, qty});
  }
  return {list, skip, embedded};
}
