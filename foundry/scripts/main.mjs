// PF2e Table Goblin Tools -- entry point. Registers the settings (one world `config`, one per-user `viewState`, the world's active
// town and the one-time migrations, the campaign link's client key / status and world table key), the single settings window, the tools, a keybinding, the scene-control buttons (the "Table
// Goblin" group for GMs) and the hotbar macro, and exposes game.modules.get("pf2e-table-goblin-tools").api. Targets Foundry v14
// (works on v13: only APIs common to both are used -- ApplicationV2, the record-shaped scene controls, "user" scoped settings).

import {CRIT_CARDS_TOOL} from "./apps/crit-cards-tab.mjs";
import {GM_SCREEN_TOOL} from "./apps/gm-screen-tab.mjs";
import {MONSTER_PARTS_TOOL, TRINKETS_TOOL} from "./apps/loot-tabs.mjs";
import {openGmScreen} from "./apps/gm-screen.mjs";
import {addControlGroup, ensureHotbarMacro, openLauncher, openSettings} from "./apps/quick-access.mjs";
import {openTowns, rollAndWriteTown, worldTowns} from "./apps/towns.mjs";
import {TOWNS_TOOL} from "./apps/towns-tab.mjs";
import {openTreasure, rollAndSavePlan} from "./apps/treasure.mjs";
import {TREASURE_TOOL} from "./apps/treasure-tab.mjs";
import {TOKENS_TOOL} from "./apps/tokens-tab.mjs";
import {LANGUAGES_TOOL} from "./lang/lang-tab.mjs";
import {DEFAULT_API_BASE, MODULE_ID, SHOW_DEVELOPER_SETTING, detectSystem} from "./constants.mjs";
import {drawForMessage, installCritCards} from "./crit/crit-cards.mjs";
import {createDataClient} from "./data/client.mjs";
import {createIdService} from "./data/tg-ids.mjs";
import {indexedDbStorage} from "./data/idb.mjs";
import {installLanguageTag, loadLanguages} from "./lang/lang-chat.mjs";
import {currentLink, idCredentials, linkDeps, linkOnReady, registerLinkSettings} from "./link/link-state.mjs";
import {encounterOn, forActor, installLootHooks, toggleEncounter} from "./loot/loot-drops.mjs";
import {PARTS_ID, TRINKETS_ID} from "./loot/loot-rules.mjs";
import {canAccess, effectiveApiBase, migrateConfig} from "./settings/config.mjs";
import {PANEL_MENU_ID, PANEL_MENU_KEY, TGSettingsPanel} from "./settings/panel.mjs";
import {getTool, orderedTools, registerTool, toolGate} from "./settings/registry.mjs";
import {services, setServices} from "./services.mjs";
import {ACTIVE_SETTING, MIGRATION_SETTING, activateTown, activeTown, deactivateTown, installTownHooks, migrateWorld, restockMerchant,
  restockTown} from "./towns/town-state.mjs";
import {budget} from "./treasure/treasure-model.mjs";
import {PLANS_SETTING, allPlans, getPlan, giveList, loadTreasureData, markList, partyDefaults, removePlan} from "./treasure/treasure-state.mjs";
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
  if (!services.system) return notify("warn", "Errors.UnsupportedSystem");
  if (!id) return openLauncher();                       // api.open(): the launcher (the hotbar macro calls this)
  if (id === "settings") return openSettings();
  const tool = getTool(id);
  if (!tool) return notify("warn", "Errors.UnknownTool", {tool: id});
  const gate = toolGate(tool, services.link());
  if (gate) return notify("warn", gate.reason);         // a tool that needs the campaign link (or a premium flag) says why
  if (!tool.open) {                                     // a tool with no window (crit cards): its settings tab
    if (!canAccess(getConfig(), id, services.userRole())) return notify("warn", "Errors.NoToolAccess", {tool: t(tool.label)});
    return openSettings(id);
  }
  return tool.open();
}

function townsApi(fn) {
  return (...args) => {
    if (!canAccess(getConfig(), "towns", services.userRole())) return notify("warn", "Errors.NoToolAccess", {tool: t("Towns.Title")});
    return fn(...args);
  };
}

function treasureApi(fn) {
  return (...args) => {
    if (!canAccess(getConfig(), "treasure", services.userRole())) return notify("warn", "Errors.NoToolAccess", {tool: t("Treasure.Title")});
    return fn(...args);
  };
}

function lootApi(tool) {
  return {
    forActor: (actor, opts) => forActor(tool, actor, opts ?? {}),
    setEncounter: (combat, on = true) => toggleEncounter(combat ?? game.combat, tool, !!on),
    encounter: combat => encounterOn(combat ?? game.combat, tool),
  };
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
  game.settings.register(MODULE_ID, ACTIVE_SETTING, {
    scope: scopes.WORLD ?? "world",          // Towns & Shops: the key of the world's ONE active town ("" = none)
    config: false,
    type: String,
    default: "",
    onChange: () => foundry.applications?.instances?.get?.("tgt-towns")?.render?.(),
  });
  game.settings.register(MODULE_ID, PLANS_SETTING, {
    scope: scopes.WORLD ?? "world",          // Treasure Planner: the world's plans, one per party level ({plans: {"3": plan}})
    config: false,
    type: Object,
    default: {plans: {}},
    onChange: () => foundry.applications?.instances?.get?.("tgt-treasure")?.render?.(),
  });
  game.settings.register(MODULE_ID, MIGRATION_SETTING, {
    scope: scopes.WORLD ?? "world",          // which one-time world migrations have run ({layout031: timestamp})
    config: false,
    type: Object,
    default: {},
  });
  game.settings.register(MODULE_ID, SHOW_DEVELOPER_SETTING, {
    scope: scopes.CLIENT ?? "client",        // this browser only: shows the General tab's Developer section (README, Development)
    config: false,
    type: Boolean,
    default: false,
    onChange: () => foundry.applications?.instances?.get?.("tgt-settings")?.render?.(),
  });
  registerLinkSettings({onWorldChange: () => ui.controls?.render(), onClientChange: () => ui.controls?.render()});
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
    link: () => currentLink(),
    ids: createIdService({credentials: idCredentials, baseUrl: () => linkDeps.baseUrl, fetchFn: (...a) => linkDeps.fetchFn(...a)}),
    showDeveloper: () => !!game.settings.get(MODULE_ID, SHOW_DEVELOPER_SETTING),
  });
  if (system) {
    registerTool({...GM_SCREEN_TOOL, open: openGmScreen});
    registerTool(CRIT_CARDS_TOOL);              // works in chat; no window of its own
    installCritCards();
    registerTool(MONSTER_PARTS_TOOL);           // per-encounter toggles in the Combat Tracker; no window of its own
    registerTool(TRINKETS_TOOL);
    installLootHooks();
    registerTool({...TOWNS_TOOL, open: openTowns});
    installTownHooks();                         // Restock / Activate buttons on merchant and town journal sheets (GMs)
    registerTool({...TREASURE_TOOL, open: openTreasure});
    registerTool(TOKENS_TOOL);                  // a notice-only tab (0.7.0)
    installLanguageTag();                       // `| dwarven` chat tags (0.9.0): free, needs the campaign link
    registerTool(LANGUAGES_TOOL);               // the Languages tab: map the game's languages to ours (a settings tab only)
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
    /** Open a tool by id ("gm-screen", "towns", "crit-cards" = its settings tab, "settings"); with no id, the Table Goblin launcher.
     *  Respects the Permissions tab. For macros. */
    open: openTool,
    /** The data client: api.data.get("gm-screen-pf2e") resolves to the dataset. */
    get data() { return services.data; },
    /** The tools this world offers, in tab order. */
    tools: () => orderedTools(services.system).filter(x => !x.notice).map(x => x.id),
    /** Crit / fumble cards: draw for an attack-roll chat message by id (as the "Draw a card" button does). For macros. */
    critCards: {draw: messageId => drawForMessage(game.messages?.get(messageId), {manual: true})},
    /** Towns & Shops (GM client for anything that writes). roll(opts): opts all optional {seed, size, theme, biome, people, region};
     *  resolves to {town, journal, actors, skipped, existing}. activate(journalOrKey) / deactivate(): the world's one active town
     *  (players can open and buy from its merchants). restock(actor) / restockTown(journalOrKey): fresh shelves. active(): the
     *  active town's journal or null. list(): the world's towns. */
    towns: {
      roll: townsApi(opts => rollAndWriteTown(opts ?? {})),
      activate: townsApi(ref => activateTown(ref)),
      deactivate: townsApi(() => deactivateTown()),
      restock: townsApi((actor, opts) => restockMerchant(actor, opts ?? {})),
      restockTown: townsApi((ref, opts) => restockTown(ref, opts ?? {})),
      active: () => activeTown(),
      list: () => worldTowns(),
    },
    /** Treasure Planner (GM client for anything that writes). roll(opts): opts all optional {level, players, encounters, uncommon,
     *  rare} (level and players default to the world's party) -- rolls and stores that level's plan (replacing it); plan(level) /
     *  plans(): the stored plans; give(level, listId, actorOrUuid) hands a list out (no actor: a new loot actor); mark(level, listId,
     *  given); remove(level); party(): {level, players} from the world; budget(level, players): GM Core's numbers for the level. */
    treasure: {
      roll: treasureApi(opts => rollAndSavePlan(opts ?? {})),
      give: treasureApi((level, listId, actor) => giveList(level, listId, actor)),
      mark: treasureApi((level, listId, given = true) => markList(level, listId, given)),
      remove: treasureApi(level => removePlan(level)),
      plan: level => getPlan(level),
      plans: () => allPlans(),
      party: () => partyDefaults(),
      budget: async (level, players = 4) => budget((await loadTreasureData()).data, level, players),
    },
    /** Monster parts (GM client): forActor(actorOrToken, {mode: "all"|"one"}) adds the creature's parts now (no price; flavor);
     *  setEncounter(combat, on) / encounter(combat) switch or read the per-encounter toggle. Starfinder: once the site publishes them. */
    parts: lootApi(PARTS_ID),
    /** Pocket trinkets (GM client): forActor(actorOrToken, {useChance: false}) draws one trinket now (a humanoid or ancestry creature;
     *  useChance: true rolls the tab's percent first); setEncounter(combat, on) / encounter(combat). */
    trinkets: lootApi(TRINKETS_ID),
    /** "pf2e" | "sf2e" | null */
    get system() { return services.system; },
    version: services.moduleVersion,
  };
});

Hooks.once("ready", async () => {
  services.data.setApiBase(effectiveApiBase(getConfig()));
  // Language tags: the translator's language list, read once per session, and only while the world is linked.
  if (services.system && currentLink().linked) loadLanguages().catch(() => null);
  if (!services.system && game.user.isGM) notify("info", "Errors.UnsupportedSystemReady", {system: game.system?.title ?? game.system?.id});
  if (!services.system || !game.user.isGM) return;
  try {
    if (!game.users?.activeGM || game.users.activeGM.id === game.user.id) await migrateWorld();   // one GM migrates the world, once
  } catch (err) {
    console.error(`${MODULE_ID} | migration`, err);
  }
  try {
    await ensureHotbarMacro();
  } catch (err) {
    console.error(`${MODULE_ID} | hotbar macro`, err);
  }
  // The campaign link: a GM's browser with a key asks the translator service (nothing is sent without a key).
  linkOnReady(notify).then(() => ui.controls?.render()).catch(err => console.error(`${MODULE_ID} | link check`, err));
});

// The "Table Goblin" control group (GMs): a button per tool and the settings window.
Hooks.on("getSceneControlButtons", controls => addControlGroup(controls));

// The tool buttons, at the bottom of the Token controls (v13+/v14 record shape). Shown only to roles the Permissions tab allows.
Hooks.on("getSceneControlButtons", controls => {
  if (!services.system || !controls?.tokens?.tools || Array.isArray(controls)) return;
  const config = getConfig();
  const role = services.userRole();
  const link = services.link();
  let order = Object.keys(controls.tokens.tools).length;
  for (const tool of orderedTools(services.system)) {
    if (!tool.open) continue;
    const locked = !!toolGate(tool, link);                // shown with a lock; a click says why (openTool)
    controls.tokens.tools[`tgt-${tool.id}`] = {
      name: `tgt-${tool.id}`,
      title: `TGT.${tool.label}`,
      icon: locked ? "fa-solid fa-lock" : tool.icon,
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
