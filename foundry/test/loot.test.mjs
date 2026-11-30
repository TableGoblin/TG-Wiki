// Monster parts and Pocket trinkets (0.4.0): the pure rules over the real bundled datasets (the site's salvage and trinkets data and
// the vendored trinket draw), the settings tabs, and the encounter flow end to end in the fake world through the real main.mjs: the
// per-encounter toggles (Combat Tracker header, new-encounter defaults), a defeated enemy getting its items once, allies and player
// characters untouched, the GM's whispered note with links, the macros, and a Starfinder world before and after salvage-sf2e exists.

import {MONSTER_PARTS_TOOL, TRINKETS_TOOL, _resetLootTabs} from "../scripts/apps/loot-tabs.mjs";
import {_resetLootData, partsData, sweepCombat, toggleBarHTML} from "../scripts/loot/loot-drops.mjs";
import * as R from "../scripts/loot/loot-rules.mjs";
import {defaultConfig, migrateConfig} from "../scripts/settings/config.mjs";
import {readForm} from "../scripts/settings/panel-views.mjs";
import {services} from "../scripts/services.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await wait(10);
  }
  return fn();
}
function seeded(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const snap = async name => (await fetch(new URL(`../data/snapshot/${name}.json`, import.meta.url))).json();
const SALVAGE = await snap("salvage");
const TRINKETS = await snap("trinkets");
const rowIndex = name => SALVAGE.data.creatures.findIndex(r => r[0] === name);

const asGM = () => {
  W.user.role = 4;
  W.user.isGM = true;
  W.permissions.SETTINGS_MODIFY = true;
  game.user = W.user;
};

// ---------------------------------------------------------------------------------------------------- fakes: actors and combats

let n = 0;
/** Just enough of a PF2e NPC: system traits / level / hp, alliance, statuses, embedded items with uuids. Not PF2e. */
function npc({name, level = 1, traits = [], alliance = "opposition", hp = 20, source = null, type = "npc", playerOwned = false} = {}) {
  const id = `npc${++n}`;
  return {
    id, uuid: `Actor.${id}`, name, type, documentName: "Actor", level, alliance, hasPlayerOwner: playerOwned,
    statuses: new Set(), items: [],
    system: {traits: {value: traits, rarity: "common"}, attributes: {hp: {value: hp, max: 20}}, details: {level: {value: level}}},
    _stats: {compendiumSource: source},
    async createEmbeddedDocuments(type, list) {
      const made = list.map(d => ({...structuredClone(d), id: `it${++n}`}));
      for (const m of made) m.uuid = `${this.uuid}.Item.${m.id}`;
      this.items.push(...made);
      return made;
    },
  };
}

function applyDotted(doc, data) {
  for (const [k, v] of Object.entries(data)) {
    const path = k.split(".");
    let o = doc;
    for (const part of path.slice(0, -1)) o = (o[part] = o[part] && typeof o[part] === "object" ? o[part] : {});
    o[path.at(-1)] = structuredClone(v);
  }
}

class FakeCombat {
  constructor(id = `c${++n}`) {
    Object.assign(this, {id, flags: {}, combatants: []});
  }
  getFlag(ns, key) { return this.flags?.[ns]?.[key]; }
  async setFlag(ns, key, value) { this.flags[ns] = {...this.flags[ns], [key]: structuredClone(value)}; return this; }
  async update(data) { applyDotted(this, data); return this; }
  updateSource(data) { for (const [ns, v] of Object.entries(data.flags ?? {})) this.flags[ns] = {...this.flags[ns], ...v}; }
  add(actor, {disposition = -1} = {}) {
    const c = {id: `cb${++n}`, actor, actorId: actor.id, tokenId: `t${n}`, token: {disposition, actorLink: true}, defeated: false,
      combat: this};
    this.combatants.push(c);
    return c;
  }
}

function useCombats(...combats) {
  game.combats = combats;
  game.combat = combats[0] ?? null;
}

async function setConfig(patch) {
  asGM();
  const c = migrateConfig(game.settings.get(ID, "config"));
  for (const [tool, v] of Object.entries(patch)) c[tool] = {...c[tool], ...v};
  await game.settings.set(ID, "config", c);
}

const lootNotes = () => W.chat.filter(m => m.flags?.[ID]?.kind === "loot-note");

// ---------------------------------------------------------------------------------------------------- pure rules

test("loot rules: defaults (both off for new encounters, trinkets 25% like the bot's d4) and normalizers", () => {
  const d = defaultConfig();
  eq(d["monster-parts"], {enabled: true, newEncounters: false, mode: "all", note: "gm"});
  eq(d.trinkets, {enabled: true, newEncounters: false, chance: 25, silly: true, hooks: true, note: "gm"});
  eq(d.access["monster-parts"], [4], "GM only until allowed");
  eq(R.normalizeTrinketsConfig({chance: "140", note: "loud"}).chance, 100);
  eq(R.normalizeTrinketsConfig({chance: "", note: "loud"}), {...R.TRINKETS_DEFAULTS});
  eq(R.normalizePartsConfig({mode: "every", note: "public"}).mode, "all");
  eq(R.normalizePartsConfig({mode: "one", note: "public"}).note, "public");
  eq(R.partsDatasetName("pf2e"), "salvage");
  eq(R.partsDatasetName("sf2e"), "salvage-sf2e");
});

test("loot rules: enemy side and defeated, from the pf2e actor's own fields", () => {
  const foe = R.actorFacts(npc({name: "Wolf"}));
  assert(R.isEnemy(foe), "an opposition NPC");
  assert(!R.isEnemy(R.actorFacts(npc({name: "Guard", alliance: "party"}))), "an ally");
  assert(!R.isEnemy(R.actorFacts(npc({name: "Bystander", alliance: null}))), "neutral");
  assert(!R.isEnemy(R.actorFacts(npc({name: "Pet", playerOwned: true}))), "a player's");
  assert(!R.isEnemy(R.actorFacts(npc({name: "Pat", type: "character"}))), "a PC");
  const plain = R.actorFacts({type: "npc", name: "Old", system: {}});
  assert(R.isEnemy(plain, -1) && !R.isEnemy(plain, 1), "no alliance: the token's disposition");
  assert(!R.isDefeated(foe));
  assert(R.isDefeated(R.actorFacts(npc({name: "Wolf", hp: 0}))), "0 HP");
  const dead = npc({name: "Wolf"});
  dead.statuses.add("dead");
  assert(R.isDefeated(R.actorFacts(dead)), "the dead status");
  assert(R.isDefeated(foe, {defeated: true}), "the tracker's mark");
  eq(R.baseName("Elite Griffon 2"), "Griffon");
  eq(R.baseName("Goblin Warrior (BB)"), "Goblin Warrior");
});

test("monster parts: a compendium creature is found by its source (pack hash + id) and gives the site's parts", () => {
  const i = rowIndex("Griffon");
  assert(i >= 0, "the data has a Griffon");
  const key = SALVAGE.keys.creatures[i];
  const id = key.split(".")[1];
  eq(key.split(":")[1].split(".")[0], R.packHash("pathfinder-monster-core"), "the key's pack is Monster Core");
  const facts = R.actorFacts(npc({name: "Grumbletail", source: `Compendium.pf2e.pathfinder-monster-core.Actor.${id}`, level: 4}));
  eq(R.findCreature(R.salvageIndex(SALVAGE), facts), i, "by source, whatever the token is called");
  const out = R.partsFor(SALVAGE, facts);
  const row = SALVAGE.data.creatures[i];
  eq(out.dc, row[7]);
  const words = new Set(row[10].flatMap(([, w]) => w.map(x => SALVAGE.data.words[x])));
  eq(out.parts.length, words.size, "every part once");
  assert(out.parts.every(p => p.name.startsWith("Griffon ") && p.skills.length >= 1), out.parts.map(p => p.name).join(", "));
  eq(R.partsFor(SALVAGE, facts, {mode: "one", rng: seeded(3)}).parts.length, 1, "one random part");
});

test("monster parts: by name (Elite / numbered tokens), never humanoids or giants, unlisted creatures get none", () => {
  const byName = R.partsFor(SALVAGE, R.actorFacts(npc({name: "Elite Griffon 2", level: 5})));
  assert(byName.parts.length > 0 && byName.parts[0].name.startsWith("Griffon"), "the base name");
  eq(R.partsFor(SALVAGE, R.actorFacts(npc({name: "Bandit", traits: ["human", "humanoid"]}))).reason, "never");
  eq(R.partsFor(SALVAGE, R.actorFacts(npc({name: "Hill Giant", traits: ["giant", "humanoid"]}))).reason, "never");
  eq(R.partsFor(SALVAGE, R.actorFacts(npc({name: "Homebrew Thing", traits: ["beast"]}))).reason, "unlisted");
  eq(R.sourceKey("Compendium.pf2e.pathfinder-monster-core.Actor.abcdefghijklmnop"), `${R.packHash("pathfinder-monster-core")}.abcdefghijklmnop`);
  eq(R.sourceKey("Actor.abcdefghijklmnop"), null);
  eq(R.partName(["Abysium Sentinel", "{} of the Abysium Sentinel"], "Core"), "Core of the Abysium Sentinel");
});

test("pocket trinkets: who carries one (ancestry list, alias traits, general, mindless), the chance and the site's draw", () => {
  const map = R.trinketTraitMap(TRINKETS);
  const pool = traits => R.trinketPool(R.actorFacts(npc({name: "x", traits})), map, ["fleshwarp", "ysoki", "orc"]);
  eq(pool(["humanoid", "kobold"]), "Kobold");
  eq(pool(["humanoid", "iruxi"]), "Lizardfolk", "the remaster trait picks the old list name");
  eq(pool(["humanoid", "grippli"]), "Tripkee");
  eq(pool(["humanoid", "ysoki"]), "", "a system ancestry with no list of its own: the general list");
  eq(pool(["humanoid"]), "", "humanoid, no ancestry: general");
  eq(pool(["undead", "skeleton", "mindless"]), null, "mindless never");
  eq(pool(["beast"]), null);
  const rng = seeded(11);
  let hits = 0;
  for (let i = 0; i < 4000; i++) if (R.carries(25, rng)) hits++;
  assert(hits > 850 && hits < 1150, `about a quarter: ${hits}`);
  assert(R.carries(100, Math.random) && !R.carries(0, Math.random));
  const one = R.drawTrinket(TRINKETS, "Kobold", {rng: seeded(5)});
  assert(one && typeof one.text === "string" && ["Kobold", "General"].includes(one.list));
  const plain = R.drawTrinket(TRINKETS, "", {silly: false, hooks: false, rng: seeded(9)});
  const row = TRINKETS.data.general.find(r => r[0] === plain.text);
  eq([row[1], row[2]], [0, 0], "the filters drop silly and hook entries");
  eq(R.trinketName("A tiny loom made from twigs."), "A tiny loom made from twigs");
  const long = R.trinketName("A broken music box they could repair but haven't, because they like its odd tune.");
  assert(long.length <= 60 && long.endsWith("…"), long);
});

test("loot items: treasure, no price, flagged as the module's", () => {
  const d = R.treasureData({name: "Wolf Pelt", html: "<p>x</p>", level: -1, bulk: R.LIGHT_BULK, moduleId: ID, flags: {kind: "monster-part"}});
  eq(d.type, "treasure");
  eq(d.system.price, {value: {}});
  eq(d.system.level.value, 0);
  eq(d.system.bulk.value, 0.1);
  eq(d.flags[ID], {kind: "monster-part", flavor: true});
  assert(!("category" in d.system), "not a coin, gem or art object");
});

// ---------------------------------------------------------------------------------------------------- settings tabs

test("settings: a Monster parts tab and a Pocket trinkets tab that read back what they show", async () => {
  asGM();
  eq(W.api.tools(), ["gm-screen", "crit-cards", "trinkets", "monster-parts", "towns", "treasure"]);
  _resetLootTabs();
  const config = defaultConfig();
  await MONSTER_PARTS_TOOL.prepareTab({system: "pf2e"});
  const form = document.createElement("form");
  form.innerHTML = MONSTER_PARTS_TOOL.renderTab(config, {canSave: true}) + TRINKETS_TOOL.renderTab(config, {canSave: true});
  assert(!form.querySelector(".tgt-warn"), "Pathfinder has parts");
  form.querySelector('select[name="monster-parts.mode"]').value = "one";
  form.querySelector('input[name="monster-parts.newEncounters"]').checked = true;
  form.querySelector('input[name="trinkets.chance"]').value = "60";
  form.querySelector('input[name="trinkets.silly"]').checked = false;
  form.querySelector('select[name="trinkets.note"]').value = "off";
  const values = readForm(form);
  MONSTER_PARTS_TOOL.readTab(values, config);
  TRINKETS_TOOL.readTab(values, config);
  eq(config["monster-parts"], {enabled: true, newEncounters: true, mode: "one", note: "gm"});
  eq(config.trinkets, {enabled: true, newEncounters: false, chance: 60, silly: false, hooks: true, note: "off"});
  eq(migrateConfig(config).trinkets.chance, 60, "kept through the migration");
  const ro = document.createElement("form");
  ro.innerHTML = TRINKETS_TOOL.renderTab(config, {canSave: false});
  assert([...ro.elements].every(el => el.disabled), "read-only without the save permission");
});

// ---------------------------------------------------------------------------------------------------- the encounter

test("encounter: the Combat Tracker header gets the two toggles (GMs); a click switches the encounter's flag", async () => {
  await setConfig({"monster-parts": {enabled: true}, trinkets: {enabled: true}});
  const combat = new FakeCombat();
  useCombats(combat);
  const root = document.createElement("section");
  root.innerHTML = `<header class="combat-tracker-header"><div class="encounter-controls"></div></header><ol></ol>`;
  for (const h of W.hooksFor("renderCombatTracker")) h({viewed: combat}, root);
  const buttons = [...root.querySelectorAll(".combat-tracker-header .tgt-enc-toggle")];
  eq(buttons.map(b => b.dataset.tgtLoot), ["monster-parts", "trinkets"]);
  assert(buttons[0].textContent.includes("🦴") && buttons[1].textContent.includes("🪙"));
  eq(buttons.map(b => b.classList.contains("active")), [false, false], "off by default");
  buttons[0].click();
  await until(() => combat.flags[ID]?.["monster-parts"] === true);
  eq(combat.flags[ID]["monster-parts"], true);
  eq(W.api.parts.encounter(combat), true);
  for (const h of W.hooksFor("renderCombatTracker")) h({viewed: combat}, root);
  eq(root.querySelectorAll(".tgt-encounter-toggles").length, 1, "re-rendered, not doubled");
  assert(root.querySelector('[data-tgt-loot="monster-parts"]').classList.contains("active"));
  W.user.isGM = false;
  for (const h of W.hooksFor("renderCombatTracker")) h({viewed: combat}, root);
  asGM();
  await setConfig({trinkets: {enabled: false}});
  assert(!toggleBarHTML(combat).includes("trinkets"), "a tool switched off on its tab has no toggle");
  await setConfig({trinkets: {enabled: true}});
});

test("encounter: new encounters start as the tabs say (off unless 'New encounters start with it on')", async () => {
  await setConfig({"monster-parts": {newEncounters: true}, trinkets: {newEncounters: false}});
  const combat = new FakeCombat();
  for (const h of W.hooksFor("preCreateCombat")) h(combat, {}, {}, W.user.id);
  eq(combat.flags[ID], {"monster-parts": true});
  const other = new FakeCombat();
  for (const h of W.hooksFor("preCreateCombat")) h(other, {}, {}, "someone-else");
  eq(other.flags[ID], undefined, "only the creating client sets it");
  await setConfig({"monster-parts": {newEncounters: false}});
});

test("encounter: a defeated enemy gets its parts and trinket ONCE; the GM's whispered note links them; allies and PCs untouched", async () => {
  await setConfig({"monster-parts": {mode: "all", note: "gm"}, trinkets: {chance: 100, note: "gm"}});
  const combat = new FakeCombat();
  useCombats(combat);
  await W.api.parts.setEncounter(combat, true);
  await W.api.trinkets.setEncounter(combat, true);
  const griffon = npc({name: "Griffon", level: 4, traits: ["beast"]});
  const kobold = npc({name: "Kobold Warrior", level: -1, traits: ["humanoid", "kobold"]});
  const ally = npc({name: "Wolf", alliance: "party", traits: ["animal"]});
  const pc = npc({name: "Pat", type: "character", traits: ["humanoid", "human"]});
  const [cm, ck, ca, cp] = [griffon, kobold, ally, pc].map(a => combat.add(a));
  const before = lootNotes().length;

  for (const c of [cm, ck, ca, cp]) {
    c.defeated = true;
    for (const h of W.hooksFor("updateCombatant")) h(c, {defeated: true});
  }
  await until(() => griffon.items.length && kobold.items.length && lootNotes().length >= before + 2);
  await wait(30);
  const parts = griffon.items;
  assert(parts.length >= 2 && parts.every(i => i.type === "treasure" && i.name.startsWith("Griffon ")), parts.map(i => i.name).join());
  assert(parts.every(i => JSON.stringify(i.system.price) === '{"value":{}}' && i.system.bulk.value === 0.1 && i.system.level.value === 4));
  eq(parts[0].flags[ID].kind, "monster-part");
  eq(parts[0].flags[ID].combat, combat.id);
  assert(parts[0].system.description.value.includes("Salvage (Table Goblin optional rule)"));
  eq(kobold.items.length, 1, "one trinket; a humanoid gives no parts");
  eq(kobold.items[0].flags[ID].kind, "trinket");
  eq(kobold.items[0].system.bulk.value, 0);
  eq(ally.items.length + pc.items.length, 0, "allies and PCs are never touched");
  eq(combat.flags[ID].lootDone[cm.id], {"monster-parts": true, trinkets: true});

  const notes = lootNotes().slice(before);
  eq(notes.length, 2, "a note per creature");
  assert(notes.every(m => Array.isArray(m.whisper) && m.whisper.includes("gm1")), "whispered to the GMs");
  assert(notes[0].content.includes(`@UUID[${parts[0].uuid}]{${parts[0].name}}`), "links to the new items");
  assert(notes.some(m => m.content.includes("Pocket trinket on <strong>Kobold Warrior</strong>")));

  // again: the HP update, the defeated mark and a sweep all find the creatures done
  griffon.system.attributes.hp.value = 0;
  for (const h of W.hooksFor("updateActor")) h(griffon, {system: {attributes: {hp: {value: 0}}}});
  for (const h of W.hooksFor("updateCombatant")) h(cm, {defeated: true});
  await sweepCombat(combat);
  await wait(50);
  eq(griffon.items.length, parts.length, "no second batch");
  eq(kobold.items.length, 1);
  eq(lootNotes().length, before + 2, "no second note");
});

test("encounter: off encounters do nothing; switching on mid-fight sweeps the creatures already down; 0 HP counts", async () => {
  await setConfig({"monster-parts": {mode: "one", note: "off"}, trinkets: {chance: 0}});
  const combat = new FakeCombat();
  useCombats(combat);
  const wolf = npc({name: "Wolf", level: 1, traits: ["animal"]});
  const bandit = npc({name: "Bandit", traits: ["human", "humanoid"]});
  combat.add(wolf);
  combat.add(bandit);
  wolf.system.attributes.hp.value = 0;
  bandit.system.attributes.hp.value = 0;
  for (const h of W.hooksFor("updateActor")) h(wolf, {system: {attributes: {hp: {value: 0}}}});
  await wait(50);
  eq(wolf.items.length, 0, "the encounter is off");
  const notes = lootNotes().length;
  await W.api.parts.setEncounter(combat, true);
  await W.api.trinkets.setEncounter(combat, true);
  await until(() => wolf.items.length);
  eq(wolf.items.length, 1, "one random part");
  eq(bandit.items.length, 0, "0% chance: no trinket; a humanoid: no parts");
  eq(lootNotes().length, notes, "note: off");
  eq(combat.flags[ID].lootDone[combat.combatants[1].id], {"monster-parts": true, trinkets: true}, "settled once, even with nothing");
});

test("encounter: only the active GM's client acts", async () => {
  await setConfig({"monster-parts": {mode: "all"}});
  const combat = new FakeCombat();
  useCombats(combat);
  await W.api.parts.setEncounter(combat, true);
  const wolf = npc({name: "Wolf", traits: ["animal"]});
  const c = combat.add(wolf);
  const other = {id: "gm0", name: "Other GM", role: 4, isGM: true, active: true, can: () => true};
  W.game.users.push(other);                                    // sorts first: the active GM
  c.defeated = true;
  for (const h of W.hooksFor("updateCombatant")) h(c, {defeated: true});
  await wait(60);
  eq(wolf.items.length, 0, "another GM is the active one");
  W.game.users.splice(W.game.users.indexOf(other), 1);
  for (const h of W.hooksFor("updateCombatant")) h(c, {defeated: true});
  await until(() => wolf.items.length);
  assert(wolf.items.length >= 1);
});

test("macros: api.parts.forActor / api.trinkets.forActor (GM only)", async () => {
  await setConfig({"monster-parts": {mode: "all", note: "gm"}, trinkets: {chance: 0, note: "gm"}});
  const direWolf = npc({name: "Dire Wolf", level: 3, traits: ["animal"]});
  const r = await W.api.parts.forActor(direWolf);
  assert(r.items.length >= 1 && direWolf.items.every(i => i.name.startsWith("Dire Wolf")));
  const goblin = npc({name: "Goblin Warrior", traits: ["goblin", "humanoid"]});
  eq((await W.api.trinkets.forActor(goblin)).items.length, 1, "a macro draws without the chance roll");
  eq((await W.api.trinkets.forActor(goblin, {useChance: true})).items.length, 0, "unless asked (0% here)");
  eq((await W.api.trinkets.forActor({actor: npc({name: "Wolf", traits: ["animal"]})})).reason, "no-pool", "a token works; not humanoid");
  W.user.isGM = false;
  eq(await W.api.parts.forActor(direWolf), null);
  assert(W.notes.some(([, m]) => m.includes("Only a GM")));
  asGM();
});

test("Starfinder: monster parts say 'not available yet' (once per encounter) until salvage-sf2e exists, then work", async () => {
  await setConfig({"monster-parts": {mode: "all", note: "gm"}});
  const keep = {system: services.system, data: services.data};
  const fixture = {
    format: "tablegoblin-salvage", version: 1, system: "sf2e", systems: ["sf2e"],
    keys: {creatures: [`sf2e:${R.packHash("alien-core-bestiary")}.AAAAAAAAAAAAAAAA`]},
    data: {creatures: [["Ksarik", "Ksarik", 3, "common", "Large", 0, ["animal"], 18, 16, 13, [[2, [0, 1]], [3, [1]]]]],
      skills: SALVAGE.data.skills, words: ["Tendril", "Hide"], packs: ["Alien Core"]},
  };
  let published = false;
  services.system = "sf2e";
  services.data = {
    async get(name) {
      if (name === "salvage-sf2e" && published) return fixture;
      if (name === "salvage-sf2e") throw new Error("not published");
      return keep.data.get(name);
    },
  };
  try {
    _resetLootData();
    eq(await partsData("sf2e"), null);
    _resetLootTabs();
    await MONSTER_PARTS_TOOL.prepareTab({system: "sf2e"});
    assert(MONSTER_PARTS_TOOL.renderTab(defaultConfig(), {canSave: true}).includes("aren&#39;t available for Starfinder yet"));
    const combat = new FakeCombat();
    useCombats(combat);
    await W.api.parts.setEncounter(combat, true);
    const before = lootNotes().length;
    for (const name of ["Ksarik", "Other Ksarik"]) {
      const a = npc({name, traits: ["animal"]});
      const c = combat.add(a);
      c.defeated = true;
      for (const h of W.hooksFor("updateCombatant")) h(c, {defeated: true});
      await wait(60);
      eq(a.items.length, 0);
    }
    const notes = lootNotes().slice(before);
    eq(notes.length, 1, "said once per encounter");
    assert(notes[0].content.includes("Starfinder yet"));

    published = true;
    _resetLootData();
    const ksarik = npc({name: "Big Bug", source: "Compendium.sf2e.alien-core-bestiary.Actor.AAAAAAAAAAAAAAAA", traits: ["animal"], level: 3});
    const r = await W.api.parts.forActor(ksarik);
    eq(r.items.map(i => i.name), ["Ksarik Tendril", "Ksarik Hide"], "the sf2e dataset, found by its source");
  } finally {
    services.system = keep.system;
    services.data = keep.data;
    _resetLootData();
    _resetLootTabs();
  }
});
