// Towns & Shops 0.3.1 in the fake world: the GM's region and the level in names, the ONE active town (players see every town's name;
// only the active town's shop pages and merchants; the GM's per-user grants kept), restock (module stock replaced by a fresh draw, the
// GM's own items kept, the shop page's list rewritten), the header buttons, the window's town list, and the 0.3.0 -> 0.3.1 migration
// of a town in the old "Table Goblin" > "Towns" layout (like the owner's Elderstead).

import {townLabels} from "../scripts/apps/towns.mjs";
import * as M from "../scripts/towns/town-model.mjs";
import {esc} from "../scripts/util/html.mjs";
import * as S from "../scripts/towns/town-state.mjs";
import {writeTown} from "../scripts/towns/town-writer.mjs";
import {compendiumRef, fakeRecordId} from "./fake-ids.mjs";
import {W} from "./main.test.mjs";
import {LOOT, TABLES} from "./towns.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const wait = ms => new Promise(r => setTimeout(r, ms));
const folder = id => W.folders.find(f => f.id === id);
const asGM = () => {
  W.user.role = 4;
  W.user.isGM = true;
  W.permissions.SETTINGS_MODIFY = true;
};
const vis = j => ({entry: j.ownership.default, pages: j.pages.map(p => p.ownership?.default), actors: S.townActors(j).map(a => a.ownership.default)});

test("0.3.1 towns: the GM's region nests the town (Journal and Actors), the size is in the names, the overview shows the region", async () => {
  asGM();
  const out = await W.api.towns.roll({seed: "region-one", size: "town", region: "  North   March "});
  const t = out.town;
  eq(t.gmRegion, "North March", "trimmed, one line");
  const name = `${t.name} (Town)`;
  eq(out.journal.name, name);
  const jf = folder(out.journal.folder);
  eq([jf.name, jf.type, folder(jf.folder)?.name, folder(jf.folder)?.folder], ["North March", "JournalEntry", "Table Goblin Towns", null]);
  const af = folder(out.actors[0].folder);
  eq([af.name, folder(af.folder)?.name, folder(folder(af.folder)?.folder)?.name], [name, "North March", "Table Goblin Towns"]);
  assert(out.journal.pages[0].text.content.includes("<strong>Region:</strong> North March"), "the region on the overview");
  const again = await W.api.towns.roll({seed: "region-two", size: "village", region: "North March"});
  eq(folder(again.journal.folder).id, jf.id, "the same region folder is reused");
  const none = await W.api.towns.roll({seed: "region-none", size: "village"});
  eq(folder(none.journal.folder).name, "Table Goblin Towns", "blank region: no region layer");
  eq(M.cleanRegion("x".repeat(80)).length, 60);
  eq(M.townTitle("Elderstead", "town", 4), "Elderstead (Town)");
});

test("0.3.1 towns: the window remembers the last region and lists the world's towns", async () => {
  asGM();
  const app = await W.api.open("towns");
  app.element.querySelector("details.tgt-town-picks").open = true;
  app.element.querySelector('input[name="region"]').value = "Gloomwood";
  app.element.querySelector('input[name="seed"]').value = "window-region";
  app.element.querySelector('[data-action="rollTown"]').click();
  for (let i = 0; i < 100 && app.results[0]?.seed !== "window-region"; i++) await wait(20);
  eq(game.settings.get(ID, "viewState").towns.region, "Gloomwood", "remembered for this user");
  await app.close();
  const again = await W.api.open("towns");
  eq(again.element.querySelector('input[name="region"]').value, "Gloomwood", "the next roll starts from it");
  const rows = [...again.element.querySelectorAll(".tgt-town-list li")];
  eq(rows.length, S.townJournals().length, "every town in the world");
  assert(rows.every(li => li.querySelector('[data-action="activateTown"]') && li.querySelector('[data-action="restockTown"]')));
  assert(again.element.querySelector(".tgt-active-line").textContent.includes("No active town"));
  again.element.querySelector('input[name="region"]').value = "";
  again.readPicks();
  await again.close();
});

test("0.3.1 towns: ONE active town -- players get its shop pages and merchants; activating another hides the first; GM grants kept", async () => {
  asGM();
  const a = (await W.api.towns.roll({seed: "active-a", size: "town"})).journal;
  const b = (await W.api.towns.roll({seed: "active-b", size: "town"})).journal;
  const shopsA = S.townActors(a);
  assert(shopsA.length >= 1);
  shopsA[0].ownership.u2 = 3;                                   // the GM gave one player Owner by hand
  eq(vis(a), {entry: 2, pages: [-1, ...shopsA.map(() => 0)], actors: shopsA.map(() => 0)}, "inactive: the name only");

  eq((await W.api.towns.activate(a)).id, a.id);
  eq(game.settings.get(ID, "activeTown"), a.flags[ID].key);
  eq(vis(a), {entry: 2, pages: [-1, ...shopsA.map(() => -1)], actors: shopsA.map(() => 2)}, "active: shop pages + merchants (Observer)");
  eq(shopsA[0].ownership, {default: 2, u2: 3}, "only the default level changed");
  eq(W.api.towns.active()?.id, a.id);

  await W.api.towns.activate(b.flags[ID].key);                  // by key
  eq(vis(a).actors, shopsA.map(() => 0), "the previous town is inactive again");
  eq(vis(a).pages.slice(1), shopsA.map(() => 0));
  eq(vis(b).actors, S.townActors(b).map(() => 2));
  eq([a.flags[ID].active, b.flags[ID].active], [false, true]);
  assert(W.api.towns.list().filter(r => r.active).length === 1, "one active town");

  await W.api.towns.activate(b.uuid);                           // by uuid: still the one
  await W.api.towns.deactivate();
  eq(game.settings.get(ID, "activeTown"), "");
  eq(vis(b).actors, S.townActors(b).map(() => 0));
  eq(await W.api.towns.activate("town:pf2e:nope"), null, "no such town");
});

test("0.3.1 towns: only a GM changes towns (a Player let into the tool is refused)", async () => {
  const j = S.townJournals()[0];
  W.user.role = 1;
  W.user.isGM = false;
  W.notes.length = 0;
  eq(await W.api.towns.activate(j), undefined, "no tool access: refused");
  await game.settings.set(ID, "config", {schema: 1, access: {towns: [1, 4]}});
  eq(await W.api.towns.activate(j), null);
  eq(await W.api.towns.restockTown(j), null);
  eq(game.settings.get(ID, "activeTown"), "");
  assert(W.notes.some(([, m]) => /Only a GM can change towns/.test(m)), JSON.stringify(W.notes));
  asGM();
  await game.settings.set(ID, "config", {});
});

test("0.3.1 restock: module stock replaced by a fresh draw (sold-out items back), the GM's own items kept, the page's list rewritten", async () => {
  asGM();
  const out = await W.api.towns.roll({seed: "restock-me", size: "city"});
  const n = out.town.shops.findIndex(s => s.kind !== "services" && s.stock.length >= 3);
  const actor = out.actors[n];
  const gmItem = await actor.createEmbeddedDocuments("Item", [{name: "Grandma's Ladle", type: "equipment", system: {quantity: 1}}]);
  const sold = actor.items.find(it => it.flags?.[ID]?.stock);
  await actor.deleteEmbeddedDocuments("Item", [sold.id]);       // a player bought the last one
  const spec = actor.flags[ID].spec;
  const before = actor.items.filter(it => it.flags?.[ID]?.stock).map(it => it._stats.compendiumSource);
  const expected = M.restockShelves(TABLES, LOOT.data, spec, out.town.level, "fixed-draw");
  const r = await W.api.towns.restock(actor, {seed: "fixed-draw"});
  eq(r.added, expected.length);
  const stock = actor.items.filter(it => it.flags?.[ID]?.stock);
  eq(stock.map(it => it.name), expected.map(([i]) => LOOT.data.items[i][0]), "exactly the fresh draw");
  eq(stock.map(it => it.system.quantity), expected.map(([i, q]) => (LOOT.data.items[i][3] === "ammo" ? 10 : 1) * q), "quantities reset");
  assert(actor.items.some(it => it.id === gmItem[0].id), "the GM's own item stays");
  const page = out.journal.pages.find(p => p.id === actor.flags[ID].page);
  for (const it of stock) assert(page.text.content.includes(`@UUID[${it._stats.compendiumSource}]{${esc(it.name)}}`), `${it.name} listed`);
  for (const it of before) {
    if (!stock.some(s => s._stats.compendiumSource === it)) assert(!page.text.content.includes(`@UUID[${it}]`), "an old item left the list");
  }
  eq((page.text.content.match(/<h2>Stock<\/h2>/g) ?? []).length, 1, "one stock list");
  assert(page.text.content.includes(out.town.shops[n].vendor.name), "the vendor stays on the page");
  assert(actor.flags[ID].restocked > 0);
  const same = M.restockShelves(TABLES, LOOT.data, spec, out.town.level, "fixed-draw");
  eq(same, expected, "a fixed seed draws the same (tests); no seed draws fresh");
  const draws = new Set(Array.from({length: 4}, () => JSON.stringify(M.restockShelves(TABLES, LOOT.data, spec, out.town.level))));
  assert(draws.size > 1, "unseeded restocks are random");

  const all = await W.api.towns.restockTown(out.journal, {seed: "whole-town"});
  eq(all.length, out.actors.length, "every merchant of the town");
  assert(actor.items.some(it => it.id === gmItem[0].id), "still kept");
  for (const a of out.actors) assert(a.items.filter(it => it.flags?.[ID]?.stock).length <= 24);
});

test("0.3.1 header buttons (GM only): Restock on a merchant's sheet (v1 and v2 hooks), Activate / Restock all on a town's journal", async () => {
  asGM();
  const j = S.townJournals().find(x => x.flags[ID].system === "pf2e");
  const actor = S.townActors(j)[0];
  const v1 = [];
  W.hooksFor("getActorSheetHeaderButtons").forEach(h => h({actor, document: actor}, v1));
  eq(v1.map(b => b.label), ["Restock"]);
  const v2 = [];
  W.hooksFor("getHeaderControlsApplicationV2").forEach(h => h({document: j}, v2));
  eq(v2.map(c => c.label), ["Activate", "Restock all shops"]);
  await v2[0].onClick();
  await wait(20);
  eq(S.activeTownKey(), j.flags[ID].key, "the header toggle activates");
  const v2b = [];
  W.hooksFor("getHeaderControlsApplicationV2").forEach(h => h({document: j}, v2b));
  eq(v2b[0].label, "Deactivate");
  await v2b[0].onClick();
  await wait(20);
  eq(S.activeTownKey(), "");
  const none = [];
  W.hooksFor("getActorSheetHeaderButtons").forEach(h => h({actor: {flags: {}, getFlag: () => undefined}}, none));
  eq(none, [], "not a town merchant: nothing");
  W.user.isGM = false;
  const player = [];
  W.hooksFor("getActorSheetHeaderButtons").forEach(h => h({actor}, player));
  eq(player, [], "players get no button");
  asGM();
});

test("0.3.1 window: Activate from the town list marks the active town", async () => {
  asGM();
  const app = await W.api.open("towns");
  const key = S.townJournals()[0].flags[ID].key;
  app.element.querySelector(`li[data-town-key="${key}"] [data-action="activateTown"]`).click();
  for (let i = 0; i < 100 && S.activeTownKey() !== key; i++) await wait(20);
  await wait(30);
  const li = app.element.querySelector(`li[data-town-key="${key}"]`);
  assert(li.classList.contains("tgt-town-active") && li.querySelector('[data-action="deactivateTown"]'), li.outerHTML);
  assert(app.element.querySelector(".tgt-active-line").textContent.includes("Active town:"));
  li.querySelector('[data-action="deactivateTown"]').click();
  for (let i = 0; i < 100 && S.activeTownKey(); i++) await wait(20);
  await app.close();
});

test("0.3.1 migration: a 0.3.0 town (old Table Goblin > Towns layout, no marks) moves, gets its title and 0.3.1 visibility; old folders handled", async () => {
  asGM();
  // Build a town as 0.3.0 left it.
  const town = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "elderstead-like", size: "town"});
  const out = await writeTown(town, {tables: TABLES, loot: LOOT, system: "pf2e", labels: townLabels()});
  const j = out.journal;
  const oldRoot = await Folder.create({name: "Table Goblin", type: "JournalEntry", folder: null});              // 0.3.0: no flags
  const oldTowns = await Folder.create({name: "Towns", type: "JournalEntry", folder: oldRoot.id, flags: {[ID]: {kind: "folder"}}});
  j.folder = oldTowns.id;
  j.name = town.name;
  j.ownership = {default: 0};
  for (const p of j.pages) delete p.ownership;
  for (const k of ["vis", "pages", "name", "region"]) delete j.flags[ID][k];
  const af = folder(out.actors[0].folder);
  af.name = town.name;
  for (const a of out.actors) {
    for (const k of ["marked", "spec", "page", "journal", "level", "system"]) delete a.flags[ID][k];
    for (const it of a.items) delete it.flags[ID];
  }
  const gmScreen = await JournalEntry.create({name: "Table Goblin GM Screen", folder: oldRoot.id, pages: [], flags: {[ID]: {key: "gm-screen-pf2e"}}});
  const mine = await JournalEntry.create({name: "My notes", folder: null, pages: []});
  const myFolder = await Folder.create({name: "Table Goblin", type: "Actor", folder: null});                 // not a journal folder: untouched

  const report = await S.migrateWorld({force: true});
  eq(folder(j.folder)?.name, "Table Goblin Towns", "moved into the tool's own folder");
  eq(folder(j.folder)?.folder, null);
  eq(j.name, `${town.name} (Town)`);
  eq(af.name, `${town.name} (Town)`, "the town's Actors folder too");
  eq(vis(j), {entry: 2, pages: [-1, ...out.actors.map(() => 0)], actors: out.actors.map(() => 0)}, "inactive visibility");
  eq(gmScreen.folder, null, "the GM Screen journal at the top level");
  eq(mine.folder, null);
  assert(!W.folders.includes(oldTowns), "the module's own empty folder is deleted");
  assert(W.folders.includes(oldRoot), "an unmarked folder is never deleted");
  eq(report.leftEmpty, ["Table Goblin"]);
  assert(W.notes.some(([, m]) => /old journal folders \(Table Goblin\) are empty/.test(m)), "the GM is told");
  assert(W.folders.includes(myFolder));
  eq(await S.migrateWorld(), null, "once per world");

  // Restock the 0.3.0 merchant: items its page lists are module stock; the GM's own are kept.
  const actor = out.actors.find((a, n) => town.shops[n].stock.length >= 2);
  const n = actor.flags[ID].shop;
  const handPicked = await actor.createEmbeddedDocuments("Item", [{name: "Hand-picked Rope", type: "equipment", system: {quantity: 1},
    _stats: {compendiumSource: `${compendiumRef("pf2e.equipment-srd")}NOTONTHEPAGE0000`}}]);
  const listed = M.stockUuids(S.townJournals().find(x => x.id === j.id).pages[n + 1].text.content);
  eq(listed.size, new Set(town.shops[n].stock.map(([i]) => `${compendiumRef("pf2e.equipment-srd")}${fakeRecordId(LOOT.keys.items[i])}`)).size);
  const r = await W.api.towns.restock(actor, {seed: "legacy"});
  eq(r.removed, town.shops[n].stock.length, "every listed item counted as stock");
  assert(actor.items.some(it => it.id === handPicked[0].id), "the GM's item stays");
  eq(actor.flags[ID].marked, true, "marked from now on");
  eq(actor.flags[ID].spec, M.shopSpec(town.shops[n]), "the shop's rules from the town's seed");
  assert(actor.items.filter(it => it.id !== handPicked[0].id).every(it => it.flags[ID].stock));
});

test("0.3.1 restock rules: isModuleStock and the page's stock section", () => {
  const o = {moduleId: ID, marked: true};
  eq(M.isModuleStock({flags: {[ID]: {stock: true}}}, o), true);
  eq(M.isModuleStock({_stats: {compendiumSource: `${compendiumRef("pf2e.x")}a`}}, o), false, "a marked merchant: unmarked = the GM's");
  const legacy = new Set([`${compendiumRef("pf2e.x")}a`]);
  eq(M.isModuleStock({_stats: {compendiumSource: `${compendiumRef("pf2e.x")}a`}}, {moduleId: ID, marked: false, legacy}), true);
  eq(M.isModuleStock({_stats: {compendiumSource: `${compendiumRef("pf2e.x")}b`}}, {moduleId: ID, marked: false, legacy}), false);
  eq(M.isModuleStock({_stats: {compendiumSource: `${compendiumRef("pf2e.x")}b`}}, {moduleId: ID, marked: false, system: "pf2e"}), true,
    "no page left: anything from the system's compendium");
  eq(M.isModuleStock({name: "homebrew"}, {moduleId: ID, marked: false, system: "pf2e"}), false);
  const L = townLabels();
  const html = "<p>vendor</p><h2>Stock</h2><ul><li>Old</li></ul><p class=\"tgt-hint\">" + L.skipped + " Thing</p><p>GM note</p>";
  const next = M.replaceStockSection(html, [{name: "New", uuid: `${compendiumRef("pf2e.x")}n`, qty: 2}], [], L);
  eq(next, `<p>vendor</p><h2>Stock</h2><ul><li>2 &times; @UUID[${compendiumRef("pf2e.x")}n]{New}</li></ul><p>GM note</p>`);
  eq(M.replaceStockSection("<p>only</p>", [], ["Gone"], L), `<p>only</p><p class="tgt-hint">${esc(L.skipped)} Gone</p>`);
  eq(M.replaceStockSection(next.replace("<h2>Stock</h2>", "<h2>Stock</h2>"), [], [], L), "<p>vendor</p><p>GM note</p>", "an empty shelf: no list");
});

// ---------- 0.5.4 (owner 2026-12-01): size titles, region colors, fewer repeats ----------

test("0.5.4 titles: the size (Village / Town / City / Metro) replaces the level; no size -> from the level; neither -> the name", () => {
  eq(["village", "town", "city", "metropolis"].map(s => M.townTitle("Elderstead", s, 1)),
    ["Elderstead (Village)", "Elderstead (Town)", "Elderstead (City)", "Elderstead (Metro)"]);
  eq([0, 1, 2, 4, 5, 9, 10, 20, 25].map(l => M.sizeForLevel(l)),
    ["village", "village", "town", "town", "city", "city", "metropolis", "metropolis", "metropolis"], "the generator's size ladder");
  eq(M.townTitle("Elderstead", undefined, 12), "Elderstead (Metro)");
  eq(M.townTitle("Elderstead", "", undefined), "Elderstead");
  eq(M.baseName("Elderstead (Lv4)"), "Elderstead");
  eq(M.baseName("Elderstead (City)"), "Elderstead");
  eq(M.baseName("Elderstead (Old)"), "Elderstead (Old)");
});

test("0.5.4 region colors: a fixed palette by a stable hash; the same region has the same color in Journal and Actors", async () => {
  asGM();
  const names = ["North March", "Gloomwood", "The Low Fens", "Saltmarsh Reach", "Ember Vale", "Cinder Coast", "Frostholm", "Greyhills"];
  assert(names.every(n => M.REGION_COLORS.includes(M.regionColor(n))), "palette colors only");
  eq(M.regionColor("  north march "), M.regionColor("North March"), "trimmed, case-blind");
  assert(new Set(names.map(M.regionColor)).size >= 5, "regions spread over the palette");
  assert(!M.REGION_COLORS.includes("#2f6b3a"), "never the root folders' green");
  const out = await W.api.towns.roll({seed: "color-one", size: "village", region: "Cinder Coast"});
  const jf = folder(out.journal.folder);
  const af = folder(folder(out.actors[0].folder).folder);
  eq([jf.name, af.name], ["Cinder Coast", "Cinder Coast"]);
  eq([jf.color, af.color], [M.regionColor("Cinder Coast"), M.regionColor("Cinder Coast")]);
  eq(folder(jf.folder).color, "#2f6b3a", "the root stays green");
  eq(folder(out.actors[0].folder).color, "#2f6b3a", "the town's own Actors folder stays green");
});

test("0.5.4 migration: '(LvN)' towns get their size title, region folders their color; a GM-renamed town is left; once per world", async () => {
  asGM();
  const a = await W.api.towns.roll({seed: "mig054-a", size: "city", region: "Frostholm"});
  const b = await W.api.towns.roll({seed: "mig054-b", size: "village"});
  const c = await W.api.towns.roll({seed: "mig054-c", size: "town"});
  const d = await W.api.towns.roll({seed: "mig054-d", size: "town"});
  const fa = folder(a.actors[0].folder);
  // As 0.5.3 left them: level titles, green region folders.
  a.journal.name = `${a.town.name} (Lv${a.town.level})`;
  fa.name = `${a.town.name} (Lv${a.town.level})`;
  folder(a.journal.folder).color = "#2f6b3a";
  folder(fa.folder).color = "#2f6b3a";
  b.journal.name = `${b.town.name} (Lv${b.town.level})`;
  delete b.journal.flags[ID].size;                                         // no size stored: from the level
  c.journal.name = "Our Home Town";                                        // the GM's own name
  d.journal.name = `${d.town.name} (Lv3)`;
  delete d.journal.flags[ID].size;
  delete d.journal.flags[ID].level;                                        // neither: left, logged
  await game.settings.set(ID, "migrations", {layout031: 1});
  const report = await S.migrateWorld();
  eq(a.journal.name, `${a.town.name} (City)`);
  eq(fa.name, `${a.town.name} (City)`, "its Actors folder, found by the town's key");
  eq(b.journal.name, `${b.town.name} (Village)`, "level 0-1: Village");
  eq(c.journal.name, "Our Home Town");
  eq(d.journal.name, `${d.town.name} (Lv3)`);
  assert(report.untitled.includes(`${d.town.name} (Lv3)`));
  eq(report.retitled, 3);
  eq(folder(a.journal.folder).color, M.regionColor("Frostholm"));
  eq(folder(fa.folder).color, M.regionColor("Frostholm"));
  assert(report.colored >= 2);
  eq(report.moved, 0, "the 0.3.1 layout step did not run again");
  assert(game.settings.get(ID, "migrations").titles054 > 0);
  eq(await S.migrateWorld(), null, "once per world");
  eq(S.resolveTown(a.journal.flags[ID].key), a.journal, "still found by its key");
});

test("0.5.4 repeats: a new town avoids the world's law / vibe lines and shop names when the tables have others", async () => {
  const one = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "repeat-check", size: "city"});
  const used = {lines: M.noteRows(TABLES, one.notes), shops: one.shops.map(s => s.name)};
  eq(used.lines.length, 2, "one vibe and one law line");
  const two = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "repeat-check", size: "city"});
  const kinds = two.shops.map(M.shopSpec);
  const stock = two.shops.map(s => s.stock);
  M.avoidRepeats(TABLES, two, "pf2e", used);
  assert(M.noteRows(TABLES, two.notes).every(t => !used.lines.includes(t)), "fresh law and vibe lines");
  eq(M.noteRows(TABLES, two.notes).length, 2);
  const low = used.shops.map(s => s.toLowerCase());
  assert(two.shops.every(s => !low.includes(s.name.toLowerCase())), "fresh shop names");
  eq(new Set(two.shops.map(s => s.name)).size, two.shops.length, "no two alike in the town");
  eq(two.shops.map(M.shopSpec), kinds, "kinds and wealth stay the seed's");
  eq(two.shops.map(s => s.stock), stock, "shelves stay the seed's");
  const same = M.rollTown(TABLES, LOOT.data, "pf2e", {seed: "repeat-check", size: "city"});
  M.avoidRepeats(TABLES, same, "pf2e", {});
  eq(same.notes, one.notes, "nothing used: nothing changes");

  // Eight towns in a row, each avoiding the ones before (as the module's Roll does against the world).
  const seen = {lines: [], shops: []};
  for (let i = 0; i < 8; i++) {
    const t = M.avoidRepeats(TABLES, M.rollTown(TABLES, LOOT.data, "pf2e", {seed: `spread-${i}`, size: "town"}), "pf2e", seen);
    const rows = M.noteRows(TABLES, t.notes);
    eq(rows.length, 2, "a vibe and a law line");
    assert(rows.every(r => !seen.lines.includes(r)), `town ${i}: no law or vibe line an earlier town has`);
    assert(t.shops.every(s => !seen.shops.map(x => x.toLowerCase()).includes(s.name.toLowerCase())), `town ${i}: no shop name again`);
    seen.lines.push(...rows);
    seen.shops.push(...t.shops.map(s => s.name));
  }

  // In the world: the Roll button uses the world's towns (the journals' notes flag, or the overview page for an older town). The
  // harness may serve a saved copy of an older table revision, so the rows come from the tables the module loaded.
  asGM();
  const T = (await S.loadTownData("pf2e")).tables;
  const first = await W.api.towns.roll({seed: "world-repeat", size: "town"});
  const second = await W.api.towns.roll({seed: "world-repeat", size: "city"});
  const r1 = M.noteRows(T, first.journal.flags[ID].notes);
  const r2 = M.noteRows(T, second.journal.flags[ID].notes);
  eq([r1.length, r2.length], [2, 2]);
  // (A saved copy of an older revision has 5 untargeted law lines, all used by the harness's earlier towns: nothing to switch to.)
  if (T.revision === TABLES.revision) assert(r2.every(t => !r1.includes(t)), "the second town's lines differ from the first's");
  const n1 = first.actors.map(a => a.name.toLowerCase());
  assert(second.actors.every(a => !n1.includes(a.name.toLowerCase())), "and its shop names");
  assert(first.journal.pages[0].text.content.includes(esc(first.journal.flags[ID].notes)), "the overview shows the notes it stores");
  delete first.journal.flags[ID].notes;                                    // a 0.5.3 town: read from its overview page
  assert(r1.every(t => S.usedInWorld(T).lines.includes(t)));
});
