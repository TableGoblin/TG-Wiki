// The settings window: tab order, the Permissions grid, reading the form back, and the window itself through the stub ApplicationV2.

import {GM_SCREEN_TOOL} from "../scripts/apps/gm-screen-tab.mjs";
import {ROLES} from "../scripts/constants.mjs";
import {defaultConfig, migrateConfig} from "../scripts/settings/config.mjs";
import {applyCoreForm, panelTabs, readForm, renderPanel, showDeveloperSection} from "../scripts/settings/panel-views.mjs";
import {_resetRegistry, orderedTools, registerTool} from "../scripts/settings/registry.mjs";
import {services, setServices} from "../scripts/services.mjs";
import {t} from "../scripts/util/i18n.mjs";
import {assert, eq, test} from "./runner.mjs";

function vm(config = defaultConfig(), canSave = true, showDeveloper = false) {
  const tools = [GM_SCREEN_TOOL];
  return {config, tools, canSave, showDeveloper, active: "general", tabs: panelTabs(tools, t), dataRows: [], siteIndex: null, system: "pf2e",
    systemTitle: "Pathfinder Second Edition", storageKind: "indexeddb",
    toolPanels: {"gm-screen": GM_SCREEN_TOOL.renderTab(config, {canSave})}};
}

function form(html) {
  const f = document.createElement("form");
  f.innerHTML = html;
  return f;
}

test("tabs: General, Permissions, then each tool", () => {
  eq(panelTabs([GM_SCREEN_TOOL], t).map(x => x.id), ["general", "access", "gm-screen"]);
  const f = form(renderPanel(vm(), t));
  eq([...f.querySelectorAll(".tgt-tabs .item")].map(a => a.textContent.trim()), ["General", "Permissions", "GM Screen"]);
  eq(f.querySelectorAll("section.tgt-tab.active").length, 1);
});

test("Permissions grid: a row for the window and each tool, the GM column fixed on", () => {
  const f = form(renderPanel(vm(), t));
  const rows = [...f.querySelectorAll(".tgt-access tbody tr")];
  eq(rows.map(r => r.querySelector("th").textContent), ["This settings window", "GM Screen"]);
  for (const r of rows) {
    const gm = r.querySelector(`input[name$=".${ROLES.GAMEMASTER}"]`);
    assert(gm.checked && gm.disabled);
  }
  eq([...f.querySelectorAll(".tgt-access thead th")].map(th => th.textContent).slice(1), ["Player", "Trusted Player", "Assistant GM", "Game Master"]);
});

test("reading the form back: roles, developer address, the GM Screen's post mode", () => {
  const f = form(renderPanel(vm(defaultConfig(), true, true), t));
  f.querySelector('input[name="access.gm-screen.1"]').checked = true;
  f.querySelector('input[name="access.config.3"]').checked = true;
  f.querySelector('input[name="general.developer"]').checked = true;
  f.querySelector('input[name="general.apiBase"]').value = "http://127.0.0.1:8765/api/v1/";
  f.querySelector('input[name="general.hotbarMacro"]').checked = false;
  f.querySelector('select[name="gm-screen.postMode"]').value = "public";
  const values = readForm(f);
  const next = applyCoreForm(defaultConfig(), values, [GM_SCREEN_TOOL]);
  GM_SCREEN_TOOL.readTab(values, next);
  const saved = migrateConfig(next);
  eq(saved.access["gm-screen"], [1, 4]);
  eq(saved.access.config, [3, 4]);
  eq(saved.general, {developer: true, apiBase: "http://127.0.0.1:8765/api/v1/", hotbarMacro: false}, "the hotbar macro can be turned off");
  eq(saved["gm-screen"].postMode, "public");
});

test("the Developer section is hidden unless the showDeveloper setting is on or developer mode already is", () => {
  const hidden = form(renderPanel(vm(), t));
  assert(!hidden.querySelector('input[name="general.developer"]') && !hidden.querySelector('input[name="general.apiBase"]'), "hidden by default");
  assert(!hidden.querySelector(".tgt-developer") && ![...hidden.querySelectorAll("legend")].some(l => l.textContent === t("Settings.Developer.Legend")));
  const shown = form(renderPanel(vm(defaultConfig(), true, true), t));
  assert(shown.querySelector(".tgt-developer") && shown.querySelector('input[name="general.developer"]'), "shown with the setting on");
  eq(showDeveloperSection(defaultConfig(), false), false);
  eq(showDeveloperSection(defaultConfig(), true), true);
  const on = migrateConfig({general: {developer: true, apiBase: "http://127.0.0.1:8765/api/v1/"}});
  eq(showDeveloperSection(on, false), true, "developer mode already on: still shown, so it can be turned off");
  eq(showDeveloperSection(null, undefined), false);
});

test("saving with the Developer section hidden keeps developer mode and the address as they were", () => {
  const before = migrateConfig({general: {developer: false, apiBase: "http://127.0.0.1:8765/api/v1/", hotbarMacro: true}});
  const f = form(renderPanel(vm(before), t));
  f.querySelector('input[name="general.hotbarMacro"]').checked = false;
  const saved = migrateConfig(applyCoreForm(before, readForm(f), [GM_SCREEN_TOOL]));
  eq(saved.general, {developer: false, apiBase: "http://127.0.0.1:8765/api/v1/", hotbarMacro: false});
});

test("read-only for a user who can't save: no Save button, inputs disabled", () => {
  const f = form(renderPanel(vm(defaultConfig(), false), t));
  assert(!f.querySelector("button[type=submit]"));
  assert(f.querySelector('input[name="access.gm-screen.1"]').disabled);
  assert(f.querySelector(".tgt-readonly"));
});

test("the window through the stub: opens for allowed roles only, tabs switch, Save writes the config", async () => {
  const {TGSettingsPanel} = await import("../scripts/settings/panel.mjs");
  const kept = orderedTools();                                   // other files' registrations (main.mjs) come back after
  _resetRegistry();
  registerTool({...GM_SCREEN_TOOL, open: () => {}});
  const savedServices = {...services};
  let config = defaultConfig();
  let role = ROLES.PLAYER;
  const notes = [];
  setServices({system: "pf2e", systemTitle: "Pathfinder Second Edition", data: null, getConfig: () => migrateConfig(config),
    saveConfig: async c => { config = c; }, canSaveConfig: () => role >= ROLES.ASSISTANT, userRole: () => role,
    notify: (lvl, key) => notes.push(key)});
  const refused = await new TGSettingsPanel().render({force: true});
  assert(!refused.element, "a Player is refused by default");
  eq(notes, ["Settings.NoAccess"]);
  role = ROLES.GAMEMASTER;
  const app = await new TGSettingsPanel().render({force: true});
  assert(app.element, "the GM opens it");
  app.element.querySelector('[data-action="tgTab"][data-tab="access"]').click();
  assert(app.element.querySelector('section[data-tab="access"]').classList.contains("active"));
  app.element.querySelector('input[name="access.gm-screen.3"]').checked = true;
  app.element.requestSubmit();
  await new Promise(r => setTimeout(r, 30));
  eq(config.access["gm-screen"], [3, 4]);
  eq(app.activeTab, "access", "the tab stays after the save's re-render");
  assert(app.element.querySelector('section[data-tab="access"]').classList.contains("active"));
  await app.close();
  role = ROLES.ASSISTANT;
  const refused2 = await new TGSettingsPanel().render({force: true});
  assert(!refused2.element, "Assistant GMs need the GM to allow them");
  config.access.config = [3, 4];
  const ok = await new TGSettingsPanel().render({force: true});
  assert(ok.element, "allowed now");
  assert(!ok.element.querySelector('input[name="general.developer"]'), "no Developer section without the setting");
  await ok.close();
  setServices({showDeveloper: () => true});
  const dev = await new TGSettingsPanel().render({force: true});
  assert(dev.element.querySelector('input[name="general.developer"]'), "the hidden setting shows it");
  await dev.close();
  _resetRegistry();
  for (const tool of kept) registerTool(tool);
  setServices(savedServices);
});
