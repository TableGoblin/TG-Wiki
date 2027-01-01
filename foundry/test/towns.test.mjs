// Towns & Shops: the Table Goblin ids in the loot data (data API v2) and their lookup (a fake id service), the seeded roll (the site's generator unchanged; the shelves seeded too),
// the settings tab, and the world writes end to end in the fake world through the real main.mjs: the window's quick roll, folders
// (Journal: Table Goblin Towns; Actors: Table Goblin Towns > <town (Size)>), one journal per town with a page per shop, Merchant loot
// actors stocked from a fake system compendium by the ids the (fake) service locates, GM-only ownership, no duplicate on the same seed, the GM-only
// roll, and SF2e's loot with its null (bot-built) keys skipped.

import {TOWNS_TOOL, _resetTownsTab} from "../scripts/apps/towns-tab.mjs";
import {townLabels} from "../scripts/apps/towns.mjs";
import {defaultConfig, migrateConfig} from "../scripts/settings/config.mjs";
import {readForm} from "../scripts/settings/panel-views.mjs";
import {services} from "../scripts/services.mjs";
import * as M from "../scripts/towns/town-model.mjs";
import {isTgId} from "../scripts/data/tg-ids.mjs";
import {itemUuids, resolveItems, writeTown} from "../scripts/towns/town-writer.mjs";
import TGTownGen from "../scripts/vendor/town-gen.mjs";
import {compendiumRef, fakeRecordId, installFakeIds, recordTg} from "./fake-ids.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const wait = ms => new Promise(r => setTimeout(r, ms));
const snap = async name => (await fetch(new URL(`../data/snapshot/${name}.json`, import.meta.url))).json();
export const TABLES = (await snap("town-tables")).data;
export const LOOT = await snap("town-loot-pf2e");
export const LOOT_SF = await snap("town-loot-sf2e");

/** A fake system compendium: a document for every tg id of the dataset (under its made-up record id), named as the dataset row. */
export function fakePack(system, name, loot) {
  const byId = new Map();
  loot.keys.items.forEach((k, i) => {
    if (isTgId(k)) byId.set(fakeRecordId(k), i);
  });
  const doc = id => {
    const row = loot.data.items[byId.get(id)];
    const uuid = `Compendium.${system}.${name}.Item.${id}`;
    return {id, uuid, name: row[0], pack: `${system}.${name}`,
      toObject: () => ({_id: id, name: row[0], type: row[3] === "weapon" ? "weapon" : "equipment", folder: "x",
        system: {quantity: row[3] === "ammo" ? 10 : 1, level: {value: row[1]}}})};
  };
  return {
    documentName: "Item",
    metadata: {name, label: name, type: "Item", packageType: "system", packageName: system, system},
    calls: 0,
    async getDocuments(q) {
      this.calls++;
      return (q?._id__in ?? []).filter(id => byId.has(id)).map(doc);
    },
    async getDocument(id) { return byId.has(id) ? doc(id) : null; },
  };
}

/** Where the fake service locates each dataset's ids (a linked world's GM). */
const PF_IDS = new Set(LOOT.keys.items.filter(Boolean));
const SF_IDS = new Set(LOOT_SF.keys.items.filter(Boolean));
export const FAKE_IDS = installFakeIds({where: tg => (SF_IDS.has(tg) ? "sf2e.equipment" : PF_IDS.has(tg) ? "pf2e.equipment-srd" : null)});
export const recordOf = tg => fakeRecordId(tg);

export const PF_PACK = fakePack("pf2e", "equipment-srd", LOOT);
W.packs.push(PF_PACK);
// A module's pack of the same name must not be used for the system's keys.
W.packs.push({...fakePack("pf2e", "equipment-srd", LOOT), metadata: {name: "equipment-srd", type: "Item", packageType: "module", packageName: "other", system: "pf2e"}});

test("towns: the loot data names its items by Table Goblin ids only (data API v2); FNV-1a stays for seeds", () => {
  eq(M.fnv1a8(""), "811c9dc5");
  eq(M.fnv1a8("a"), "e40c292c");
  eq(M.parseKey, undefined, "the old record keys are gone");
  assert(LOOT.keys.items.every(isTgId), "every PF2e loot key is a tg id");
  assert(LOOT_SF.keys.items.some(k => k === null), "SF2e carries null keys (bot-built items)");
  assert(LOOT_SF.keys.items.every(k => k === null || isTgId(k)));
  eq(recordTg(fakeRecordId("tg-g-230636")), "tg-g-230636", "the harness's made-up record ids round-trip");
});

test("towns: the same seed and picks roll the same town and the same shelves; the town is the site generator's own", () => {
  const a = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "goblin42"});
  const b = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "goblin42"});
  eq(a, b);
  const raw = TGTownGen.rollTown(TABLES, "goblin42", {systems: ["pf2e"], level: a.level, size: a.size, theme: "", biome: "", people: ""});
  const strip = t => ({...t, picks: undefined, shops: t.shops.map(s => ({...s, stock: undefined}))});
  eq(strip(a), strip(raw), "the site's town for that seed, size and level");
  const c = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "goblin43"});
  assert(JSON.stringify(c) !== JSON.stringify(a), "another seed, another town");
  const picked = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "goblin42", size: "city", theme: "undead", biome: "swamp", people: "dwarf"});
  eq([picked.size, picked.theme, picked.biome, picked.people], ["city", "undead", "swamp", "dwarf"]);
  assert(picked.level >= 5 && picked.level <= 9, `a city's level: ${picked.level}`);
  const bad = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "x", theme: "no-such", size: "huge"});
  eq(bad.theme, "");
  assert(M.SIZES.includes(bad.size));
  assert(M.rollTown(TABLES, LOOT.data, "pf2e", {}).seed.length >= 6, "no input: a fresh seed");
});

test("towns: shelves follow the level cap, the kind's categories and rarity; services places sell no goods", () => {
  for (const seed of ["s1", "s2", "s3", "s4", "s5"]) {
    const town = M.rollTown(TABLES, LOOT.data, "pf2e", {seed, size: "city"});
    for (const shop of town.shops) {
      if (shop.kind === "services") {
        eq(shop.stock, []);
        continue;
      }
      assert(shop.stock.length >= 1, `${shop.kind} has stock`);
      const cats = LOOT.data.town.shopStock[shop.kind];
      for (const [i, qty] of shop.stock) {
        const it = LOOT.data.items[i];
        assert(it[1] <= town.level + shop.level_bonus, `${it[0]} level ${it[1]} over the cap`);
        assert(it[4] === "common" || (it[4] === "uncommon" && shop.stocks_uncommon), `${it[0]} is ${it[4]}`);
        assert(cats.includes(it[3]) || shop.subkind, `${it[0]} (${it[3]}) fits a ${shop.kind}`);
        assert(qty >= 1 && qty <= 5);
      }
    }
  }
});

test("towns: picker options come from the tables, per system", () => {
  const pf = M.pickerOptions(TABLES, "pf2e");
  const sf = M.pickerOptions(TABLES, "sf2e");
  assert(pf.themes.some(r => r.key === "high-fantasy") && !pf.themes.some(r => r.key === "sci-fi"));
  assert(sf.themes.some(r => r.key === "sci-fi") && !sf.themes.some(r => r.key === "high-fantasy"));
  assert(sf.biomes.some(r => r.key === "station") && !pf.biomes.some(r => r.key === "station"));
  assert(pf.people.some(r => r.key === "dwarf"));
  eq(M.money(150, "pf2e"), "1.5 gp");
  eq(M.money(30, "pf2e"), "3 sp");
  eq(M.money(100, "sf2e"), "10 credits");
});

test("towns: the settings tab sets the quick roll's default size and theme", async () => {
  _resetTownsTab();
  await TOWNS_TOOL.prepareTab({system: "pf2e"});
  const config = defaultConfig();
  eq(config.towns, {size: "town", theme: ""});
  const f = document.createElement("form");
  f.innerHTML = TOWNS_TOOL.renderTab(config, {canSave: true, system: "pf2e"});
  assert(f.querySelector('select[name="towns.theme"] option[value="undead"]'), "themes listed");
  f.querySelector('select[name="towns.size"]').value = "village";
  f.querySelector('select[name="towns.theme"]').value = "undead";
  TOWNS_TOOL.readTab(readForm(f), config);
  eq(migrateConfig(config).towns, {size: "village", theme: "undead"});
  eq(migrateConfig({schema: 1, towns: {size: "galaxy", theme: 3}}).towns, {size: "town", theme: ""}, "bad values fall back");
  eq(migrateConfig({}).access.towns, [4], "GM only until allowed");
});

test("towns: Roll a town with no input writes a journal and a Merchant per shop into the right folders", async () => {
  W.user.role = 4;
  await game.settings.set(ID, "config", {});
  const before = {j: W.journals.length, a: W.actors.length};
  const app = await W.api.open("towns");
  assert(app?.element, "the window opened");
  assert(W.controls().tokens.tools["tgt-towns"].visible, "a tool button for the GM");
  app.element.querySelector('[data-action="rollTown"]').click();
  for (let i = 0; i < 100 && !app.results.length; i++) await wait(20);
  eq(W.journals.length, before.j + 1, "one journal entry");
  const journal = W.journals.at(-1);
  const town = app.results[0];
  eq(journal.name, town.name, "named after the town, with its size");
  const rolledTown = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: journal.flags[ID].seed, size: "town"});
  eq(journal.name, `${rolledTown.name} (Town)`, "\"Elderstead (Town)\" style (owner 2026-12-01; the level until 0.5.3)");
  const shops = W.actors.slice(before.a);
  eq(shops.length, town.shops.length, "an actor per shop");
  eq(journal.pages.length, 1 + shops.length, "an overview page + a page per shop");
  eq(journal.pages[0].name, "Overview");
  eq(journal.pages.slice(1).map(p => p.name), shops.map(a => a.name));

  const folder = id => W.folders.find(f => f.id === id);
  const jf = folder(journal.folder);
  eq([jf.name, jf.folder, jf.type, jf.flags[ID].kind], ["Table Goblin Towns", null, "JournalEntry", "folder"], "the tool's own top-level folder");
  const af = folder(shops[0].folder);
  eq([af.name, folder(af.folder)?.name, folder(af.folder)?.folder], [town.name, "Table Goblin Towns", null]);

  const seedNow = journal.flags[ID].seed;
  const rolled = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: seedNow, size: "town"});
  eq(M.townTitle(rolled.name, rolled.size, rolled.level), town.name, "the journal's seed rolls the same town again");
  for (const [n, a] of shops.entries()) {
    eq(a.type, "loot");
    eq(a.system.lootSheetType, "Merchant");
    eq(a.ownership, {default: 0}, "hidden from players until the town is active");
    eq([a.flags[ID].marked, a.flags[ID].page, a.flags[ID].journal], [true, journal.pages[n + 1].id, journal.id]);
    assert(a.items.every(it => it.flags[ID].stock === true), "module stock is marked");
    assert(a.system.details.description.includes(rolled.shops[n].vendor.name), "vendor in the description");
    const stock = rolled.shops[n].stock;
    eq(a.items.length, stock.length, `${a.name}: every shelf item resolved`);
    a.items.forEach((it, k) => {
      const [idx, qty] = stock[k];
      eq(it.name, LOOT.data.items[idx][0]);
      eq(it._stats.compendiumSource, `${compendiumRef("pf2e.equipment-srd")}${fakeRecordId(LOOT.keys.items[idx])}`);
      eq(it.system.quantity, (LOOT.data.items[idx][3] === "ammo" ? 10 : 1) * qty);
      eq(it.folder, undefined, "no compendium folder on an embedded item");
    });
    if (stock.length) assert(journal.pages[n + 1].text.content.includes(`@UUID[${compendiumRef("pf2e.equipment-srd")}`), "item links");
    assert(journal.pages[n + 1].text.content.includes(`@UUID[${a.uuid}]`), "the page links its merchant");
  }
  assert(journal.pages[0].text.content.includes(seedNow), "the seed on the overview");
  eq(journal.ownership, {default: 2}, "players see the town's name (Foundry lists a journal entry at Observer)");
  eq(journal.pages.map(p => p.ownership.default), [-1, ...shops.map(() => 0)], "the overview inherits; shop pages hidden");
  assert(journal.sheet.rendered >= 1, "the journal opened");
  await app.close();
});

test("towns: the same seed and picks again make nothing new; the folders are reused", async () => {
  const opts = {seed: "same-seed", size: "village"};
  const first = await W.api.towns.roll(opts);
  const counts = {j: W.journals.length, a: W.actors.length, f: W.folders.length};
  const again = await W.api.towns.roll(opts);
  eq(again.existing, true);
  eq(again.journal.id, first.journal.id);
  eq([W.journals.length, W.actors.length, W.folders.length], [counts.j, counts.a, counts.f]);
  const other = await W.api.towns.roll({seed: "other-seed", size: "village"});
  eq(W.folders.length, counts.f + 1, "only the new town's actor folder; the root folders are reused");
  assert(other.journal.folder === first.journal.folder, "same Towns folder");
});

test("towns: a Player (even one let into the window) can't write documents", async () => {
  W.user.role = 1;
  W.user.isGM = false;
  W.notes.length = 0;
  eq(await W.api.towns.roll({seed: "p"}), undefined, "no access: refused");
  W.permissions.SETTINGS_MODIFY = true;
  await game.settings.set(ID, "config", {schema: 1, access: {towns: [1, 4]}});
  const n = W.journals.length;
  eq(await W.api.towns.roll({seed: "p"}), null);
  eq(W.journals.length, n);
  assert(W.notes.some(([, m]) => /Only a GM/.test(m)), JSON.stringify(W.notes));
  const app = await W.api.open("towns");
  assert(app.element.querySelector('[data-action="rollTown"]').disabled, "the button is disabled");
  await app.close();
  W.user.role = 4;
  W.user.isGM = true;
  await game.settings.set(ID, "config", {});
});

test("towns: ids are located (one call), documents come from the system's own pack (one query); unknown, other-system and old keys are missing", async () => {
  const calls = PF_PACK.calls;
  const located = FAKE_IDS.locate;
  const sf = LOOT_SF.keys.items.find(Boolean);
  const keys = [...LOOT.keys.items.slice(0, 3), null, sf, "tg-g-999999", "not-a-tg-id"];
  const {docs, missing} = await resolveItems(keys, [0, 1, 2, 3, 4, 5, 6], "pf2e");
  eq([...docs.keys()].sort(), [0, 1, 2]);
  eq([...missing].sort(), [3, 4, 5, 6]);
  eq(PF_PACK.calls, calls + 1);
  eq(FAKE_IDS.locate, located + 1);
  const uuids = await itemUuids(keys, [0, 4], "pf2e");
  eq([...uuids.keys()], [0], "another system's record gets no link");
  const unlinked = {locate: async () => new Map(), resolve: async () => new Map()};
  const off = await resolveItems(keys, [0, 1], "pf2e", unlinked);
  eq([...off.missing].sort(), [0, 1], "an unlinked world: every item is built plainly");
});

test("towns: SF2e -- town-loot-sf2e's items from the sf2e pack; null keys skipped with a note on the page and the actor", async () => {
  W.packs.push(fakePack("sf2e", "equipment", LOOT_SF));
  const nullIdx = LOOT_SF.keys.items.findIndex(k => k === null);
  const town = M.rollTown(TABLES, LOOT_SF.data, "sf2e", {seed: "station-9", size: "city", theme: "sci-fi"});
  const general = town.shops.find(s => s.kind !== "services");
  general.stock = [[nullIdx, 1], ...general.stock];     // force one bot-built item onto a shelf
  const out = await writeTown(town, {tables: TABLES, loot: LOOT_SF, system: "sf2e", labels: townLabels()});
  assert(out.skipped >= 1, "skipped counted");
  const n = town.shops.indexOf(general);
  const actor = out.actors[n];
  eq(actor.items.length, general.stock.length - 1);
  const name = LOOT_SF.data.items[nullIdx][0];
  assert(actor.system.details.description.includes(name), "the actor notes the skipped item");
  assert(out.journal.pages[n + 1].text.content.includes(name), "the shop page notes it");
  assert(out.journal.pages[n + 1].text.content.includes("credits") || !general.services.length, "credits for services");
  assert(actor.items.every(it => it._stats.compendiumSource.startsWith(`${compendiumRef("sf2e.equipment")}`)));
  eq(services.system, "pf2e", "the world stays PF2e (writeTown takes the system)");
});
