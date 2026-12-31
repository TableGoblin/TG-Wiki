// Crit / fumble cards: the pure rules over real PF2e-shaped roll messages (the field paths the system writes), the draw on the real
// dataset with the vendored lib, the settings tab, and the chat flow end to end in the fake world (the real main.mjs): who draws, the
// private picker, a player's pick over the socket, the GM's pick, the 30-second timeout, visibility, no-repeat in a combat.

import {CRIT_CARDS_TOOL} from "../scripts/apps/crit-cards-tab.mjs";
import * as A from "../scripts/crit/crit-apply.mjs";
import * as P from "../scripts/crit/crit-apply-plan.mjs";
import * as C from "../scripts/crit/crit-cards.mjs";
import * as R from "../scripts/crit/crit-rules.mjs";
import * as V from "../scripts/crit/crit-views.mjs";
import {cardHTML} from "../scripts/crit/crit-views.mjs";
import {defaultConfig, migrateConfig} from "../scripts/settings/config.mjs";
import {readForm} from "../scripts/settings/panel-views.mjs";
import {services} from "../scripts/services.mjs";
import TGCritDraw from "../scripts/vendor/crit-draw.mjs";
import {esc} from "../scripts/util/html.mjs";
import {t} from "../scripts/util/i18n.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";
import {compendiumRef} from "./fake-ids.mjs";

const ID = "pf2e-table-goblin-tools";
const FULL = await (await fetch(new URL("../data/snapshot/crit-cards.json", import.meta.url))).json();
const DATA = FULL.data;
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

/** A chat message shaped as PF2e's CheckPF2e.roll writes it for a Strike / spell attack. */
function attackMsg({outcome = "criticalSuccess", natural = 20, type = "attack-roll", options, ns = "pf2e", author = "p1", actor = PC,
  postRoll = true, target = "Actor.n1"} = {}) {
  const opts = options ?? ["item:damage:type:slashing", "item:melee", "item:trait:versatile-p", "item:category:martial"];
  return {
    author, actor, speaker: {alias: actor?.name, actor: actor?.id ?? null},
    flags: {[ns]: {
      context: {type, outcome, unadjustedOutcome: outcome, options: opts, isReroll: false,
        origin: {actor: actor?.uuid ?? null, token: null}, target: target ? {actor: target, token: null} : null,
        contextualOptions: {postRoll: postRoll ? [`check:total:${natural + 12}`, `check:total:natural:${natural}`] : []}},
      origin: {uuid: "Actor.a1.Item.w1", type: "weapon", actor: "Actor.a1"},
    }},
    rolls: [{dice: [{results: [{result: natural, active: true}]}]}],
  };
}

const P1 = {id: "p1", name: "Pat", role: 1, isGM: false, active: true, can: () => false};
const P2 = {id: "p2", name: "Sam", role: 1, isGM: false, active: true, can: () => false};
/** Just enough of a PF2e actor for the applier: items, conditions, effects, the carry type, saves. Not PF2e. */
let itemN = 0;
class FakeActor {
  constructor({id, name, level, hasPlayerOwner, owner = null}) {
    Object.assign(this, {id, name, level, hasPlayerOwner, uuid: `Actor.${id}`, signature: `sig-${id}`, documentName: "Actor"});
    this.owner = owner;
    this.items = Object.assign(new Map(), {});
    this.saveDegree = 1;
    this.saveRolls = [];
    this.saves = Object.fromEntries(["fortitude", "reflex", "will"].map(k => [k, {roll: async o => {
      this.saveRolls.push({type: k, dc: o.dc.value});
      return {degreeOfSuccess: this.saveDegree};
    }}]));
  }
  testUserPermission(u) { return u.id === this.owner; }
  get itemTypes() { return {condition: [...this.items.values()].filter(i => i.type === "condition")}; }
  addItem(src) {
    const item = {...structuredClone(src), id: `i${++itemN}`, actor: this};
    item.slug = item.system?.slug ?? null;
    item._source = {system: structuredClone(item.system ?? {})};
    item.delete = async () => { this.items.delete(item.id); };
    this.items.set(item.id, item);
    return item;
  }
  async createEmbeddedDocuments(type, list) { return list.map(x => this.addItem(x)); }
  async increaseCondition(slug, {value} = {}) {
    return this.addItem({type: "condition", name: slug, system: {slug, value: {value: value ?? null}}});
  }
  async changeCarryType(item, {carryType, handsHeld}) { item.system.equipped = {carryType, handsHeld}; }
  effects() { return [...this.items.values()].filter(i => i.type === "effect"); }
  conditions() { return [...this.items.values()].filter(i => i.type === "condition").map(i => [i.slug, i.system.value?.value ?? null]); }
}
globalThis.game.pf2e = {ConditionManager: {
  getCondition: slug => ({_stats: {compendiumSource: `${compendiumRef("pf2e.conditionitems")}${slug}`},
    toObject: () => ({type: "condition", name: slug, system: {slug, value: {value: null}}})}),
  async updateConditionValue(id, actor, value) {
    const item = actor.items.get(id);
    if (!value) return actor.items.delete(id);
    item.system.value.value = value;
    item._source.system.value.value = value;
  },
}};
const PC = new FakeActor({id: "a1", name: "Mara", level: 5, hasPlayerOwner: true, owner: "p1"});
const NPC = new FakeActor({id: "n1", name: "Goblin Boss", level: 3, hasPlayerOwner: false});
const SWORD = PC.addItem({type: "weapon", name: "Longsword", system: {equipped: {carryType: "held", handsHeld: 1}}});
const GM = W.user;
W.game.users.push(P1, P2);
const UUIDS = {"Actor.a1": PC, "Actor.n1": NPC, "Actor.a1.Item.w1": SWORD};
globalThis.fromUuidSync = uuid => UUIDS[uuid] ?? null;

async function setCrit(values) {
  game.user = GM;
  await game.settings.set(ID, "config", {schema: 1, "crit-cards": values});
}
const ours = kind => W.messages.filter(m => m.flags?.[ID]?.kind === kind);

// ---- the roll data ------------------------------------------------------------------------------------------------------------

test("crit: readAttack reads the Strike's degree, natural d20, damage type, traits and mode from flags.pf2e.context", () => {
  const info = R.readAttack(attackMsg(), "pf2e");
  eq(info, {kind: "strike", degree: "critical success", natural: 20, types: ["slashing"], traits: ["versatile-p"], mode: "melee",
    itemUuid: "Actor.a1.Item.w1", originUuid: "Actor.a1", targetUuid: "Actor.n1", isReroll: false});
  eq(R.readAttack(attackMsg({options: ["item:damage:type:piercing", "item:ranged"]})).mode, "ranged");
  const spell = R.readAttack(attackMsg({type: "spell-attack-roll", outcome: "criticalFailure", natural: 1,
    options: ["item:damage:type:fire", "item:damage:type:spirit", "item:trait:attack"]}));
  eq([spell.kind, spell.mode, spell.degree, spell.natural, spell.types], ["spell", "spell", "critical failure", 1, ["fire", "spirit"]]);
});

test("crit: readAttack -- the d20 fallback, the SF2e flag scope, no target, and non-attacks", () => {
  eq(R.readAttack(attackMsg({natural: 17, postRoll: false})).natural, 17, "from rolls[0].dice[0]");
  eq(R.readAttack(attackMsg({ns: "sf2e"}), "sf2e").degree, "critical success");
  eq(R.readAttack(attackMsg({outcome: null})).degree, null);
  const save = attackMsg();
  save.flags.pf2e.context.type = "saving-throw";
  eq(R.readAttack(save), null);
  eq(R.readAttack({flags: {}}), null);
  eq(R.readAttack(attackMsg({ns: "dnd5e"}), "pf2e"), null, "another system's flags are not read");
});

test("crit: deckFor / shouldDraw follow the bot (a natural 20 always draws; fumbles need a natural 1 under nat)", () => {
  eq(R.deckFor(20, "failure"), "crit");
  eq(R.deckFor(14, "critical success"), "crit");
  eq(R.deckFor(5, "critical failure"), "fumble");
  eq(R.deckFor(12, "success"), null);
  const cases = [
    ["nat", 20, "critical success", "crit", true], ["nat", 20, "success", "crit", true], ["nat", 20, "failure", "crit", true],
    ["nat", 18, "critical success", "crit", false], ["all", 18, "critical success", "crit", true],
    ["nat", 1, "critical failure", "fumble", true], ["nat", 4, "critical failure", "fumble", false],
    ["all", 4, "critical failure", "fumble", true], ["off", 20, "critical success", "crit", false],
    ["all", 1, null, "fumble", true], ["all", 19, null, "crit", false],
  ];
  for (const [rule, nat, degree, deck, want] of cases) eq(R.shouldDraw(rule, nat, degree, deck), want, `${rule} ${nat} ${degree}`);
});

test("crit: the damage rule per degree (owner: a natural 20 still a miss deals no damage; one that only hits isn't doubled)", () => {
  const nh = DATA.cards.find(c => c[1] === "crit" && c[10].startsWith("Normal damage instead"));
  const bd = DATA.cards.find(c => c[1] === "crit" && c[10].startsWith("Critical damage plus"));
  const fu = DATA.cards.find(c => c[1] === "fumble");
  eq(R.effectiveRule(nh, "critical success"), "normal_hit");
  eq(R.effectiveRule(nh, "success"), "as_rolled");
  eq(R.effectiveRule(bd, "success"), "bonus_die");
  eq(R.effectiveRule(nh, "failure"), "no_damage");
  eq(R.effectiveRule(nh, null), "unknown");
  eq(R.effectiveRule(fu, "critical failure"), "fumble_standard");
  assert(R.bodyText(nh, "normal_hit") === nh[6].slice(R.NH_PREFIX.length) || !nh[6].startsWith(R.NH_PREFIX), "prefix said once");
  const html = cardHTML({card: nh, rule: "no_damage", how: "auto", who: "Mara", attack: "Mara: Longsword"});
  assert(html.includes(esc(t("Crit.Damage.NoDamage"))) && html.includes(nh[5]) && html.includes("Mara: Longsword"), html);
});

// ---- the draw -----------------------------------------------------------------------------------------------------------------

test("crit: the vendored lib reproduces the bot's fixtures, and a seeded draw repeats", () => {
  eq(TGCritDraw.selfCheck(DATA), []);
  const info = R.readAttack(attackMsg());
  const a = R.drawFor(TGCritDraw, DATA, {deck: "crit", info, level: 5, system: "pf2e", count: 3, rng: seeded(3)});
  const b = R.drawFor(TGCritDraw, DATA, {deck: "crit", info, level: 5, system: "pf2e", count: 3, rng: seeded(3)});
  eq(a.cards.map(c => c[0]), b.cards.map(c => c[0]));
  eq(a.cards.length, 3);
  eq(a.opts, {deck: "crit", mode: "melee", genre: "fantasy", tier: TGCritDraw.tierOf(DATA, 5), types: ["slashing"], traits: ["versatile-p"]});
  for (const c of a.cards) assert(c[7].includes("slashing") || c[7].includes("any"), `${c[0]} fits slashing`);
  eq(R.drawFor(TGCritDraw, DATA, {deck: "crit", info, level: 5, system: "pf2e", count: 1, rng: seeded(3)}).cards.length, 1);
});

test("crit: genre by system, tech cards need the tech trait, a typeless attack draws the universal 'any' pool", () => {
  eq(R.genreFor("pf2e"), "fantasy");
  eq(R.genreFor("sf2e"), "scifi");
  eq(R.genreFor("pf2e", "scifi"), "scifi");
  const info = {mode: "ranged", types: ["piercing"], traits: []};
  for (let s = 1; s < 30; s++) {
    const pf = R.drawFor(TGCritDraw, DATA, {deck: "crit", info, level: 10, system: "pf2e", count: 3, rng: seeded(s)});
    for (const c of pf.cards) assert(c[3] === "universal", "no sci-fi cards in a PF2e world");
    const sf = R.drawFor(TGCritDraw, DATA, {deck: "crit", info, level: 10, system: "sf2e", count: 3, rng: seeded(s)});
    for (const c of sf.cards) assert(c[9].length === 0, "tech cards need the tech trait");
  }
  const none = R.drawFor(TGCritDraw, DATA, {deck: "crit", info: {mode: "melee", types: ["holy-water"], traits: []}, level: 1,
    system: "pf2e", count: 3, rng: seeded(2)});
  for (const c of none.cards) eq(c[7], ["any"]);
});

// ---- settings -----------------------------------------------------------------------------------------------------------------

test("crit: settings defaults (off), clean-up of bad values, and the tab reads back", () => {
  eq(defaultConfig()["crit-cards"], {...R.DEFAULTS});
  eq(defaultConfig().access["crit-cards"], [4], "GM-only by default");
  const bad = migrateConfig({schema: 1, "crit-cards": {enabled: true, players: "sometimes", draws: 9, genre: "x", post: "all"}})["crit-cards"];
  eq(bad, {...R.DEFAULTS, enabled: true});
  const form = document.createElement("form");
  form.innerHTML = CRIT_CARDS_TOOL.renderTab(defaultConfig(), {canSave: true});
  form.querySelector('[name="crit-cards.enabled"]').checked = true;
  form.querySelector('[name="crit-cards.draws"]').value = "3";
  form.querySelector('[name="crit-cards.creatures"]').value = "all";
  form.querySelector('[name="crit-cards.post"]').value = "gm";
  form.querySelector('[name="crit-cards.apply"]').value = "confirm";
  const cfg = defaultConfig();
  CRIT_CARDS_TOOL.readTab(readForm(form), cfg);
  eq(cfg["crit-cards"], {...R.DEFAULTS, enabled: true, draws: 3, creatures: "all", post: "gm", apply: "confirm"});
  eq(R.DEFAULTS.apply, "auto", "owner: conditions apply by default");
  // Owner layout: three 50/50 pairs -- the two checkboxes at the top, the two rules, then cards offered beside card style.
  const pairs = [...form.querySelectorAll(".tgt-pair")].map(p => [...p.querySelectorAll(".tgt-pair-cell")]
    .map(c => c.querySelector("[name]").name));
  eq(pairs, [["crit-cards.enabled", "crit-cards.manual"], ["crit-cards.players", "crit-cards.creatures"],
    ["crit-cards.draws", "crit-cards.genre"]]);
  eq(form.querySelector("[name]").name, "crit-cards.enabled", "the checkboxes come first");
  const ro = document.createElement("form");
  ro.innerHTML = CRIT_CARDS_TOOL.renderTab(defaultConfig(), {canSave: false});
  assert([...ro.elements].every(el => el.disabled), "read-only without the permission");
});

// ---- the chat flow (fake world, real main.mjs) --------------------------------------------------------------------------------

test("crit flow: automation off -> nothing drawn; the GM's Draw button draws one card, posted for everyone", async () => {
  await setCrit({});
  const m = await W.receive(attackMsg());
  await wait(50);
  eq(ours("crit-card").length + ours("crit-pick").length, 0);
  const root = document.createElement("div");
  root.innerHTML = `<div class="message-content"></div>`;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(m, root));
  const btn = root.querySelector("[data-tgt-crit-draw]");
  assert(btn, "the Draw button for the GM");
  btn.click();
  const card = await until(() => ours("crit-card").at(-1));
  assert(card, "posted");
  eq(card.whisper, undefined, "visible to all");
  eq(card.flags[ID].source, m.id);
  assert(card.content.includes("Critical card") && card.content.includes("(drawn for Mara)"), card.content);
  const again = document.createElement("div");
  W.hooksFor("renderChatMessageHTML").forEach(h => h(m, again));
  assert(!again.querySelector("[data-tgt-crit-draw]"), "no second draw for the same roll");
  game.user = P1;
  const pr = document.createElement("div");
  W.hooksFor("renderChatMessageHTML").forEach(h => h(m, pr));
  assert(!pr.querySelector("[data-tgt-crit-draw]"), "no button for a Player by default");
  game.user = GM;
});

test("crit flow: 3 cards -> a private picker for the roller + GMs; the player's pick goes over the socket, posts publicly", async () => {
  await setCrit({enabled: true, draws: 3});
  const m = await W.receive(attackMsg());
  const pick = await until(() => ours("crit-pick").find(x => x.flags[ID].source === m.id));
  assert(pick, "picker created");
  assert(pick.whisper.includes("p1") && pick.whisper.includes("gm1") && !pick.whisper.includes("p2"), JSON.stringify(pick.whisper));
  eq(pick.flags[ID].offered.length, 3);
  // A stranger's click is ignored.
  game.user = P2;
  eq(C.mayPick(pick, P2), false);
  game.user = GM;
  eq(await C.resolvePick(pick.id, 0, "p2"), null);
  eq(pick.flags[ID].status, "pending");
  // The player clicks: not the picker's writer, so it goes to the GM's client over the socket.
  game.user = P1;
  const root = document.createElement("div");
  root.innerHTML = pick.content;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(pick, root));
  root.querySelectorAll("[data-tgt-pick]")[1].click();
  await wait(10);
  const sent = W.socketLog.at(-1);
  eq([sent.name, sent.payload.type, sent.payload.index, sent.options.recipients], [`module.${ID}`, "crit-pick", 1, ["user1"]]);
  game.user = GM;
  await C.onSocket(sent.payload, "p1");
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  eq(card.flags[ID].card, pick.flags[ID].offered[1]);
  eq(card.whisper, undefined, "everyone sees the chosen card");
  assert(card.content.includes("(picked by Pat)"), card.content);
  eq(pick.flags[ID].status, "done");
  assert(pick.content.includes("picked by Pat") && !pick.content.includes("data-tgt-pick"), "picker closed");
  eq(await C.resolvePick(pick.id, 0, "user1"), null, "first answer wins");
});

test("crit flow: the GM picks for the player; an NPC's picker goes to the GMs only; post visibility follows the tab", async () => {
  await setCrit({enabled: true, draws: 2, creatures: "all", post: "gm"});
  const m = await W.receive(attackMsg());
  const pick = await until(() => ours("crit-pick").find(x => x.flags[ID].source === m.id));
  await C.clickPick(pick, 0);
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  assert(card.content.includes("(picked by the GM)"), card.content);
  eq(card.whisper, ["gm1"], "GMs only");
  const npc = await W.receive(attackMsg({actor: NPC, author: "user1", natural: 15}));
  const npick = await until(() => ours("crit-pick").find(x => x.flags[ID].source === npc.id));
  assert(npick, "every critical draws for creatures under 'all'");
  eq(npick.whisper, ["gm1"]);
  await C.resolvePick(npick.id, 0, "user1");
  assert(ours("crit-card").some(x => x.flags[ID].source === npc.id && x.content.includes("(picked by the GM)")));
});

test("crit flow: no pick in time -> one at random; a natural 20 that still misses says no damage", async () => {
  C.timing.pickMs = 40;
  await setCrit({enabled: true, draws: 3, post: "roller"});
  const m = await W.receive(attackMsg({outcome: "failure"}));
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  assert(card, "resolved by the timeout");
  assert(card.content.includes("chosen at random"), card.content);
  assert(card.content.includes(esc(t("Crit.Damage.NoDamage"))), "no damage on a natural 20 that misses");
  assert(card.whisper.includes("p1") && card.whisper.includes("gm1"), "roller + GMs");
  C.timing.pickMs = R.PICK_SECONDS * 1000;
});

test("crit flow: nat rule -- a plain critical, a non-natural-1 fumble and other rolls don't draw; a natural-1 fumble does", async () => {
  await setCrit({enabled: true});
  const before = W.messages.length;
  await W.receive(attackMsg({natural: 17}));
  await W.receive(attackMsg({outcome: "criticalFailure", natural: 3}));
  await W.receive(attackMsg({outcome: "success", natural: 15}));
  await wait(60);
  eq(W.messages.length, before + 3, "only the three rolls");
  const f = await W.receive(attackMsg({outcome: "criticalFailure", natural: 1}));
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === f.id));
  assert(card.content.includes("Fumble card") && card.content.includes(esc(t("Crit.Damage.Fumble"))), card.content);
  // The random fumble card applies to the roller on the GM's client (apply is on by default) AFTER the card posts: wait for its
  // applied line and undo it, so no dropped weapon or effect leaks into the later apply tests (the old 1-in-4 flake).
  const line = await until(() => applied(card));
  assert(line, "the fumble card's effects were applied");
  await A.undo(line.flags[ID].receipt);
});

test("crit flow: one client draws -- the active GM's, or the roller's when no GM is online", async () => {
  await setCrit({enabled: true});
  game.user = P1;                                    // a player's client with a GM online: no draw there
  eq(C.drawsHere({author: P1}), false);
  GM.active = false;                                 // no GM online: the roller's own client draws
  eq(C.drawsHere({author: P1}), true);
  eq(C.drawsHere({author: P2}), false);
  const m = await W.receive(attackMsg());
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  eq(card.author.id, "p1");
  GM.active = true;
  game.user = GM;
});

test("crit flow: no card repeats within a combat while others remain", async () => {
  await setCrit({enabled: true, draws: 1});
  game.combat = {id: "c1"};
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const m = await W.receive(attackMsg());
    const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
    assert(!seen.has(card.flags[ID].card), `repeat ${card.flags[ID].card}`);
    seen.add(card.flags[ID].card);
  }
  game.combat = null;
  await setCrit({});
});

test("crit flow: a whispered or blind roll keeps its card private even when cards post publicly", async () => {
  await setCrit({enabled: true});
  const w = await W.receive({...attackMsg(), whisper: ["p1"]});
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === w.id));
  eq(card.whisper.sort(), ["gm1", "p1"]);
  const b = await W.receive({...attackMsg({actor: NPC, author: "user1", natural: 20}), blind: true});
  await setCrit({enabled: true, creatures: "nat"});
  await C.drawForMessage(b);
  const bc = await until(() => ours("crit-card").find(x => x.flags[ID].source === b.id));
  eq(bc.whisper, ["gm1"]);
  await setCrit({});
});

test("crit: only one draw per message even if the hook fires twice; services wired", async () => {
  await setCrit({enabled: true});
  const m = await W.receive(attackMsg());
  await Promise.all([C.onCreateMessage(m), C.onCreateMessage(m)]);
  await wait(60);
  eq(ours("crit-card").filter(x => x.flags[ID].source === m.id).length, 1);
  assert(services.system === "pf2e");
  await setCrit({});
});

// ---- applying the card's conditions (owner 2026-11-29) -------------------------------------------------------------------------

const ACTX = {card: {id: "x", title: "Test"}, deck: "crit", attacker: {uuid: "Actor.a1", name: "Mara", level: 5, signature: "sig-a1"},
  target: {uuid: "Actor.n1", name: "Goblin Boss", signature: "sig-n1"}, damageType: "slashing", position: () => null,
  conditionUuid: slug => `${compendiumRef("pf2e.conditionitems")}${slug}`};

test("apply plan: every op kind maps to a PF2e action, or is stated for the GM", () => {
  const {actions, stated} = P.planOps([
    {op: "condition", who: "target", name: "frightened", value: 2},
    {op: "condition", who: "target", name: "stupefied", value: 1, until: "target_next_turn_end"},
    {op: "prone", who: "target"},
    {op: "persistent", who: "target", dice: "2d6", type: "bleed"},
    {op: "modifier", who: "target", applies_to: "saving-throw:reflex", value: -1, bonus_type: "status", until: "next_turn_end"},
    {op: "speed_penalty", who: "target", feet: 10, rounds: 1},
    {op: "no_reactions", who: "target", until: "next_turn_start"},
    {op: "off_guard_to", who: "target", rounds: 2},
    {op: "map_penalty", who: "self", value: 1},
    {op: "drop_held", who: "self", what: "weapon"},
    {op: "save", who: "self", type: "reflex", dc: "level", on: {}},
    {op: "damage", who: "self", dice: "1d4", type: "same"},
    {op: "gm", who: "target", text: "Describe it."},
  ], ACTX);
  eq(actions.map(a => [a.role, a.type]), [["target", "condition"], ["target", "effect"], ["target", "condition"], ["target", "persistent"],
    ["target", "effect"], ["target", "effect"], ["target", "effect"], ["attacker", "effect"], ["attacker", "effect"], ["attacker", "drop"],
    ["attacker", "save"]]);
  eq(actions[0].line, "Frightened 2 on Goblin Boss");
  const grant = actions[1].source.system.rules[0];
  eq(grant, {key: "GrantItem", uuid: `${compendiumRef("pf2e.conditionitems")}stupefied`,
    alterations: [{itemType: "condition", mode: "override", property: "badge-value", value: 1}]});
  eq(actions[1].source.system.context.origin.actor, "Actor.n1", "the target's own turn measures 'its next turn'");
  eq(actions[4].source.system.rules, [{key: "FlatModifier", selector: "reflex", type: "status", value: -1}]);
  eq(actions[5].source.system.rules[0].selector, "all-speeds");
  eq(actions[6].source.system.rules, [], "no reactions: a reminder effect");
  const eph = actions[7].source.system.rules[0];
  eq([eph.key, eph.affects, eph.predicate, eph.uuid], ["EphemeralEffect", "target", ["target:signature:sig-n1"],
    `${compendiumRef("pf2e.conditionitems")}off-guard`]);
  eq(actions[7].source.system.duration, {value: 2, unit: "rounds", expiry: "turn-start", sustained: false});
  eq(actions[8].source.system.duration, {value: 0, unit: "rounds", expiry: "turn-end", sustained: false});
  eq(stated, ["Mara takes 1d4 slashing damage (GM: roll and apply)", "GM: Describe it."]);
});

test("apply plan: durations follow the clock creature's turn; no target -> stated", () => {
  const pos = {current: "current", later: "later", earlier: "earlier", none: null};
  const d = (until, p) => {
    const x = P.durationFor({until}, "target", () => pos[p]);
    return [x.value, x.expiry];
  };
  eq(d("next_turn_end", "current"), [1, "turn-end"]);
  eq(d("next_turn_end", "later"), [0, "turn-end"]);
  eq(d("next_turn_end", "earlier"), [1, "turn-end"]);
  eq(d("next_turn_start", "later"), [0, "turn-start"]);
  eq(d("turn_end", "current"), [0, "turn-end"]);
  eq(P.durationFor({minutes: 1}, "target"), {value: 1, unit: "minutes", expiry: "turn-start", clock: "attacker"});
  eq(P.durationFor({until: "attacker_turn_end"}, "target", () => "current").clock, "attacker");
  eq(P.durationFor({}, "target"), null);
  const none = P.planOps([{op: "prone", who: "target"}], {...ACTX, target: null});
  eq(none.actions, []);
  assert(/no target was set/.test(none.stated[0]), none.stated[0]);
  eq(P.saveDC("level", {level: 5}), 20);
  eq(P.saveDC("attacker", {level: 5, classDCs: [21, 23]}), 23);
  eq(P.saveDC("attacker", {level: 5, classDCs: []}), 20);
});

test("apply plan: every card's ops in the dataset plan without errors (crits on the target, fumbles on the roller)", () => {
  eq(Object.keys(FULL.effects).length, DATA.cards.length, "every card carries its effects");
  for (const card of DATA.cards) {
    const ops = FULL.effects[card[0]];
    const {actions} = P.planOps(ops, {...ACTX, deck: card[1], card: {id: card[0], title: card[4]}});
    for (const a of actions) {
      if (card[1] === "fumble") assert(a.role === "attacker", `${card[0]} acts on the roller`);
      if (a.type === "effect") assert(a.source.type === "effect" && a.source.system.rules, card[0]);
    }
  }
});

async function cardMessage(id, {author = "user1", target = "Actor.n1", whisper} = {}) {
  const row = DATA.cards.find(c => c[0] === id);
  const prev = game.user;
  game.user = W.game.users.get(author);
  const m = await ChatMessage.create({content: "card", whisper, flags: {[ID]: {kind: "crit-card", card: id, title: row[4], deck: row[1],
    attackerUuid: "Actor.a1", targetUuid: target, weaponUuid: "Actor.a1.Item.w1", damageType: "slashing", level: 5}}});
  game.user = prev;
  return m;
}
const applied = card => ours("crit-applied").find(x => x.flags[ID].cardMessage === card.id);
/** Clear what the earlier flow tests' cards applied (conditions apply by default). */
function resetActors() {
  for (const a of [PC, NPC]) for (const [id, item] of a.items) if (item !== SWORD) a.items.delete(id);
  SWORD.system.equipped = {carryType: "held", handsHeld: 1};      // in hand again, whatever an earlier card did
}

test("apply: a crit card's persistent bleed goes on the target, its off-guard-to-you on the attacker; Undo takes both back", async () => {
  await setCrit({});
  resetActors();
  const before = [NPC.items.size, PC.effects().length];
  const card = await cardMessage("crit-slas-mod-001");
  const msg = await A.applyCard(card);
  eq(NPC.items.size, before[0] + 1, "the persistent damage condition");
  const pd = [...NPC.items.values()].at(-1);
  eq([pd.type, pd.system.persistent], ["condition", {formula: "2d6", damageType: "bleed", dc: 15}]);
  const eff = PC.effects().at(-1);
  eq(eff.system.rules[0].predicate, ["target:signature:sig-n1"]);
  assert(msg.content.includes("2d6 persistent bleed damage on Goblin Boss"), msg.content);
  eq(msg.flags[ID].receipt.length, 2);
  const root = document.createElement("div");
  root.innerHTML = msg.content;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(msg, root));
  root.querySelector("[data-tgt-undo]").click();
  await until(() => msg.flags[ID].undone);
  eq([NPC.items.size, PC.effects().length], before, "undone");
  assert(msg.content.includes("Undone"), msg.content);
  game.user = P1;
  const pr = document.createElement("div");
  pr.innerHTML = A.appliedHTML({title: "x", lines: ["a"], stated: []});
  W.hooksFor("renderChatMessageHTML").forEach(h => h({flags: {[ID]: {kind: "crit-applied", undone: false}}}, pr));
  eq(pr.querySelectorAll("[data-tgt-undo]").length, 0, "no Undo for players");
  game.user = GM;
});

test("apply: a timed condition is an effect granting it; an untimed one raises the value (the higher wins); Undo restores it", async () => {
  resetActors();
  const card = await cardMessage("crit-blud-min-001");
  const msg = await A.applyCard(card);
  const eff = NPC.effects().at(-1);
  eq(eff.system.rules[0].uuid, `${compendiumRef("pf2e.conditionitems")}stupefied`);
  eq(eff.system.context.origin.actor, "Actor.n1");
  await A.undo(msg.flags[ID].receipt);
  const run = value => A.execute(P.planOps([{op: "condition", who: "target", name: "frightened", value}], ACTX), ACTX, {target: NPC, attacker: PC});
  const fr = await run(1);
  const fr2 = await run(2);
  eq(NPC.conditions().filter(c => c[0] === "frightened"), [["frightened", 2]]);
  const fr3 = await run(1);
  assert(fr3.lines[0].endsWith("(already)"), fr3.lines[0]);
  await A.undo(fr2.receipt);
  eq(NPC.conditions().filter(c => c[0] === "frightened"), [["frightened", 1]]);
  await A.undo(fr.receipt);
  eq(NPC.conditions().filter(c => c[0] === "frightened"), []);
});

test("apply: a fumble's save is rolled by the roller vs the level DC, then that degree's ops (failure drops the weapon; Undo picks it up)", async () => {
  resetActors();
  PC.saveDegree = 1;
  const msg = await A.applyCard(await cardMessage("fumb-any-min-001"));
  eq(PC.saveRolls.at(-1), {type: "reflex", dc: 20});
  eq(SWORD.system.equipped.carryType, "dropped");
  assert(msg.content.includes("against DC 20: failure") && msg.content.includes("drops the weapon"), msg.content);
  await A.undo(msg.flags[ID].receipt);
  eq(SWORD.system.equipped, {carryType: "held", handsHeld: 1});
  PC.saveDegree = 2;
  const ok = await A.applyCard(await cardMessage("fumb-any-min-001"));
  assert(ok.content.includes("success") && PC.effects().some(e => /Off-Guard/.test(e.name)), ok.content);
  await A.undo(ok.flags[ID].receipt);
  eq(PC.effects().length, 0);
});

test("apply: fumble self-damage and other GM-run parts are stated, never applied", async () => {
  const msg = await A.applyCard(await cardMessage("fumb-any-min-401"));
  assert(msg.content.includes("Mara takes 1d4 slashing damage (GM: roll and apply)"), msg.content);
  eq(msg.flags[ID].receipt, []);
});

test("apply flow: auto on the GM's client after a drawn card; confirm mode waits for the GM's Apply; off states only", async () => {
  await setCrit({enabled: true});
  const m = await W.receive(attackMsg());
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  const line = await until(() => applied(card));
  assert(line, "applied automatically");
  eq(card.flags[ID].targetUuid, "Actor.n1");
  await A.undo(line.flags[ID].receipt);

  await setCrit({enabled: true, apply: "confirm"});
  const m2 = await W.receive(attackMsg());
  const card2 = await until(() => ours("crit-card").find(x => x.flags[ID].source === m2.id));
  const ask = await until(() => ours("crit-apply").find(x => x.flags[ID].cardMessage === card2.id));
  eq(ask.whisper, ["gm1"]);
  assert(!applied(card2), "nothing yet");
  const root = document.createElement("div");
  root.innerHTML = ask.content;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(ask, root));
  root.querySelector('[data-tgt-apply="yes"]').click();
  const line2 = await until(() => applied(card2));
  assert(line2, "applied after the GM's yes");
  eq(ask.flags[ID].status, "done");
  await A.undo(line2.flags[ID].receipt);

  await setCrit({enabled: true, apply: "off"});
  const m3 = await W.receive(attackMsg());
  const card3 = await until(() => ours("crit-card").find(x => x.flags[ID].source === m3.id));
  await wait(60);
  assert(!applied(card3) && !ours("crit-apply").some(x => x.flags[ID].cardMessage === card3.id));
  assert(card3.content.includes(esc(t("Crit.GmNoteAll"))), "the card tells the GM to apply the effects");
  await setCrit({});
});

test("apply flow: a card posted on a player's client goes to the GM over the socket and waits for a GM's yes", async () => {
  await setCrit({enabled: true});
  const card = await cardMessage("crit-any-min-002", {author: "p1"});
  game.user = P1;
  await A.afterCard(card);
  const sent = W.socketLog.at(-1);
  eq([sent.payload.type, sent.options.recipients], ["crit-apply", ["user1"]]);
  game.user = GM;
  await C.onSocket(sent.payload, "p1");
  const ask = await until(() => ours("crit-apply").find(x => x.flags[ID].cardMessage === card.id));
  assert(ask && !applied(card), "a player's card never applies without a GM's yes");
  await A.confirm(ask, true);
  const line = await until(() => applied(card));
  assert(line.content.includes("penalty to attack on Goblin Boss"), line.content);
  await A.undo(line.flags[ID].receipt);
  await setCrit({});
});

// ---- 0.2.1: condition links in the card text (owner 2026-11-29) ----------------------------------------------------------------

test("links: conditions named on a card become the system's @UUID condition links (valued ones keep their number)", () => {
  const uuidOf = slug => `${compendiumRef("pf2e.conditionitems")}${slug}`;
  eq(V.linkConditions("The target is clumsy 1 and off-guard for 2 rounds; it falls prone.", uuidOf),
    `The target is @UUID[${compendiumRef("pf2e.conditionitems")}clumsy]{Clumsy 1} and `
    + `@UUID[${compendiumRef("pf2e.conditionitems")}off-guard]{Off-Guard} for 2 rounds; it falls @UUID[${compendiumRef("pf2e.conditionitems")}prone]{Prone}.`);
  eq(V.linkConditions("Frightened 2, then Hidden.", uuidOf), `@UUID[${compendiumRef("pf2e.conditionitems")}frightened]{Frightened 2}, then Hidden.`);
  eq(V.linkConditions("prone 2 rounds", uuidOf), `@UUID[${compendiumRef("pf2e.conditionitems")}prone]{Prone} 2 rounds`, "no number on an unvalued one");
  eq(V.linkConditions("clumsy 1", () => null), "clumsy 1", "no entry -> plain text");
  eq(V.linkConditions("clumsy 1", null), "clumsy 1");
});

test("0.2.1 owner case: the GM's Draw button with a target set -> the card links its conditions and they apply to the target", async () => {
  await setCrit({});                                   // automatic drawing OFF, Apply on Automatically (the defaults)
  resetActors();
  C.timing.rng = () => 0;                              // the same card every time, so the check below is about a known card
  const m = await W.receive(attackMsg({target: "Actor.n1"}));
  await wait(40);
  eq(ours("crit-card").filter(x => x.flags[ID].source === m.id).length, 0, "nothing drawn automatically");
  const root = document.createElement("div");
  root.innerHTML = `<div class="message-content"></div>`;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(m, root));
  root.querySelector("[data-tgt-crit-draw]").click();
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  eq([card.flags[ID].targetUuid, card.flags[ID].attackerUuid], ["Actor.n1", "Actor.a1"], "the button path keeps the roll's target");
  const ops = FULL.effects[card.flags[ID].card];
  const line = await until(() => applied(card));
  assert(line, "applied on the GM's client after a button draw");
  assert(line.flags[ID].receipt.length > 0, "something was written: " + line.content);
  const onTarget = ops.filter(o => (o.who ?? "target") === "target" && ["condition", "prone", "persistent", "modifier", "speed_penalty",
    "no_reactions"].includes(o.op)).length;
  eq(NPC.items.size, onTarget, `the target got the card's ${onTarget} effect(s)`);
  const body = /tgt-crit-text">([\s\S]*?)<\/p>/.exec(card.content)[1];
  for (const w of V.LINKED_CONDITIONS) {
    const plain = new RegExp(String.raw`(^|[^{\w-])${w}(?![\w-])`, "i");
    assert(!plain.test(body.replace(/@UUID\[[^\]]+\]\{[^}]+\}/g, "")), `"${w}" left unlinked: ${body}`);
  }
  assert(/@UUID\[Compendium\.pf2e\.conditionitems\.Item\.[a-z-]+\]\{/.test(body + line.content), "links present: " + body);
  await A.undo(line.flags[ID].receipt);
  C.timing.rng = Math.random;
});

test("the module version (0.10.0) and the condition uuid comes from the system's condition (compendium entry)", async () => {
  eq(A.conditionUuid("clumsy"), `${compendiumRef("pf2e.conditionitems")}clumsy`);
  const saved = game.pf2e;
  game.pf2e = {ConditionManager: {getCondition: () => ({uuid: `${compendiumRef("pf2e.conditionitems")}abc`, _stats: {}})}};
  eq(A.conditionUuid("clumsy"), `${compendiumRef("pf2e.conditionitems")}abc`, "falls back to the condition's own compendium uuid");
  game.pf2e = {ConditionManager: {getCondition: () => ({uuid: "Actor.x.Item.y", _stats: {}})}};
  eq(A.conditionUuid("clumsy"), null, "never a world item");
  game.pf2e = saved;
  const manifest = await (await fetch(new URL("../module.json", import.meta.url))).json();
  eq(manifest.version, "0.10.0");
  assert(manifest.download.endsWith("/foundry-module/0.10.0/module.zip"), manifest.download);
});

test("0.2.1 drag links: the card carries the system's draggable links for every condition and effect it gives, in every Apply mode", async () => {
  for (const apply of ["auto", "off", "confirm"]) {
    await setCrit({apply});
    resetActors();
    // crit-slas-mod-001: 2d6 persistent bleed + off-guard to you for 2 rounds; crit-any-min-002: -1 status to attacks (timed)
    const out = await A.dragLinks("crit-slas-mod-001", {attackerUuid: "Actor.a1", targetUuid: "Actor.n1", level: 5});
    assert(out.html.includes("@Damage[2d6[persistent,bleed]]"), out.html);
    assert(/<a class="content-link tgt-effect-link" draggable="true" data-tgt-effect="0"/.test(out.html), out.html);
    eq(out.sources[0].system.rules[0].key, "EphemeralEffect");
  }
  const timed = await A.dragLinks("crit-any-min-002", {attackerUuid: "Actor.a1", targetUuid: "Actor.n1", level: 5});
  eq(timed.sources[0].system.rules, [{key: "FlatModifier", selector: "attack", type: "status", value: -1}]);
  const cond = await A.dragLinks("crit-blud-min-001", {attackerUuid: "Actor.a1", targetUuid: "Actor.n1", level: 5});
  eq(cond.sources[0].system.rules[0].alterations[0].value, 1, "the timed Stupefied 1 effect carries its value");
  assert(cond.html.includes(`@UUID[${compendiumRef("pf2e.conditionitems")}stupefied]{Stupefied 1}`), "and the plain condition link: " + cond.html);
  const save = await A.dragLinks("fumb-any-min-001", {attackerUuid: "Actor.a1", targetUuid: "Actor.n1", level: 5});
  assert(save.html.includes("@Check[reflex|dc:20]"), save.html);
  assert(save.html.includes(`@UUID[${compendiumRef("pf2e.conditionitems")}off-guard]{Off-Guard}`) || save.sources.length, save.html);
  // A valued untimed condition is a @UUID link whose text carries the value (PF2e reads the value from the link text on drag).
  const fr = DATA.cards.find(c => (FULL.effects[c[0]] ?? []).some(o => o.op === "condition" && o.value && !o.until && !o.rounds && !o.minutes));
  if (fr) {
    const op = FULL.effects[fr[0]].find(o => o.op === "condition" && o.value && !o.until && !o.rounds && !o.minutes);
    const html = (await A.dragLinks(fr[0], {attackerUuid: "Actor.a1", targetUuid: "Actor.n1"})).html;
    const label = op.name.replace(/(^|-)([a-z])/g, (m, a, b) => a + b.toUpperCase()) + ` ${op.value}`;
    assert(html.includes(`@UUID[${compendiumRef("pf2e.conditionitems")}${op.name}]{${label}}`), html);
  }
  // No target set: the links are still there (the manual fallback), with no clock creature on the effects.
  const none = await A.dragLinks("crit-slas-mod-001", {attackerUuid: "Actor.a1", targetUuid: null});
  assert(none.html.includes("@Damage[2d6[persistent,bleed]]"), none.html);
  await setCrit({});
});

test("0.2.1 drag links: a posted card (button draw, apply off) has them, and dragging an effect link hands Foundry the effect item", async () => {
  await setCrit({apply: "off"});
  C.timing.rng = () => 0;
  const m = await W.receive(attackMsg());
  const root = document.createElement("div");
  root.innerHTML = `<div class="message-content"></div>`;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(m, root));
  root.querySelector("[data-tgt-crit-draw]").click();
  const card = await until(() => ours("crit-card").find(x => x.flags[ID].source === m.id));
  C.timing.rng = Math.random;
  const ops = FULL.effects[card.flags[ID].card];
  const wants = ops.length ? /tgt-crit-drag/ : /./;
  assert(wants.test(card.content), card.content);
  const view = document.createElement("div");
  view.innerHTML = card.content;
  W.hooksFor("renderChatMessageHTML").forEach(h => h(card, view));
  const link = view.querySelector("[data-tgt-effect]");
  if (link) {
    eq(link.getAttribute("draggable"), "true");
    const dt = new DataTransfer();
    link.dispatchEvent(new DragEvent("dragstart", {bubbles: true, dataTransfer: dt}));
    const data = JSON.parse(dt.getData("text/plain"));
    eq([data.type, data.data.type], ["Item", "effect"]);
    eq(data.data, card.flags[ID].dragEffects[Number(link.dataset.tgtEffect)]);
  }
  await setCrit({});
});
