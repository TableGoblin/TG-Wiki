// Treasure Planner (0.5.0): the site planner's pure rules over the bundled town-loot datasets (GM Core's Party Treasure by Level, the
// per-level treasure tables, Starfinder's random items by level), the split and re-split, the site's / bot's plan file both ways, and
// the world end to end through the real main.mjs: the window's roll (one plan per level in the world setting), 🎲, rename, give a list
// to a character (compendium items + coin) and to a new loot actor (Actors > Table Goblin Treasure), never twice, mark given / not
// given, a re-split that keeps given lists, players who can look but not change, and the settings tab.

import {TREASURE_TOOL} from "../scripts/apps/treasure-tab.mjs";
import {renderTreasure} from "../scripts/apps/treasure.mjs";
import {defaultConfig, migrateConfig} from "../scripts/settings/config.mjs";
import {readForm} from "../scripts/settings/panel-views.mjs";
import * as M from "../scripts/treasure/treasure-model.mjs";
import {NEW_LOOT, getPlan, partyDefaults, recipients} from "../scripts/treasure/treasure-state.mjs";
import TGRandom from "../scripts/vendor/tg-random.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";
import {LOOT, LOOT_SF} from "./towns.test.mjs";
import {compendiumRef} from "./fake-ids.mjs";

const ID = "pf2e-table-goblin-tools";
const wait = ms => new Promise(r => setTimeout(r, ms));
const PF = LOOT.data;
const SF = LOOT_SF.data;
const seeded = seed => {
  const r = new TGRandom(seed);
  return () => r.below(1048576) / 1048576;
};
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await wait(10);
  }
  return null;
}
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

test("treasure: GM Core's budget by level (items by level, coin by party size) and money as the site shows it", () => {
  const b = M.budget(PF, 3, 4);
  eq(b, {level: 3, players: 4, permanent: 4, consumable: 6, coin: 12000, total: 50000});
  eq(M.currency(PF, 3, 5), 150, "one more player: per_extra_pc more coin");
  eq(M.currency(PF, 3, 1), 30);
  eq(M.budget(PF, 3, 6).permanent, 4, "party size never changes the items");
  eq(M.budget(PF, 21, 4), null);
  eq(M.gp(12050, "pf2e"), "120.5 gp");
  eq(M.gp(5, "pf2e"), "0.05 gp");
  eq(M.gp(12000, "sf2e"), "1,200 credits", "Starfinder: Party Treasure x10 in credits (1 credit = 1 sp)");
  eq(M.coinsFor(12345, "pf2e"), {gp: 123, sp: 4, cp: 5});
  eq(M.coinsFor(12000, "pf2e"), {gp: 120});
  eq(M.coinsFor(12000, "sf2e"), {credits: 1200});
  eq(M.partyFrom([{level: 3}, {level: 4}, {level: 4}]), {level: 4, players: 3});
  eq(M.partyFrom([]), null);
  eq(M.normalizeInputs({level: 40, players: 0, encounters: "x"}), {level: 20, players: 1, encounters: 6, uncommon: false, rare: false});
});

test("treasure: a PF2e roll fills every slot from the level's tables, keeps the coin, splits it evenly; rarity rules hold", () => {
  for (const seed of ["a", "b", "c", "d"]) {
    const plan = M.rollPlan(PF, "pf2e", {level: 5, players: 4, encounters: 4}, seeded(seed));
    const items = plan.encounters.flatMap(e => e.items);
    const b = M.budget(PF, 5, 4);
    eq(items.length, b.permanent + b.consumable, "one item per slot");
    eq(items.filter(i => i.kind === "permanent").length, b.permanent);
    eq(sum(plan.encounters, e => e.coin), b.coin, "the coin is all there");
    eq(plan.coin, b.coin);
    for (const e of plan.encounters) eq(e.value, e.coin + sum(e.items, i => i.price), "each list's value");
    for (const it of items) {
      if (it.estimate) {
        eq(it.idx, -1);
        continue;
      }
      const row = PF.items[it.idx];
      eq([row[0], row[1], row[2]], [it.name, it.level, it.price], "idx points at the dataset row");
      eq(row[4], "common", "no uncommon or rare unless allowed");
      assert(PF.treasure.tables[`${it.table}-${it.kind}`].results.some(r => r[3] === it.idx), `${it.name} is on its table`);
    }
    const values = plan.encounters.map(e => e.value);
    assert(Math.max(...values) - Math.min(...values) <= Math.max(...items.map(i => i.price)) + 100, `balanced: ${values}`);
    eq(plan.encounters.map(e => e.label), ["Encounter 1", "Encounter 2", "Encounter 3", "Encounter 4"]);
    eq(new Set(plan.encounters.map(e => e.id)).size, 4, "list ids");
    eq(plan.name, "Level 5 treasure");
  }
  const same = [M.rollPlan(PF, "pf2e", {level: 7}, seeded("z")), M.rollPlan(PF, "pf2e", {level: 7}, seeded("z"))]
    .map(p => p.encounters.map(e => e.items.map(i => i.name)));
  eq(same[0], same[1], "a seeded rng gives the same items");
  let sawUncommon = false;
  for (let s = 0; s < 30 && !sawUncommon; s++) {
    const p = M.rollPlan(PF, "pf2e", {level: 10, uncommon: true}, seeded(`u${s}`));
    sawUncommon = p.encounters.some(e => e.items.some(i => i.rarity === "uncommon"));
  }
  assert(sawUncommon, "uncommon items turn up once allowed");
});

test("treasure: Starfinder slots are random Starfinder items of the slot's level and kind (no tables)", () => {
  const plan = M.rollPlan(SF, "sf2e", {level: 4, players: 4, encounters: 3}, seeded("sf"));
  const items = plan.encounters.flatMap(e => e.items);
  assert(items.length >= 8, `${items.length} items`);
  for (const it of items) {
    const row = SF.items[it.idx];
    eq(it.sys, "sf2e");
    eq(row[0], it.name);
    assert(row[1] <= it.table, `${it.name} level ${row[1]} <= ${it.table}`);
    eq(M.isConsumableRow(row), it.kind === "consumable", `${it.name} kind`);
    eq(row[4], "common");
  }
});

test("treasure: re-split keeps given lists as they are; a new party size changes the coin only; one item rolls again", () => {
  const plan = M.rollPlan(PF, "pf2e", {level: 3, players: 4, encounters: 6}, seeded("r"));
  plan.encounters[1].given = true;
  plan.encounters[1].label = "Mill cellar";
  const kept = JSON.stringify(plan.encounters[1]);
  const ids = plan.encounters.map(e => e.id);
  const items = plan.encounters.flatMap(e => e.items).length;
  M.resplitPlan(plan, 3);
  eq(plan.encounters.length, 3);
  eq(JSON.stringify(plan.encounters[0]), kept, "the given list first, untouched");
  eq(plan.encounters.flatMap(e => e.items).length, items, "no item lost");
  eq(sum(plan.encounters, e => e.coin), plan.coin);
  eq(plan.encounters.slice(1).map(e => e.id), [ids[0], ids[2]], "open lists keep their ids by position");
  M.resizeParty(plan, PF, 6);
  eq(plan.coin, M.currency(PF, 3, 6) * 100);
  eq(sum(plan.encounters, e => e.coin), plan.coin);
  eq(JSON.stringify(plan.encounters[0]), kept);
  const li = 1;
  const before = plan.encounters[li].items[0];
  const fresh = M.rerollItem(plan, li, 0, PF, "pf2e", {}, seeded("again"));
  assert(fresh && fresh.kind === before.kind && fresh.table === before.table, "same kind and table");
  eq(plan.encounters[li].value, plan.encounters[li].coin + sum(plan.encounters[li].items, i => i.price));
  eq(M.rerollItem(plan, 0, 0, PF, "pf2e"), null, "never on a given list");
});

test("treasure: the site's plan file both ways (items by name; given lists; idx found again); plan text", () => {
  const plan = M.rollPlan(PF, "pf2e", {level: 4, players: 5, encounters: 3}, seeded("file"));
  plan.name = "Road to Otari";
  plan.encounters[2].given = true;
  const {data, name} = M.planToFile(plan, "pf2e");
  eq(name, "level-4-treasure.tgtreasure.json");
  eq([data.format, data.version, data.systems], ["tablegoblin-treasure", 1, ["pf2e"]]);
  assert(!JSON.stringify(data).includes("idx"), "the file carries no dataset indexes");
  const back = M.planFromFile(JSON.parse(JSON.stringify(data)), PF, "pf2e");
  eq([back.name, back.level, back.players, back.encounters.length], ["Road to Otari", 4, 5, 3]);
  eq(back.encounters.map(e => e.given), [false, false, true]);
  eq(back.encounters.map(e => e.id), plan.encounters.map(e => e.id));
  eq(back.encounters.flatMap(e => e.items.map(i => i.idx)), plan.encounters.flatMap(e => e.items.map(i => i.idx)), "idx by name");
  eq(back.encounters.map(e => e.coin), plan.encounters.map(e => e.coin));
  let bad = null;
  try { M.planFromFile({format: "nope"}, PF, "pf2e"); } catch (err) { bad = err.message; }
  assert(/treasure plan file/.test(bad ?? ""), bad);
  const L = {level: "level", players: "players", encounters: "encounters", encounter: "Encounter", about: "about", given: "given",
    consumable: "consumable", permanent: "permanent", coin: "Coin"};
  const text = M.planText(plan, "pf2e", L);
  assert(text.startsWith("Road to Otari: level 4, 5 players, 3 encounters"), text.slice(0, 80));
  assert(text.includes("-- given") && text.includes("  - Coin: "), text);
});

// ---------------------------------------------------------------------------------------------------- the world

const asGM = () => {
  W.user.role = 4;
  W.user.isGM = true;
  W.permissions.SETTINGS_MODIFY = true;
};

let VALEROS = null;
let KYRA = null;
let PARTY = null;

async function setupParty() {
  VALEROS = await Actor.create({name: "Valeros", type: "character", hasPlayerOwner: true, level: 3});
  KYRA = await Actor.create({name: "Kyra", type: "character", hasPlayerOwner: true, level: 4});
  PARTY = await Actor.create({name: "The Party", type: "party"});
  PARTY.members = [VALEROS, KYRA];
  W.game.actors.party = PARTY;
}

function cleanupWorld() {
  for (const a of [...W.actors]) {
    if (a === VALEROS || a === KYRA || a === PARTY || a.flags?.[ID]?.kind === "treasure-loot") W.actors.splice(W.actors.indexOf(a), 1);
  }
  delete W.game.actors.party;
}

const click = (app, selector) => {
  const el = app.element.querySelector(selector);
  assert(el, `no ${selector} in the window`);
  el.click();
};
const change = (app, selector, value) => {
  const el = app.element.querySelector(selector);
  assert(el, `no ${selector} in the window`);
  if (el.type === "checkbox") el.checked = value;
  else el.value = String(value);
  el.dispatchEvent(new Event("change", {bubbles: true}));
};

test("treasure world: the party's level and size are the defaults; the recipients are the party, its characters and a new loot actor", async () => {
  asGM();
  await setupParty();
  eq(partyDefaults(), {level: 4, players: 2}, "the rounded average level (3.5 -> 4) and the head count");
  eq(recipients().map(r => [r.group, r.label]), [["party", "The Party"], ["character", "Kyra"], ["character", "Valeros"], ["loot", "A new loot actor"]]);
  delete W.game.actors.party;
  PARTY.type = "group";
  eq(partyDefaults(), {level: 4, players: 2}, "no party actor: the player characters");
  PARTY.type = "party";
  W.game.actors.party = PARTY;
});

test("treasure world: roll in the window, one plan per level in the world, 🎲, rename, players and encounters re-split", async () => {
  asGM();
  await game.settings.set(ID, "treasurePlans", {plans: {}});
  await W.game.settings.set(ID, "viewState", {});
  const app = await W.api.open("treasure");
  assert(app?.element, "opened");
  eq(app.element.querySelector('input[name="level"]').value, "4", "the party's level");
  eq(app.element.querySelector('input[name="players"]').value, "2", "the party's size");
  assert(app.element.textContent.includes("No plan for level 4"), "no plan yet");
  change(app, 'input[name="level"]', 3);
  await until(() => app.element.querySelector('input[name="level"]').value === "3");
  change(app, 'input[name="encounters"]', 4);
  await until(() => app.inputs.encounters === 4);
  app.rng = seeded("window");
  click(app, '[data-action="rollTreasure"]');
  const plan = await until(() => getPlan(3));
  assert(plan, "stored in the world setting");
  eq([plan.level, plan.players, plan.encounters.length], [3, 2, 4]);
  eq(plan.coin, M.currency(PF, 3, 2) * 100, "two players' coin");
  await until(() => app.element.querySelectorAll(".tgt-treasure-list").length === 4);
  await until(() => !app.busy && !app.element.querySelector('[data-action="reroll"][disabled]'));
  eq(app.element.querySelectorAll(".tgt-treasure-list").length, 4);
  const link = app.element.querySelector('.tgt-treasure-list [data-action="openDoc"]');
  assert(link?.dataset.uuid.startsWith(`${compendiumRef("pf2e.equipment-srd")}`), link?.dataset.uuid);

  const first = getPlan(3).encounters[0];
  click(app, `[data-action="reroll"][data-list="${first.id}"][data-item="0"]`);
  await until(() => !app.busy);
  const after = getPlan(3).encounters[0];
  eq(after.items.length, first.items.length);
  eq(after.value, after.coin + sum(after.items, i => i.price), "the list's value follows the new item");

  change(app, 'input[name="planName"]', "  Abomination   Vaults  ");
  await until(() => getPlan(3).name === "Abomination Vaults");
  change(app, `input[name="listLabel"][data-list="${first.id}"]`, "Mill cellar");
  await until(() => getPlan(3).encounters[0].label === "Mill cellar");

  change(app, 'input[name="players"]', 5);
  await until(() => getPlan(3).players === 5);
  eq(getPlan(3).coin, M.currency(PF, 3, 5) * 100);
  change(app, 'input[name="encounters"]', 3);
  await until(() => getPlan(3).encounters.length === 3);
  eq(getPlan(3).encounters[0].label, "Mill cellar", "labels kept by position");

  change(app, 'input[name="level"]', 5);
  assert(await until(() => app.element.textContent.includes("No plan for level 5")), "level 5 has no plan");
  assert(app.element.querySelector('[data-action="showLevel"][data-level="3"]'), "the level 3 plan is listed");
  click(app, '[data-action="showLevel"][data-level="3"]');
  await until(() => app.element.querySelector('input[name="planName"]'));
  eq(app.element.querySelector('input[name="planName"]').value, "Abomination Vaults");
  await app.close();
  const again = await W.api.open("treasure");
  eq(again.inputs.level, 3, "the window remembers the level per user");
  await again.close();
});

test("treasure world: Give puts the list's compendium items and coin on a character, marks it given, posts a GM note; never twice", async () => {
  asGM();
  const plan = getPlan(3);
  const list = plan.encounters.find(e => e.items.some(i => !i.estimate)) ?? plan.encounters[0];
  const app = await W.api.open("treasure");
  app.inputs.level = 3;
  await app.render();
  const select = app.element.querySelector(`select[data-recipient="${list.id}"]`);
  assert(select, "the list's recipient select");
  select.value = VALEROS.uuid;
  const chatBefore = W.chat.length;
  click(app, `[data-action="giveList"][data-list="${list.id}"]`);
  await until(() => getPlan(3).encounters.find(e => e.id === list.id).given);
  const row = getPlan(3).encounters.find(e => e.id === list.id);
  eq([row.given, row.givenTo, row.givenUuid], [true, "Valeros", VALEROS.uuid]);
  const real = list.items.filter(i => !i.estimate);
  eq(VALEROS.items.length, real.length, "one item per resolvable entry");
  for (const it of VALEROS.items) {
    eq(it.flags[ID].kind, "treasure");
    assert(it._stats.compendiumSource.startsWith(`${compendiumRef("pf2e.equipment-srd")}`), it._stats.compendiumSource);
    assert(!it.flags[ID].stock, "not a town's stock");
  }
  eq(VALEROS.coins, M.coinsFor(list.coin, "pf2e"), "the list's coin, as gp/sp/cp");
  await until(() => W.chat.length > chatBefore);
  const note = W.chat.at(-1);
  assert(note.whisper.includes("gm1") && note.content.includes("Valeros") && note.content.includes("@UUID[Compendium.pf2e"), note.content);
  await until(() => !app.busy);
  assert(!app.element.querySelector(`[data-action="reroll"][data-list="${list.id}"]`), "no 🎲 on a given list");
  assert(app.element.querySelector(`[data-action="markOpen"][data-list="${list.id}"]`), "Mark as not given instead");
  const count = VALEROS.items.length;
  W.notes.length = 0;
  eq(await W.api.treasure.give(3, list.id, VALEROS), null, "a given list is never paid twice");
  eq(VALEROS.items.length, count);
  assert(W.notes.some(([lvl, m]) => lvl === "warn" && /already given/.test(m)), JSON.stringify(W.notes));

  // A re-split keeps it.
  change(app, 'input[name="encounters"]', 5);
  await until(() => getPlan(3).encounters.length === 5);
  eq(getPlan(3).encounters[0].id, list.id, "given lists first and untouched");
  eq(getPlan(3).encounters[0].givenTo, "Valeros");
  await app.close();
});

test("treasure world: a new loot actor in Actors > Table Goblin Treasure; Mark as given / not given; Remove; players only look", async () => {
  asGM();
  const open = getPlan(3).encounters.find(e => !e.given);
  const out = await W.api.treasure.give(3, open.id, NEW_LOOT);
  assert(out?.actor, "made");
  eq([out.actor.type, out.actor.system.lootSheetType], ["loot", "Loot"]);
  const folder = W.folders.find(f => f.id === out.actor.folder);
  eq([folder?.name, folder?.type, folder?.folder ?? null], ["Table Goblin Treasure", "Actor", null], "its own top-level folder");
  assert(out.actor.name.includes(open.label), out.actor.name);
  eq(out.actor.coins, M.coinsFor(open.coin, "pf2e"));
  const other = getPlan(3).encounters.find(e => !e.given);
  await W.api.treasure.give(3, other.id, NEW_LOOT);
  eq(W.folders.filter(f => f.name === "Table Goblin Treasure").length, 1, "one folder, reused");

  const third = getPlan(3).encounters.find(e => !e.given);
  const marked = await W.api.treasure.mark(3, third.id, true);
  eq([marked.given, marked.givenTo, marked.marked], [true, "", true]);
  await W.api.treasure.mark(3, third.id, false);
  const back = getPlan(3).encounters.find(e => e.id === third.id);
  eq([back.given, back.givenTo, back.marked], [false, undefined, undefined]);

  // A Player the Permissions tab lets in sees the plan; nothing changes.
  W.user.role = 1;
  W.user.isGM = false;
  W.permissions.SETTINGS_MODIFY = true;
  await game.settings.set(ID, "config", {schema: 1, access: {treasure: [1, 4]}});
  W.permissions.SETTINGS_MODIFY = false;
  const app = await W.api.open("treasure");
  assert(app?.element, "allowed to open");
  assert(app.element.querySelector('[data-action="rollTreasure"]').disabled, "Roll is GM-only");
  eq(app.element.querySelectorAll('[data-action="giveList"], [data-action="reroll"], [data-action="removePlan"]').length, 0);
  W.notes.length = 0;
  eq(await W.api.treasure.roll({level: 2}), null);
  assert(W.notes.some(([, m]) => /Only a GM/.test(m)), JSON.stringify(W.notes));
  await app.close();
  W.permissions.SETTINGS_MODIFY = true;
  asGM();
  await game.settings.set(ID, "config", {});
  W.user.role = 1;
  W.user.isGM = false;
  W.notes.length = 0;
  await W.api.open("treasure");
  assert(W.notes.some(([lvl, m]) => lvl === "warn" && /access to the Treasure Planner/.test(m)), JSON.stringify(W.notes));
  asGM();

  const rolled = await W.api.treasure.roll({level: 2, players: 4, encounters: 2});
  eq([rolled.level, rolled.encounters.length], [2, 2]);
  eq(W.api.treasure.plans().map(p => p.level), [2, 3]);
  const gapp = await W.api.open("treasure");
  gapp.inputs.level = 2;
  await gapp.render();
  click(gapp, '[data-action="removePlan"]');
  await until(() => !getPlan(2));
  eq(W.api.treasure.plans().map(p => p.level), [3]);
  await gapp.close();
  eq((await W.api.treasure.budget(3, 4)).coin, 12000);
});

test("treasure world: Load a plan reads the site's file into its level; Download writes it", async () => {
  asGM();
  const src = M.rollPlan(PF, "pf2e", {level: 6, players: 4, encounters: 2}, seeded("load"));
  src.name = "From the site";
  const {data} = M.planToFile(src, "pf2e");
  const app = await W.api.open("treasure");
  const file = new File([JSON.stringify(data)], "level-6-treasure.tgtreasure.json", {type: "application/json"});
  await app.loadFile(file);
  eq(getPlan(6)?.name, "From the site");
  eq(app.inputs.level, 6);
  assert(app.element.textContent.includes("Loaded From the site"), "the loaded message");
  globalThis.foundry.utils.saveDataToFile = (json, type, name) => { app.saved = {json, type, name}; };
  click(app, '[data-action="downloadPlan"]');
  await wait(10);
  eq(app.saved.name, "level-6-treasure.tgtreasure.json");
  eq(JSON.parse(app.saved.json).plan.name, "From the site");
  delete globalThis.foundry.utils.saveDataToFile;
  await app.loadFile(new File(["{}"], "x.json"));
  assert(app.element.textContent.includes("Couldn't load that file"), "the load error");
  await app.close();
  cleanupWorld();
  await game.settings.set(ID, "treasurePlans", {plans: {}});
});

test("treasure: the settings tab reads back what it shows; the markup renders for a plan with no GM", async () => {
  const config = defaultConfig();
  eq(config.treasure, {encounters: 6, uncommon: false, rare: false, note: "gm"});
  eq(config.access.treasure, [4], "GM only until allowed");
  const form = document.createElement("form");
  form.innerHTML = TREASURE_TOOL.renderTab(config, {canSave: true});
  form.querySelector('input[name="treasure.encounters"]').value = "8";
  form.querySelector('input[name="treasure.rare"]').checked = true;
  form.querySelector('select[name="treasure.note"]').value = "public";
  TREASURE_TOOL.readTab(readForm(form), config);
  eq(migrateConfig(config).treasure, {encounters: 8, uncommon: false, rare: true, note: "public"});
  const plan = M.rollPlan(PF, "pf2e", {level: 1}, seeded("markup"));
  const html = renderTreasure({inputs: M.normalizeInputs({level: 1}), plan, system: "pf2e", budget: M.budget(PF, 1, 4),
    totals: M.planTotals(plan), canEdit: false, busy: false, message: "", party: null, levels: [], recipients: []});
  assert(html.includes("Level 1 treasure") && !html.includes('data-action="giveList"'), "read-only");
});
