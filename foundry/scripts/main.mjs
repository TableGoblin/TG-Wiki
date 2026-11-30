// PF2e Table Goblin Tools -- entry point. Registers the settings (one world `config`, one per-user `viewState`), the single settings
// window, the tools, a keybinding and the scene-control buttons, and exposes game.modules.get("pf2e-table-goblin-tools").api.
// Targets Foundry v14 (works on v13: only APIs common to both are used -- ApplicationV2, the record-shaped scene controls, "user"
// scoped settings).

import {CRIT_CARDS_TOOL} from "./apps/crit-cards-tab.mjs";
import {GM_SCREEN_TOOL} from "./apps/gm-screen-tab.mjs";
import {openGmScreen} from "./apps/gm-screen.mjs";
import {openTowns, rollAndWriteTown} from "./apps/towns.mjs";
import {TOWNS_TOOL} from "./apps/towns-tab.mjs";
import {DEFAULT_API_BASE, MODULE_ID, detectSystem} from "./constants.mjs";
import {drawForMessage, installCritCards} from "./crit/crit-cards.mjs";
import {createDataClient} from "./data/client.mjs";
import {indexedDbStorage} from "./data/idb.mjs";
import {canAccess, effectiveApiBase, migrateConfig} from "./settings/config.mjs";
import {PANEL_MENU_ID, PANEL_MENU_KEY, TGSettingsPanel} from "./settings/panel.mjs";
import {getTool, orderedTools, registerTool} from "./settings/registry.mjs";
import {services, setServices} from "./services.mjs";
import {t} from "./util/i18n.mjs";

/** IndexedDB opens lazily, the first time data is asked for. */
function lazyStorage() {
  let p = null;
  const s = () => (p ??= indexedDbStorage());
  return {
    get kind() { return "indexeddb"; },
    async get(name) { return (await s()).get(name); },
    async put(row) { return (await s()).put(row); },
    async all() { return (await s()).all(); },
    async clear() { return (await s()).clear(); },
  };
}

function notify(level, key, data) {
  const fn = ui.notifications?.[level] ?? ui.notifications?.info;
  fn?.call(ui.notifications, t(key, data));
}

function dataNotice(kind, info) {
  if (kind === "update-module") {
    if (game.user?.isGM) notify("warn", "Data.UpdateModule");
    return;
  }
  const date = info?.date ?? "?";
  notify("info", kind === "offline" ? "Data.Offline" : "Data.Bundled", {date});
}

function getConfig() {
  return migrateConfig(game.settings.get(MODULE_ID, "config"));
}

function openTool(id) {
  const tool = getTool(id);
  if (!services.system) return notify("warn", "Errors.UnsupportedSystem");
  if (!tool?.open) return notify("warn", "Errors.UnknownTool", {tool: id});
  return tool.open();
}

Hooks.once("init", () => {
  const scopes = CONST.SETTING_SCOPES ?? {};
  game.settings.register(MODULE_ID, "config", {
    scope: scopes.WORLD ?? "world",
    config: false,
    type: Object,
    default: {},
    onChange: () => {
      services.data?.setApiBase(effectiveApiBase(getConfig()));
      ui.controls?.render();
    },
  });
  game.settings.register(MODULE_ID, "viewState", {
    scope: scopes.USER ?? "client",          // per user (v13+): ticks follow the user to any device
    config: false,
    type: Object,
    default: {},
  });
  game.settings.registerMenu(MODULE_ID, PANEL_MENU_KEY, {
    name: "TGT.Settings.MenuName",
    label: "TGT.Settings.MenuLabel",
    hint: "TGT.Settings.MenuHint",
    icon: "fa-solid fa-dice-d20",
    type: TGSettingsPanel,
    restricted: false,                       // who may open it is our own Permissions tab (the window refuses others)
  });
  game.keybindings.register(MODULE_ID, "openGmScreen", {
    name: "TGT.Keys.OpenGmScreen",
    hint: "TGT.Keys.OpenGmScreenHint",
    editable: [],
    onDown: () => {
      openTool("gm-screen");
      return true;
    },
  });

  const system = detectSystem(game.system?.id);
  const moduleVersion = game.modules.get(MODULE_ID)?.version ?? "0.0.0";
  setServices({
    system,
    systemTitle: game.system?.title ?? game.system?.id,
    moduleVersion,
    getConfig,
    saveConfig: config => game.settings.set(MODULE_ID, "config", config),
    canSaveConfig: () => !!game.user?.can("SETTINGS_MODIFY"),
    userRole: () => game.user?.role ?? 0,
    isGM: () => !!game.user?.isGM,
    getViewState: kind => foundry.utils.deepClone(game.settings.get(MODULE_ID, "viewState")?.[kind] ?? {}),
    setViewState: async (kind, state) => {
      const all = foundry.utils.deepClone(game.settings.get(MODULE_ID, "viewState") ?? {});
      all[kind] = state;
      return game.settings.set(MODULE_ID, "viewState", all);
    },
    notify,
  });
  if (system) {
    registerTool({...GM_SCREEN_TOOL, open: openGmScreen});
    registerTool(CRIT_CARDS_TOOL);              // works in chat; no window of its own
    installCritCards();
    registerTool({...TOWNS_TOOL, open: openTowns});
  }
});

Hooks.once("setup", () => {
  services.data = createDataClient({
    apiBase: DEFAULT_API_BASE,
    snapshotBase: `modules/${MODULE_ID}/data/snapshot/`,
    storage: lazyStorage(),
    notify: dataNotice,
    moduleVersion: services.moduleVersion,
  });
  const module = game.modules.get(MODULE_ID);
  module.api = {
    /** Open a tool by id ("gm-screen", "towns"); respects the Permissions tab. For macros. */
    open: openTool,
    /** The data client: api.data.get("gm-screen-pf2e") resolves to the dataset. */
    get data() { return services.data; },
    /** The tools this world offers, in tab order. */
    tools: () => orderedTools(services.system).map(x => x.id),
    /** Crit / fumble cards: draw for an attack-roll chat message by id (as the "Draw a card" button does). For macros. */
    critCards: {draw: messageId => drawForMessage(game.messages?.get(messageId), {manual: true})},
    /** Towns & Shops: roll a town into the world (journal + merchant actors) from a GM client. opts (all optional): {seed, size,
     *  theme, biome, people}. Resolves to {town, journal, actors, skipped, existing}. For macros; api.open("towns") opens the window. */
    towns: {
      roll: opts => {
        if (!canAccess(getConfig(), "towns", services.userRole())) return notify("warn", "Errors.NoToolAccess", {tool: t("Towns.Title")});
        return rollAndWriteTown(opts ?? {});
      },
    },
    /** "pf2e" | "sf2e" | null */
    get system() { return services.system; },
    version: services.moduleVersion,
  };
});

Hooks.once("ready", () => {
  services.data.setApiBase(effectiveApiBase(getConfig()));
  if (!services.system && game.user.isGM) notify("info", "Errors.UnsupportedSystemReady", {system: game.system?.title ?? game.system?.id});
});

// The tool buttons, at the bottom of the Token controls (v13+/v14 record shape). Shown only to roles the Permissions tab allows.
Hooks.on("getSceneControlButtons", controls => {
  if (!services.system || !controls?.tokens?.tools || Array.isArray(controls)) return;
  const config = getConfig();
  const role = services.userRole();
  let order = Object.keys(controls.tokens.tools).length;
  for (const tool of orderedTools(services.system)) {
    if (!tool.open) continue;
    controls.tokens.tools[`tgt-${tool.id}`] = {
      name: `tgt-${tool.id}`,
      title: `TGT.${tool.label}`,
      icon: tool.icon,
      order: order++,
      button: true,
      visible: canAccess(config, tool.id, role),
      onChange: () => openTool(tool.id),
    };
  }
});

// Hide the settings button from users the Permissions tab doesn't allow (the window refuses them anyway).
Hooks.on("renderSettingsConfig", (app, html) => {
  if (canAccess(getConfig(), "config", services.userRole())) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  root?.querySelector(`button[data-key="${PANEL_MENU_ID}"]`)?.closest(".form-group")?.remove();
});
