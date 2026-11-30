// Towns & Shops, the Foundry part: resolve the shop items' opaque keys (D3183) in the installed system's compendium, then write the
// town into the world -- Journal: "Table Goblin" > "Towns" > one entry per town (an overview page + a page per shop); Actors: "Table
// Goblin Towns" > <town> > one PF2e/SF2e Loot actor per shop, set to Merchant and stocked (owner 2026-11-29). Runs on a GM client only
// (the window refuses others). Ownership: nobody but the GMs until a GM shares an actor or the journal (Foundry's ownership dialog).

import {MODULE_ID} from "../constants.mjs";
import {findOrCreateFolder, folderParentId} from "../foundry/docs.mjs";
import {actorDescription, fnv1a8, journalPages, parseKey, townKey} from "./town-model.mjs";

export const JOURNAL_ROOT = "Table Goblin";
export const JOURNAL_TOWNS = "Towns";
export const ACTOR_ROOT = "Table Goblin Towns";

/** {hash: pack} for the Item compendiums the system itself ships (a key's "<system>:" names the system package). */
export function systemItemPacks(system) {
  const out = new Map();
  for (const pack of game.packs ?? []) {
    const m = pack.metadata ?? {};
    if ((pack.documentName ?? m.type) !== "Item") continue;
    const owner = m.packageType === "system" ? m.packageName : (m.packageName ?? m.system);
    if (owner !== system) continue;
    out.set(fnv1a8(m.name), pack);
  }
  return out;
}

/**
 * Resolve item indices to compendium documents. keys: the dataset's keys.items; indices: item indices wanted. Returns
 * {docs: Map(index -> document), missing: Set(index)} -- missing = a null key (bot-built), another system's key, or no such document.
 */
export async function resolveItems(keys, indices, system) {
  const packs = systemItemPacks(system);
  const byPack = new Map();
  const docs = new Map();
  const missing = new Set();
  for (const i of new Set(indices)) {
    const k = parseKey(keys?.[i]);
    const pack = k && k.system === system ? packs.get(k.hash) : null;
    if (!pack) {
      missing.add(i);
      continue;
    }
    if (!byPack.has(pack)) byPack.set(pack, new Map());
    byPack.get(pack).set(k.id, i);
  }
  for (const [pack, ids] of byPack) {
    let found = [];
    try {
      found = await pack.getDocuments({_id__in: [...ids.keys()]});
    } catch {
      for (const id of ids.keys()) {
        const d = await pack.getDocument(id).catch(() => null);
        if (d) found.push(d);
      }
    }
    for (const d of found) if (ids.has(d.id)) docs.set(ids.get(d.id), d);
    for (const [id, i] of ids) if (!docs.has(i)) missing.add(i);
  }
  return {docs, missing};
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
  return data;
}

/** The town already in the world (the same seed and picks), by its journal's flag. */
export function findTownJournal(key) {
  return game.journal?.find(j => j.getFlag?.(MODULE_ID, "key") === key) ?? null;
}

async function townActorFolder(root, town, key) {
  const found = game.folders.find(f => f.type === "Actor" && folderParentId(f) === root.id && f.getFlag?.(MODULE_ID, "key") === key);
  if (found) return found;
  return Folder.create({name: town.name, type: "Actor", folder: root.id, color: "#2f6b3a", flags: {[MODULE_ID]: {key}}});
}

/**
 * Write a rolled town into the world. Returns {journal, actors, skipped, existing}. With `existing` set the town was already there
 * (same seed and picks): nothing is written, its journal is returned.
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

  const actorRoot = await findOrCreateFolder(ACTOR_ROOT, "Actor");
  const actorFolder = await townActorFolder(actorRoot, town, key);
  const shopItems = [];
  const skipped = [];
  const actorData = town.shops.map((shop, n) => {
    const list = [];
    const skip = [];
    const embedded = [];
    for (const [i, qty] of shop.stock ?? []) {
      const doc = docs.get(i);
      if (!doc || missing.has(i)) {
        skip.push(items[i]?.[0] ?? `#${i}`);
        continue;
      }
      embedded.push(itemData(doc, qty));
      list.push({name: doc.name, uuid: doc.uuid, qty});
    }
    shopItems.push(list);
    skipped.push(skip);
    return {
      name: shop.name,
      type: "loot",
      folder: actorFolder.id,
      ownership: {default: 0},
      system: {
        lootSheetType: "Merchant",
        details: {description: actorDescription(town, shop, tables, system, labels, skip), level: {value: Math.max(0, town.level)}},
      },
      items: embedded,
      flags: {[MODULE_ID]: {kind: "town-shop", key, shop: n, seed: town.seed}},
    };
  });
  const actors = Actor.createDocuments ? await Actor.createDocuments(actorData) : await Promise.all(actorData.map(a => Actor.create(a)));

  const jRoot = await findOrCreateFolder(JOURNAL_ROOT, "JournalEntry");
  const jTowns = await findOrCreateFolder(JOURNAL_TOWNS, "JournalEntry", jRoot);
  const pages = journalPages(town, tables, system, {actors: actors.map(a => a?.uuid ?? null), items: shopItems, skipped}, labels);
  const journal = await JournalEntry.create({
    name: town.name,
    folder: jTowns.id,
    ownership: {default: 0},
    pages: pages.map((p, i) => ({
      name: p.name, type: "text", sort: (i + 1) * 100,
      text: {content: p.html, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML},
    })),
    flags: {[MODULE_ID]: {kind: "town", key, seed: town.seed, system, picks: town.picks, level: town.level, size: town.size,
      actors: actors.map(a => a?.id ?? null)}},
  });
  return {journal, actors, skipped: skipped.reduce((n, s) => n + s.length, 0), existing: false};
}
