// Towns & Shops, 0.3.1: the ACTIVE town and RESTOCK (owner 2026-11-29), plus the 0.3.1 folder migration.
//
// Active town: mirrors the bot's one active settlement per campaign -- ONE active town per world, kept in the world setting
// `activeTown` (the town's key) and flags.<module>.active on its journal. Every town's journal entry and overview page are visible to
// players (the town's name); only the active town's shop pages and merchants are (townVisibility). Activating a town deactivates the
// one before. Only the default ownership level changes; a GM's per-user grants are left alone.
//
// Restock: a merchant's module stock (items flagged flags.<module>.stock, or on a 0.3.0 merchant the items its shop page lists) is
// replaced by a fresh random draw with the roll's shelf rules; the GM's own items stay; the shop page's stock list is rewritten.
//
// Only a GM client changes documents. Foundry v13+ / v14.

import {FOLDERS, LEGACY_FOLDERS, MODULE_ID} from "../constants.mjs";
import {findOrCreateFolder, folderContents, folderParentId} from "../foundry/docs.mjs";
import {services} from "../services.mjs";
import {t} from "../util/i18n.mjs";
import {KINDS, LEVEL_SUFFIX, TITLE_SUFFIX, isModuleStock, noteRows, regionColor, replaceSkippedNote, replaceStockSection, restockShelves,
  rollTown, shopSpec, stockUuids, townTitle, townVisibility} from "./town-model.mjs";
import {findTownJournal, resolveItems, shelfItems, shopPage} from "./town-writer.mjs";

export const ACTIVE_SETTING = "activeTown";
export const MIGRATION_SETTING = "migrations";

/** The text the journal and actors carry, localized once per roll / restock. */
export function townLabels() {
  const kinds = Object.fromEntries(KINDS.map(k => [k, t(`Towns.Kind.${k}`)]));
  const keys = ["seed", "level", "vendor", "personality", "hook", "services", "service", "price", "per", "gmPrice", "shops", "overview",
    "stock", "openMerchant", "skipped", "credit", "region"];
  return {kinds, ...Object.fromEntries(keys.map(k => [k, t(`Towns.L.${k}`)]))};
}

/** The town tables and the system's town loot (the data client caches them). */
export async function loadTownData(system) {
  const [tables, loot] = await Promise.all([services.data.get("town-tables"), services.data.get(`town-loot-${system}`)]);
  return {tables: tables.data ?? tables, loot};
}

const flag = (doc, key) => doc?.getFlag?.(MODULE_ID, key) ?? doc?.flags?.[MODULE_ID]?.[key];

export function isTownJournal(doc) {
  return !!doc && flag(doc, "kind") === "town";
}

export function isTownShop(doc) {
  return !!doc && flag(doc, "kind") === "town-shop";
}

/** Every town journal in the world, by name. */
export function townJournals() {
  return [...(game.journal ?? [])].filter(isTownJournal).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/** A town's merchants, in shop order. */
export function townActors(journalOrKey) {
  const key = typeof journalOrKey === "string" ? journalOrKey : flag(journalOrKey, "key");
  return [...(game.actors ?? [])].filter(a => isTownShop(a) && flag(a, "key") === key)
    .sort((a, b) => (flag(a, "shop") ?? 0) - (flag(b, "shop") ?? 0));
}

/** A town journal from a JournalEntry, its uuid or id, or the town's key. */
export function resolveTown(ref) {
  if (!ref) return null;
  if (typeof ref === "object") return isTownJournal(ref) ? ref : (isTownShop(ref) ? findTownJournal(flag(ref, "key")) : null);
  const s = String(ref);
  if (s.startsWith("town:")) return findTownJournal(s);
  const id = s.startsWith("JournalEntry.") ? s.slice(13) : s;
  const doc = game.journal?.get?.(id) ?? [...(game.journal ?? [])].find(j => j.id === id || j.uuid === s);
  return isTownJournal(doc) ? doc : null;
}

export function activeTownKey() {
  try {
    return game.settings.get(MODULE_ID, ACTIVE_SETTING) || "";
  } catch {
    return "";
  }
}

export function activeTown() {
  const key = activeTownKey();
  return key ? findTownJournal(key) : null;
}

function gmOnly() {
  if (services.isGM()) return true;
  services.notify("warn", "Towns.GmOnlyChange");
  return false;
}

function rerenderWindow() {
  foundry.applications?.instances?.get?.("tgt-towns")?.render?.();
}

/** Set a town's journal pages, journal entry and merchants to the active / inactive levels (default ownership only). */
export async function applyVisibility(journal, active) {
  const vis = townVisibility(active);
  if (journal.ownership?.default !== vis.entry) await journal.update({"ownership.default": vis.entry});
  const actors = townActors(journal);
  const shopCount = Math.max(flag(journal, "actors")?.length ?? 0, actors.length);
  const sorted = [...(journal.pages ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const want = new Map();
  if (sorted[0]) want.set(sorted[0].id, vis.overview);
  for (let n = 0; n < shopCount; n++) {
    const actor = actors.find(a => flag(a, "shop") === n) ?? null;
    const page = shopPage(journal, n, actor);
    if (page && page.id !== sorted[0]?.id) want.set(page.id, vis.shopPage);
  }
  const updates = [...want].filter(([id, lvl]) => sorted.find(p => p.id === id)?.ownership?.default !== lvl)
    .map(([_id, lvl]) => ({_id, "ownership.default": lvl}));
  if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
  for (const a of actors) if (a.ownership?.default !== vis.actor) await a.update({"ownership.default": vis.actor});
  await journal.update({[`flags.${MODULE_ID}.active`]: !!active, [`flags.${MODULE_ID}.vis`]: 1});
  return journal;
}

/** Make a town the world's active town (the one before is deactivated). Resolves to the journal, or null. */
export async function activateTown(ref) {
  if (!gmOnly()) return null;
  const journal = resolveTown(ref);
  if (!journal) {
    services.notify("warn", "Towns.NoSuchTown");
    return null;
  }
  const key = flag(journal, "key");
  const prev = activeTownKey();
  if (prev && prev !== key) {
    const old = findTownJournal(prev);
    if (old) await applyVisibility(old, false);
  }
  for (const other of townJournals()) if (flag(other, "active") && flag(other, "key") !== key) await applyVisibility(other, false);
  await applyVisibility(journal, true);
  await game.settings.set(MODULE_ID, ACTIVE_SETTING, key);
  services.notify("info", "Towns.Activated", {name: journal.name});
  rerenderWindow();
  return journal;
}

/** No active town: the active one's shops are hidden again. */
export async function deactivateTown() {
  if (!gmOnly()) return null;
  const journal = activeTown();
  for (const j of townJournals()) if (j === journal || flag(j, "active")) await applyVisibility(j, false);
  await game.settings.set(MODULE_ID, ACTIVE_SETTING, "");
  if (journal) services.notify("info", "Towns.Deactivated", {name: journal.name});
  rerenderWindow();
  return journal ?? null;
}

/** The shop's shelf rules: the merchant's own (0.3.1), else the town rolled again from its journal's seed and picks (0.3.0). */
function shopRules(actor, journal, tables, loot, system) {
  const level = Number(flag(actor, "level") ?? flag(journal, "level") ?? actor.system?.details?.level?.value ?? 0) || 0;
  let spec = flag(actor, "spec");
  if (!spec && journal) {
    const town = rollTown(tables, loot.data ?? loot, system, {seed: flag(journal, "seed"), ...(flag(journal, "picks") ?? {})});
    const shop = town.shops[flag(actor, "shop") ?? -1];
    if (shop) spec = shopSpec(shop);
  }
  return {spec: spec ?? {kind: "general", subkind: "", wealth: "", level_bonus: 0, stocks_uncommon: false}, level};
}

/**
 * Restock one merchant: its module stock goes, a fresh draw comes in (quantities fresh, sold-out items can return), the GM's own items
 * stay; its shop page's stock list and the merchant's skipped note are rewritten. opts.seed: a fixed draw (tests). Resolves to
 * {actor, removed, added, skipped} or null.
 */
export async function restockMerchant(actor, opts = {}) {
  if (!gmOnly()) return null;
  if (!isTownShop(actor)) {
    services.notify("warn", "Towns.NotAMerchant");
    return null;
  }
  const journal = findTownJournal(flag(actor, "key"));
  const system = flag(actor, "system") ?? flag(journal, "system") ?? services.system;
  if (system !== services.system) {
    services.notify("warn", "Towns.OtherSystem");
    return null;
  }
  const {tables, loot} = opts.data ?? await loadTownData(system);
  const L = opts.labels ?? townLabels();
  const {spec, level} = shopRules(actor, journal, tables, loot, system);
  const data = loot.data ?? loot;
  const stock = restockShelves(tables, data, spec, level, opts.seed ?? null);
  const {docs, missing} = await resolveItems(loot.keys?.items ?? [], stock.map(([i]) => i), system);
  const {list, skip, embedded} = shelfItems(stock, docs, missing, data.items ?? []);

  const n = flag(actor, "shop") ?? 0;
  const page = journal ? shopPage(journal, n, actor) : null;
  const marked = !!flag(actor, "marked");
  const legacy = !marked && page ? stockUuids(page.text?.content) : null;
  const old = [...(actor.items ?? [])].filter(it => isModuleStock(it, {moduleId: MODULE_ID, marked, legacy: legacy?.size ? legacy : null, system}));
  if (old.length) await actor.deleteEmbeddedDocuments("Item", old.map(it => it.id));
  if (embedded.length) await actor.createEmbeddedDocuments("Item", embedded);
  const description = actor.system?.details?.description;
  await actor.update({
    [`flags.${MODULE_ID}.marked`]: true,
    [`flags.${MODULE_ID}.spec`]: spec,
    [`flags.${MODULE_ID}.level`]: level,
    [`flags.${MODULE_ID}.system`]: system,
    [`flags.${MODULE_ID}.restocked`]: Date.now(),
    ...(typeof description === "string" ? {"system.details.description": replaceSkippedNote(description, skip, L)} : {}),
  });
  if (page && journal) {
    const html = replaceStockSection(page.text?.content ?? "", list, skip, L);
    await journal.updateEmbeddedDocuments("JournalEntryPage", [{_id: page.id, "text.content": html}]);
  }
  if (!opts.quiet) services.notify("info", "Towns.Restocked", {name: actor.name, count: embedded.length});
  return {actor, removed: old.length, added: embedded.length, skipped: skip.length};
}

/** Restock every merchant of a town. Resolves to [{actor, removed, added, skipped}] or null. */
export async function restockTown(ref, opts = {}) {
  if (!gmOnly()) return null;
  const journal = resolveTown(ref);
  if (!journal) {
    services.notify("warn", "Towns.NoSuchTown");
    return null;
  }
  const system = flag(journal, "system") ?? services.system;
  const data = opts.data ?? (system === services.system ? await loadTownData(system) : null);
  const labels = townLabels();
  const out = [];
  for (const [i, actor] of townActors(journal).entries()) {
    const seed = opts.seed ? `${opts.seed}-${i}` : null;
    const r = await restockMerchant(actor, {...opts, seed, data, labels, quiet: true});
    if (r) out.push(r);
  }
  services.notify("info", "Towns.RestockedTown", {name: journal.name, count: out.length});
  return out;
}

/**
 * What the world's towns already use (owner 2026-12-01: a new town avoids repeats -- town-model avoidRepeats): the law / vibe rows of
 * every town's notes (its journal's notes flag, 0.5.4+; else its overview page's text) and every merchant's name.
 */
export function usedInWorld(tables) {
  const lines = new Set();
  for (const j of townJournals()) {
    const notes = flag(j, "notes");
    const text = typeof notes === "string" ? notes
      : [...(j.pages ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))[0]?.text?.content ?? "";
    for (const row of noteRows(tables, text)) lines.add(row);
  }
  const shops = [...(game.actors ?? [])].filter(isTownShop).map(a => a.name).filter(Boolean);
  return {lines: [...lines], shops};
}

// ---------- migrations (once per world each, the active GM only) ----------

const hasTitle = name => TITLE_SUFFIX.test(String(name ?? ""));

/** Run the world's pending migrations (layout031, titles054) once each; `force` runs them all again. Resolves to the report, or null
 *  when nothing was pending. */
export async function migrateWorld({force = false} = {}) {
  if (!game.user?.isGM) return null;
  const done = (() => { try { return game.settings.get(MODULE_ID, MIGRATION_SETTING) ?? {}; } catch { return {}; } })();
  const run = {layout031: force || !done.layout031, titles054: force || !done.titles054};
  if (!run.layout031 && !run.titles054) return null;
  const report = {moved: 0, renamed: 0, deleted: 0, leftEmpty: [], visibility: 0, gmScreen: 0, retitled: 0, colored: 0, untitled: []};
  if (run.layout031) await migrateLayout031(report);
  if (run.titles054) await migrateTitles054(report);
  const now = Date.now();
  await game.settings.set(MODULE_ID, MIGRATION_SETTING, {...done, ...(run.layout031 ? {layout031: now} : {}), ...(run.titles054 ? {titles054: now} : {})});
  if (report.moved || report.gmScreen) services.notify("info", "Towns.Migrated", {count: report.moved + report.gmScreen});
  if (report.leftEmpty.length) services.notify("info", "Towns.OldFoldersEmpty", {names: report.leftEmpty.join(", ")});
  return report;
}

/**
 * 0.5.3 -> 0.5.4 (owner 2026-12-01), once per world (`migrations`.titles054): a town journal or town Actors folder still named
 * "<Town> (LvN)" becomes "<Town> (<Size>)" -- the size from the town's journal flags, else from its level on the generator's size
 * ladder; with neither the name is left and logged. A name the GM changed (no "(LvN)" at the end) is left alone. Towns are found by
 * their flags (kind / key), never by name. Every region folder the module made (flags.region) gets its region's color.
 */
async function migrateTitles054(report) {
  const retitle = async (doc, j) => {
    if (!LEVEL_SUFFIX.test(String(doc.name ?? ""))) return;
    const base = String(doc.name).replace(LEVEL_SUFFIX, "");
    const name = townTitle(base, flag(j, "size"), flag(j, "level"));
    if (name === base) {
      report.untitled.push(doc.name);
      console.warn(`${MODULE_ID} | ${doc.name}: no size or level stored, name left as it is`);
      return;
    }
    await doc.update({name});
    report.retitled++;
  };
  for (const j of townJournals()) await retitle(j, j);
  for (const f of [...game.folders].filter(f => f.type === "Actor" && flag(f, "key")?.startsWith?.("town:"))) {
    const j = findTownJournal(flag(f, "key"));
    if (j) await retitle(f, j);
  }
  for (const f of [...game.folders].filter(f => (f.type === "JournalEntry" || f.type === "Actor") && flag(f, "region"))) {
    const color = regionColor(f.name);
    if (f.color !== color) {
      await f.update({color});
      report.colored++;
    }
  }
}

/**
 * 0.3.0 -> 0.3.1, run once (world setting `migrations`.layout031) by the active GM: every town journal the module made (its flags)
 * moves from "Table Goblin" > "Towns" into "Table Goblin Towns"; town journals and town Actors folders get their title ("Elderstead
 * (Town)"; 0.3.1-0.5.3 wrote the level); the GM Screen's journal goes to the top level; the old journal folders are deleted only when
 * they carry the module's folder flag and are empty (0.3.0 made them without one, so those are left and the GM is told they can go);
 * towns get the 0.3.1 visibility (inactive unless active). Nothing without the module's flags is moved, renamed or deleted.
 */
async function migrateLayout031(report) {
  const towns = townJournals();
  const active = activeTownKey();
  let root = null;
  const jFolders = [...game.folders].filter(f => f.type === "JournalEntry");
  const oldRootIds = new Set(jFolders.filter(f => f.name === LEGACY_FOLDERS.journalRoot && !folderParentId(f)).map(f => f.id));
  const oldTownIds = new Set(jFolders.filter(f => f.name === LEGACY_FOLDERS.journalTowns && oldRootIds.has(folderParentId(f))).map(f => f.id));
  for (const j of towns) {
    const parent = folderParentId(j);
    const changes = {};
    if (oldTownIds.has(parent) || oldRootIds.has(parent)) {          // only the 0.3.0 layout; a town the GM filed elsewhere stays
      root ??= await findOrCreateFolder(FOLDERS.towns, "JournalEntry");
      changes.folder = root.id;
      report.moved++;
    }
    const level = flag(j, "level");
    if (level !== undefined && !hasTitle(j.name)) {
      changes.name = townTitle(j.name, flag(j, "size"), level);
      report.renamed++;
    }
    if (Object.keys(changes).length) await j.update(changes);
    if (!flag(j, "vis")) {
      await applyVisibility(j, flag(j, "key") === active);
      report.visibility++;
    }
  }
  for (const f of [...game.folders].filter(f => f.type === "Actor" && flag(f, "key")?.startsWith?.("town:"))) {
    const j = findTownJournal(flag(f, "key"));
    const level = flag(j, "level");
    if (level !== undefined && !hasTitle(f.name)) {
      await f.update({name: townTitle(f.name, flag(j, "size"), level)});
      report.renamed++;
    }
  }
  // The old shared journal folders: "Table Goblin" > "Towns". The GM Screen's journal leaves "Table Goblin" for the top level (a GM
  // who filed it in a folder of their own keeps it there).
  const oldRoot = [...game.folders].find(f => f.type === "JournalEntry" && f.name === LEGACY_FOLDERS.journalRoot && !folderParentId(f));
  if (oldRoot) {
    for (const j of [...(game.journal ?? [])].filter(j => String(flag(j, "key") ?? "").startsWith("gm-screen-") && folderParentId(j) === oldRoot.id)) {
      await j.update({folder: null});
      report.gmScreen++;
    }
    const oldTowns = [...game.folders].find(f => f.type === "JournalEntry" && f.name === LEGACY_FOLDERS.journalTowns
      && folderParentId(f) === oldRoot.id);
    for (const f of [oldTowns, oldRoot].filter(Boolean)) {
      const {docs, subs} = folderContents(f);
      if (docs.length || subs.length) continue;
      if (flag(f, "kind") === "folder") {
        await f.delete();
        report.deleted++;
      } else report.leftEmpty.push(f.name);
    }
  }
}

// ---------- header buttons (GM only) ----------

function townControls(doc) {
  if (!game.user?.isGM || !doc) return [];
  if (isTownShop(doc) && doc.documentName !== "JournalEntry") {
    return [{key: "restock", icon: "fa-solid fa-boxes-stacked", label: t("Towns.Restock"), run: () => restockMerchant(doc)}];
  }
  if (isTownJournal(doc)) {
    const on = flag(doc, "key") === activeTownKey();
    return [
      {key: "active", icon: on ? "fa-solid fa-toggle-on" : "fa-solid fa-toggle-off", label: t(on ? "Towns.Deactivate" : "Towns.Activate"),
        run: () => (on ? deactivateTown() : activateTown(doc))},
      {key: "restockAll", icon: "fa-solid fa-boxes-stacked", label: t("Towns.RestockAll"), run: () => restockTown(doc)},
    ];
  }
  return [];
}

/** Hooks for the header buttons: the system's loot sheet is an Application v1 ActorSheet in pf2e 8.6 (getActorSheetHeaderButtons);
 *  journal sheets and any ApplicationV2 sheet use the v13+ header-controls hook. */
export function installTownHooks() {
  const v1 = (app, buttons) => {
    for (const c of townControls(app?.document ?? app?.actor ?? app?.object)) {
      buttons.unshift({label: c.label, class: `tgt-${c.key}`, icon: c.icon, onclick: ev => { ev?.preventDefault?.(); c.run(); }});
    }
  };
  Hooks.on("getActorSheetHeaderButtons", v1);
  Hooks.on("getJournalSheetHeaderButtons", v1);
  Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
    for (const c of townControls(app?.document)) {
      controls.push({icon: c.icon, label: c.label, action: `tgt-${c.key}`, visible: true, onClick: () => c.run()});
    }
  });
}

