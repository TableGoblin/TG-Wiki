// Quick GM access (0.3.1): the "Table Goblin" scene-control group (GMs only, a button per tool and the settings), the launcher that
// api.open() opens, the hotbar macro (made once per GM in the first empty slot, never over an occupied one, never made again), and
// the footer's Discord server link (the bot-install link is gone).

import {MACRO_COMMAND, ensureHotbarMacro, firstEmptySlot} from "../scripts/apps/quick-access.mjs";
import {DISCORD_INVITE_URL} from "../scripts/constants.mjs";
import {footerHTML} from "../scripts/foundry/docs.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const wait = ms => new Promise(r => setTimeout(r, ms));
const asGM = () => {
  W.user.role = 4;
  W.user.isGM = true;
  W.permissions.SETTINGS_MODIFY = true;
};

test("hotbar: the GM's first load made the Table Goblin Tools macro, in the first empty slot, owned by that GM", () => {
  eq(W.macros.length, 1);
  const m = W.macros[0];
  eq([m.name, m.type, m.command], ["Table Goblin Tools", "script", MACRO_COMMAND]);
  eq(m.command, `game.modules.get("${ID}")?.api?.open();`);
  eq(m.ownership, {default: 0, [W.user.id]: 3});
  eq(W.user.hotbar, {1: m.id});
  eq(W.user.flags[ID].hotbarMacro.id, m.id, "remembered on the user");
});

test("hotbar: never made again (even after the GM deleted it); never over an occupied slot; off by the General tab's option", async () => {
  asGM();
  W.macros.length = 0;
  W.user.hotbar = {};
  eq(await ensureHotbarMacro(), null, "deleted stays deleted");
  eq(W.macros.length, 0);

  W.user.flags[ID] = {};                                           // a second GM, say: no flag yet
  W.macros.push({id: "mine1", name: "My macro"});
  W.user.hotbar = {1: "mine1", 2: "gone", 3: "mine1"};
  const made = await ensureHotbarMacro();
  eq(made.slot, 2, "slot 1 is occupied; slot 2 points at a deleted macro, so it is empty");
  eq(W.user.hotbar[1], "mine1", "never overwritten");
  eq(firstEmptySlot({}, () => true), 1);
  eq(firstEmptySlot(Object.fromEntries(Array.from({length: 50}, (_, i) => [i + 1, "x"])), () => true), null, "a full hotbar: none");

  W.user.flags[ID] = {};
  await game.settings.set(ID, "config", {schema: 1, general: {hotbarMacro: false}});
  eq(await ensureHotbarMacro(), null, "turned off");
  await game.settings.set(ID, "config", {});
  W.user.isGM = false;
  eq(await ensureHotbarMacro(), null, "players never get one");
  asGM();
  W.user.flags[ID] = {hotbarMacro: {id: made.macro.id}};
});

test("scene controls: a Table Goblin group for GMs with a button per tool and the settings; hidden from players", async () => {
  asGM();
  const group = W.controls().tablegoblin;
  assert(group, "the group");
  eq(group.visible, true);
  eq(Object.keys(group.tools), ["tgt-q-gm-screen", "tgt-q-crit-cards", "tgt-q-trinkets", "tgt-q-monster-parts", "tgt-q-towns", "tgt-q-treasure", "tgt-q-creature-tokens", "tgt-q-settings"]);
  assert(Object.values(group.tools).every(tool => tool.button), "buttons, not modes");
  eq(group.tools["tgt-q-towns"].title, "TGT.Towns.Title");
  group.tools["tgt-q-towns"].onChange();
  for (let i = 0; i < 100 && !foundry.applications.instances.get("tgt-towns"); i++) await wait(20);
  const towns = foundry.applications.instances.get("tgt-towns");
  assert(towns?.element, "Towns opened");
  await towns.close();
  group.tools["tgt-q-crit-cards"].onChange();
  for (let i = 0; i < 100 && !foundry.applications.instances.get("tgt-settings"); i++) await wait(20);
  const settings = foundry.applications.instances.get("tgt-settings");
  eq(settings?.activeTab, "crit-cards", "Crit cards opens its settings tab (it has no window)");
  await settings.close();
  assert(W.controls().tokens.tools["tgt-towns"], "the Token controls' buttons stay");
  W.user.role = 1;
  W.user.isGM = false;
  eq(W.controls().tablegoblin.visible, false, "players: no group");
  asGM();
});

test("api.open() opens the launcher (the macro's command); its buttons open each tool", async () => {
  asGM();
  const app = await W.api.open();
  assert(app?.element?.id === "tgt-launcher", "the launcher");
  eq([...app.element.querySelectorAll('[data-action="launch"]')].map(b => b.dataset.tool), ["gm-screen", "crit-cards", "trinkets", "monster-parts", "towns", "treasure", "creature-tokens", "settings"]);
  app.element.querySelector('[data-tool="gm-screen"]').click();
  for (let i = 0; i < 100 && !foundry.applications.instances.get("tgt-gm-screen"); i++) await wait(20);
  const gm = foundry.applications.instances.get("tgt-gm-screen");
  assert(gm?.element, "the GM Screen opened");
  await gm.close();
  assert(!foundry.applications.instances.get("tgt-launcher"), "the launcher closes after a pick");
  const s = await W.api.open("settings");
  assert(s?.element, "api.open(\"settings\")");
  await s.close();
});

test("footer: the Discord server join link replaced the bot-install link", async () => {
  eq(DISCORD_INVITE_URL, "https://discord.gg/cHMex5xFsV");
  const html = footerHTML();
  assert(html.includes('href="https://discord.gg/cHMex5xFsV"') && html.includes("Join the Table Goblin Discord"), html);
  assert(html.includes("tablegoblin.com"), "the website link stays");
  for (const file of ["../README.md", "../lang/en.json", "../module.json", "../scripts/constants.mjs", "../scripts/foundry/docs.mjs"]) {
    const text = await (await fetch(new URL(file, import.meta.url))).text();
    assert(!/oauth2\/authorize|client_id=/.test(text), `${file} still has the bot-install link`);
  }
});
