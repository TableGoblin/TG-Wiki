// A fake Foundry world for the harness: game.settings (with a stored-world-settings stand-in), modules, user, Hooks,
// ui.notifications, actors, scenes, packs -- then main.mjs is imported and its init / setup / ready hooks run, as Foundry would call
// them. Not Foundry: document writes land in plain objects the tests read back.

import {installFoundry, installI18n} from "./foundry-stub.mjs";

export async function createFakeWorld({system = "pf2e", role = 4, stage = document.body, userId = "user1", stored = []} = {}) {
  await installI18n();
  installFoundry({stage});
  const hooks = new Map();
  const on = (name, fn, once = false) => {
    if (!hooks.has(name)) hooks.set(name, []);
    hooks.get(name).push({fn, once});
  };
  const hooksFor = name => (hooks.get(name) ?? []).map(h => h.fn);
  globalThis.Hooks = {
    on: (n, f) => on(n, f),
    once: (n, f) => on(n, f, true),
    callAll(name, ...args) {
      const list = hooks.get(name) ?? [];
      hooks.set(name, list.filter(h => !h.once));
      for (const h of list) h.fn(...args);
      return true;
    },
  };
  const settings = new Map();
  const values = new Map();
  const menus = new Map();
  const notes = [];
  const actors = Object.assign([], {get(id) { return this.find(a => a.id === id) ?? null; }});
  const packs = [];
  const moduleData = {id: "table-goblin-creature-tokens", version: "1.0.0", api: null};
  const permissions = {SETTINGS_MODIFY: role >= 3};
  const user = {id: userId, name: role >= 4 ? "Gamemaster" : "Player", role, isGM: role >= 3, active: true, can: p => !!permissions[p]};
  const users = Object.assign([user], {get(id) { return this.find(u => u.id === id) ?? null; }});
  Object.defineProperty(users, "activeGM", {
    get() { return this.filter(u => u.isGM && u.active).sort((a, b) => (a.id > b.id ? 1 : -1))[0] ?? null; },
  });
  // Foundry's stored world settings: Setting documents with a key and a JSON string value (another module's too).
  const worldStore = Object.assign(stored.map(([key, value]) => ({key, value: JSON.stringify(value)})), {
    getSetting(key) { return this.find(s => s.key === key); },
  });
  globalThis.game = {
    ...globalThis.game,
    system: {id: system, title: system},
    user,
    userId,
    users,
    modules: new Map([[moduleData.id, moduleData]]),
    settings: {
      storage: new Map([["world", worldStore]]),
      register(ns, key, cfg) { settings.set(`${ns}.${key}`, cfg); },
      registerMenu(ns, key, cfg) { menus.set(`${ns}.${key}`, cfg); },
      get(ns, key) {
        const id = `${ns}.${key}`;
        if (!settings.has(id)) throw new Error(`${id} is not a registered game setting`);
        return structuredClone(values.has(id) ? values.get(id) : settings.get(id)?.default);
      },
      async set(ns, key, value) {
        const id = `${ns}.${key}`;
        const cfg = settings.get(id);
        if (!cfg) throw new Error(`${id} is not a registered game setting`);
        if (cfg.scope === "world" && !user.can("SETTINGS_MODIFY")) throw new Error("no permission to modify world settings");
        values.set(id, structuredClone(value));
        cfg.onChange?.(value);
        return value;
      },
    },
    actors,
    packs,
  };
  globalThis.ui = {
    notifications: {
      info: m => notes.push(["info", m]),
      warn: m => notes.push(["warn", m]),
      error: m => notes.push(["error", m]),
    },
    controls: {render: () => {}},
  };

  await import("../scripts/main.mjs");
  Hooks.callAll("init");
  Hooks.callAll("setup");
  Hooks.callAll("ready");
  await new Promise(r => setTimeout(r, 50));
  // The module folder is served at the harness's parent path, not at /modules/<id>/: point the snapshot there (site unreachable).
  const {services} = await import("../scripts/services.mjs");
  const {createDataClient, memoryStorage} = await import("../scripts/data/client.mjs");
  services.data = createDataClient({
    apiBase: "http://127.0.0.1:9/unreachable/",
    snapshotBase: new URL("../data/snapshot/", import.meta.url).href,
    storage: memoryStorage(),
    notify: () => {},
    moduleVersion: "1.0.0",
  });
  const controls = () => {
    const c = {tokens: {tools: {select: {name: "select"}}}};
    Hooks.callAll("getSceneControlButtons", c);
    return c;
  };
  return {game: globalThis.game, api: moduleData.api, hooksFor, settings, values, menus, notes, controls, user, permissions, actors, packs};
}
