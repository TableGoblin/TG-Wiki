// Table Goblin Creature Tokens -- entry point. A standalone module (no other module needed): registers its settings, the Creature
// tokens window (a button in the Token controls and a settings-menu entry), the path-fix window, the automatic-art hook, and
// exposes game.modules.get("table-goblin-creature-tokens").api. Foundry v13+ (v14 verified).

import {TGCTokenWindowMenu, openTokenWindow} from "./apps/gallery.mjs";
import {TGCPathFix} from "./apps/path-fix.mjs";
import {DEFAULT_API_BASE, MODULE_ID, detectSystem} from "./constants.mjs";
import {createDataClient} from "./data/client.mjs";
import {createIdService} from "./data/tg-ids.mjs";
import {indexedDbStorage} from "./data/idb.mjs";
import {services, setServices} from "./services.mjs";
import {applyToActor, applyToToken, applyWorld, installTokenHooks, resolveActors, tokenData, tokenFor} from "./tokens/token-art.mjs";
import {IMPORT_FLAG, fixOldSiteLinks, fixPaths, importOldSettings, scanPaths} from "./tokens/migrate.mjs";
import {DEFAULT_FOLDER, TOKENS_DEFAULTS, mayOpen, normalizeTokensConfig} from "./tokens/token-rules.mjs";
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
  notify("info", kind === "offline" ? "Data.Offline" : "Data.Bundled", {date: info?.date ?? "?"});
}

const OPTION_KEYS = ["auto", "actor", "folder", "role"];
const RESOLVED_SETTING = "resolved";

function getConfig() {
  const raw = {};
  for (const k of OPTION_KEYS) {
    try { raw[k] = game.settings.get(MODULE_ID, k); } catch { /* not registered yet */ }
  }
  return normalizeTokensConfig(raw);
}

function gmOnly(fn) {
  return (...args) => {
    if (!game.user?.isGM) return notify("warn", "Tokens.GmOnly");
    return fn(...args);
  };
}

Hooks.once("init", () => {
  const world = CONST.SETTING_SCOPES?.WORLD ?? "world";
  const rerender = () => foundry.applications?.instances?.get?.("tgct-tokens")?.render?.();
  game.settings.register(MODULE_ID, "auto", {
    name: "TGCT.Tokens.Auto", hint: "TGCT.Tokens.AutoHint", scope: world, config: true, type: Boolean, default: TOKENS_DEFAULTS.auto,
    onChange: rerender,
  });
  game.settings.register(MODULE_ID, "actor", {
    name: "TGCT.Tokens.Actor", hint: "TGCT.Tokens.ActorHint", scope: world, config: true, type: Boolean, default: TOKENS_DEFAULTS.actor,
    onChange: rerender,
  });
  game.settings.register(MODULE_ID, "folder", {
    name: "TGCT.Tokens.Folder", hint: "TGCT.Tokens.FolderHint", scope: world, config: true, type: String, default: DEFAULT_FOLDER,
    filePicker: "folder", onChange: rerender,
  });
  game.settings.register(MODULE_ID, "role", {
    name: "TGCT.Settings.Role", hint: "TGCT.Settings.RoleHint", scope: world, config: true, type: Number, default: TOKENS_DEFAULTS.role,
    choices: {1: "TGCT.Settings.Roles.PLAYER", 2: "TGCT.Settings.Roles.TRUSTED", 3: "TGCT.Settings.Roles.ASSISTANT", 4: "TGCT.Settings.Roles.GAMEMASTER"},
    onChange: () => ui.controls?.render(),
  });
  game.settings.register(MODULE_ID, IMPORT_FLAG, {scope: world, config: false, type: Boolean, default: false});
  // Lookups already answered for this world's creatures (compendium record -> Table Goblin id), so they are asked once per world.
  game.settings.register(MODULE_ID, RESOLVED_SETTING, {scope: world, config: false, type: Object, default: {}});
  game.settings.registerMenu(MODULE_ID, "window", {
    name: "TGCT.Settings.WindowName", label: "TGCT.Settings.WindowLabel", hint: "TGCT.Settings.WindowHint",
    icon: "fa-solid fa-chess-pawn", type: TGCTokenWindowMenu, restricted: false,
  });
  game.settings.registerMenu(MODULE_ID, "pathFix", {
    name: "TGCT.Fix.MenuName", label: "TGCT.Fix.MenuLabel", hint: "TGCT.Fix.MenuHint",
    icon: "fa-solid fa-wrench", type: TGCPathFix, restricted: true,
  });

  setServices({
    system: detectSystem(game.system?.id),
    moduleVersion: game.modules.get(MODULE_ID)?.version ?? "0.0.0",
    getConfig,
    setConfig: (key, value) => game.settings.set(MODULE_ID, key, value),
    userRole: () => game.user?.role ?? 0,
    isGM: () => !!game.user?.isGM,
    notify,
    ids: createIdService({
      open: true,                                 // free and not linked to a campaign: the service answers creatures with art only
      store: {
        get: () => game.settings.get(MODULE_ID, RESOLVED_SETTING) ?? {},
        set: v => (game.user?.isGM ? game.settings.set(MODULE_ID, RESOLVED_SETTING, v) : null),
      },
    }),
  });
  if (services.system) installTokenHooks();       // creature art on placed tokens (the "auto" setting, off by default)
});

Hooks.once("setup", () => {
  services.data = createDataClient({
    apiBase: DEFAULT_API_BASE,
    snapshotBase: `modules/${MODULE_ID}/data/snapshot/`,
    storage: lazyStorage(),
    notify: dataNotice,
    moduleVersion: services.moduleVersion,
  });
  game.modules.get(MODULE_ID).api = {
    /** Open the Creature tokens window. */
    open: () => openTokenWindow(),
    /** find(actor): the matching token {stem, label, creatures} or null. GM client for anything that writes; only DEFAULT icons are
     *  ever replaced: applyToken(tokenDocument, {actor}) / applyActor(actor) / applyWorld({ask}) -> {actors, tokens, downloaded}. */
    find: async actor => {
      const index = await tokenData();
      await resolveActors([actor]);
      return tokenFor(index, actor);
    },
    applyToken: gmOnly((token, opts) => applyToToken(token, opts ?? {})),
    applyActor: gmOnly(actor => applyToActor(actor)),
    applyWorld: gmOnly(opts => applyWorld(opts ?? {})),
    /** The path fix: scanPaths() lists what would change (dry run); fixPaths() changes it. */
    scanPaths: gmOnly(() => scanPaths()),
    fixPaths: gmOnly(() => fixPaths()),
    get data() { return services.data; },
    get system() { return services.system; },
    version: services.moduleVersion,
  };
});

Hooks.once("ready", async () => {
  if (!services.system || !game.user.isGM) return;
  if (game.users?.activeGM && game.users.activeGM.id !== game.user.id) return;     // one GM imports, once
  try {
    await importOldSettings();
  } catch (err) {
    console.warn(`${MODULE_ID} | settings import`, err);
  }
  try {
    await fixOldSiteLinks();                // images linked to the site under a file name from before the files were named by id
  } catch (err) {
    console.warn(`${MODULE_ID} | old token links`, err);
  }
});

// The Creature tokens button, at the bottom of the Token controls (v13+/v14 record shape), for the roles the setting allows.
Hooks.on("getSceneControlButtons", controls => {
  if (!services.system || !controls?.tokens?.tools || Array.isArray(controls)) return;
  controls.tokens.tools["tgct-tokens"] = {
    name: "tgct-tokens",
    title: "TGCT.Tokens.Title",
    icon: "fa-solid fa-chess-pawn",
    order: Object.keys(controls.tokens.tools).length,
    button: true,
    visible: mayOpen(getConfig(), services.userRole()),
    onChange: () => openTokenWindow(),
  };
});
