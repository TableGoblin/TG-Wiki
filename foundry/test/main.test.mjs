// The real entry point (scripts/main.mjs) in a fake PF2e world: what it registers, the api, the scene-control buttons by role,
// and the GM Screen end to end (open, tick, remembered per user, post to chat, save as journal -- once, then updated).

import {createFakeWorld} from "./fake-world.mjs";
import {assert, eq, test} from "./runner.mjs";

const stage = document.createElement("div");
stage.hidden = true;
document.body.append(stage);
export const W = await createFakeWorld({system: "pf2e", role: 4, stage});
const ID = "pf2e-table-goblin-tools";
const wait = ms => new Promise(r => setTimeout(r, ms));

test("init registers the hidden world config, active town, treasure plans, migrations and table link, one per-user view state, the link's two client settings, the hidden showDeveloper client setting, ONE settings button and a keybinding", () => {
  eq([...W.settings.keys()].sort(), [`${ID}.activeTown`, `${ID}.config`, `${ID}.linkKeys`, `${ID}.linkStatus`, `${ID}.migrations`, `${ID}.showDeveloper`,
    `${ID}.tableLink`, `${ID}.treasurePlans`, `${ID}.viewState`]);
  for (const cfg of W.settings.values()) eq(cfg.config, false, "no loose settings in the list");
  eq(W.settings.get(`${ID}.config`).scope, "world");
  eq(W.settings.get(`${ID}.viewState`).scope, "user");
  eq(W.settings.get(`${ID}.showDeveloper`).scope, "client");
  eq(W.settings.get(`${ID}.showDeveloper`).default, false);
  eq([...W.menus.keys()], [`${ID}.panel`]);
  assert(W.keybindings.has(`${ID}.openGmScreen`));
});

test("the hidden showDeveloper setting: off by default, on from the console (game.settings.set)", async () => {
  const {services} = await import("../scripts/services.mjs");
  eq(services.showDeveloper(), false);
  await game.settings.set(ID, "showDeveloper", true);
  eq(services.showDeveloper(), true);
  await game.settings.set(ID, "showDeveloper", false);
  eq(services.showDeveloper(), false);
});

test("the api: tools, system, data, open", async () => {
  eq(W.api.tools(), ["gm-screen", "crit-cards", "trinkets", "monster-parts", "towns", "treasure"]);
  eq(W.api.system, "pf2e");
  eq((await W.api.data.get("gm-screen-pf2e")).system, "pf2e");
});

test("scene controls: the GM Screen button for the GM; hidden for a Player until allowed", async () => {
  W.user.role = 4;
  eq(W.controls().tokens.tools["tgt-gm-screen"].visible, true);
  W.user.role = 1;
  eq(W.controls().tokens.tools["tgt-gm-screen"].visible, false);
  W.permissions.SETTINGS_MODIFY = true;
  await game.settings.set(ID, "config", {schema: 1, access: {"gm-screen": [1, 4]}});
  eq(W.controls().tokens.tools["tgt-gm-screen"].visible, true);
  await game.settings.set(ID, "config", {});
  W.user.role = 4;
});

test("a Player can't open the GM Screen by macro either (until allowed)", async () => {
  W.user.role = 1;
  W.notes.length = 0;
  const app = await W.api.open("gm-screen");
  assert(!app?.element, "refused");
  assert(W.notes.some(([lvl, m]) => lvl === "warn" && /access to the GM Screen/.test(m)), JSON.stringify(W.notes));
  W.user.role = 4;
});

test("the GM Screen end to end: ticks remembered per user, Post whispers to the GMs, the journal is made once then updated", async () => {
  const app = await W.api.open("gm-screen");
  assert(app.element, "opened");
  const box = app.element.querySelector('input[data-section="falling"]');
  box.checked = true;
  box.dispatchEvent(new Event("change", {bubbles: true}));
  assert(!app.element.querySelector('[data-section-block="falling"]').classList.contains("tgt-hidden"), "shown at once");
  await wait(400);
  eq(game.settings.get(ID, "viewState")["gm-screen:pf2e"].sections.falling, true, "saved for this user");

  app.element.querySelector('[data-action="postSub"][data-sub="falling--falling-objects"]').click();
  await wait(20);
  const msg = W.chat.at(-1);
  assert(msg.content.includes("Falling: Falling Objects") || msg.content.includes("Falling"), msg.content.slice(0, 200));
  assert(msg.whisper.includes("gm1"), "a whisper to the GMs by default");
  assert(msg.content.includes("ORC License"));

  app.element.querySelector('[data-action="saveJournal"]').click();
  await wait(30);
  eq(W.journals.length, 1);
  eq(W.journals[0].pages.length, 5, "the four defaults + Falling");
  eq(W.folders.length, 0, "one journal: no folder (owner 2026-11-29)");
  eq(W.journals[0].folder, null, "the GM Screen journal sits at the top level");
  app.element.querySelector('[data-action="hideAll"]').click();
  app.element.querySelector('input[data-section="treat-wounds"]').click();
  app.element.querySelector('[data-action="saveJournal"]').click();
  await wait(30);
  eq(W.journals.length, 1, "updated, never duplicated");
  eq(W.journals[0].pages.map(p => p.name), ["Treat Wounds"]);
  await app.close();
  const again = await W.api.open("gm-screen");
  assert(again.element.querySelector('input[data-section="treat-wounds"]').checked, "ticks come back");
  assert(!again.element.querySelector('input[data-section="conditions"]').checked);
  again.element.querySelector('[data-action="defaults"]').click();
  await wait(400);
  await again.close();
});

test("public post mode from the settings", async () => {
  await game.settings.set(ID, "config", {schema: 1, "gm-screen": {postMode: "public"}});
  const app = await W.api.open("gm-screen");
  app.element.querySelector('[data-action="postSub"]').click();
  await wait(20);
  eq(W.chat.at(-1).whisper, undefined);
  await app.close();
  await game.settings.set(ID, "config", {});
});
