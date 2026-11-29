// Crit / fumble cards: the pure rules over real PF2e-shaped roll messages (the field paths the system writes), the draw on the real
// dataset with the vendored lib, the settings tab, and the chat flow end to end in the fake world (the real main.mjs): who draws, the
// private picker, a player's pick over the socket, the GM's pick, the 30-second timeout, visibility, no-repeat in a combat.

import {CRIT_CARDS_TOOL} from "../scripts/apps/crit-cards-tab.mjs";
import * as C from "../scripts/crit/crit-cards.mjs";
import * as R from "../scripts/crit/crit-rules.mjs";
import {cardHTML} from "../scripts/crit/crit-views.mjs";
import {defaultConfig, migrateConfig} from "../scripts/settings/config.mjs";
import {readForm} from "../scripts/settings/panel-views.mjs";
import {services} from "../scripts/services.mjs";
import TGCritDraw from "../scripts/vendor/crit-draw.mjs";
import {esc} from "../scripts/util/html.mjs";
import {t} from "../scripts/util/i18n.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const DATA = (await (await fetch(new URL("../data/snapshot/crit-cards.json", import.meta.url))).json()).data;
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
  postRoll = true} = {}) {
  const opts = options ?? ["item:damage:type:slashing", "item:melee", "item:trait:versatile-p", "item:category:martial"];
  return {
    author, actor, speaker: {alias: actor?.name, actor: actor?.id ?? null},
    flags: {[ns]: {
      context: {type, outcome, unadjustedOutcome: outcome, options: opts, isReroll: false,
        contextualOptions: {postRoll: postRoll ? [`check:total:${natural + 12}`, `check:total:natural:${natural}`] : []}},
      origin: {uuid: "Actor.a1.Item.w1", type: "weapon", actor: "Actor.a1"},
    }},
    rolls: [{dice: [{results: [{result: natural, active: true}]}]}],
  };
}

const P1 = {id: "p1", name: "Pat", role: 1, isGM: false, active: true, can: () => false};
const P2 = {id: "p2", name: "Sam", role: 1, isGM: false, active: true, can: () => false};
const PC = {id: "a1", name: "Mara", level: 5, hasPlayerOwner: true, testUserPermission: u => u.id === "p1"};
const NPC = {id: "n1", name: "Goblin Boss", level: 3, hasPlayerOwner: false, testUserPermission: () => false};
const GM = W.user;
W.game.users.push(P1, P2);
globalThis.fromUuidSync = () => ({name: "Longsword"});

async function setCrit(values) {
  game.user = GM;
  await game.settings.set(ID, "config", {schema: 1, "crit-cards": values});
}
const ours = kind => W.messages.filter(m => m.flags?.[ID]?.kind === kind);

// ---- the roll data ------------------------------------------------------------------------------------------------------------

test("crit: readAttack reads the Strike's degree, natural d20, damage type, traits and mode from flags.pf2e.context", () => {
  const info = R.readAttack(attackMsg(), "pf2e");
  eq(info, {kind: "strike", degree: "critical success", natural: 20, types: ["slashing"], traits: ["versatile-p"], mode: "melee",
    itemUuid: "Actor.a1.Item.w1", isReroll: false});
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
  const cfg = defaultConfig();
  CRIT_CARDS_TOOL.readTab(readForm(form), cfg);
  eq(cfg["crit-cards"], {...R.DEFAULTS, enabled: true, draws: 3, creatures: "all", post: "gm"});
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
