// A fake Foundry world for the harness: game.settings / keybindings / modules / user, Hooks, ui.notifications, ChatMessage, Folder,
// JournalEntry -- then main.mjs is imported and its init / setup / ready hooks run, exactly as Foundry would call them. Lets the
// tests and the preview page drive the real entry point (settings registration, the api, the scene-control buttons).
// Not Foundry: document writes land in plain arrays the page can show.

import {installFoundry, installI18n} from "./foundry-stub.mjs";

export async function createFakeWorld({system = "pf2e", role = 4, stage = document.body, apiBase = null, userId = "user1"} = {}) {
  await installI18n();
  installFoundry({stage});
  const hooks = new Map();
  const on = (name, fn, once = false) => {
    if (!hooks.has(name)) hooks.set(name, []);
    hooks.get(name).push({fn, once});
  };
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
  const chat = [];
  const journals = [];
  const folders = [];
  const keybindings = new Map();
  const moduleData = {id: "pf2e-table-goblin-tools", version: "0.1.0", api: null};
  const permissions = {SETTINGS_MODIFY: role >= 3};
  const user = {id: userId, name: role >= 4 ? "Gamemaster" : "Player", role, isGM: role >= 3, can: p => !!permissions[p]};
  globalThis.game = {
    ...globalThis.game,
    system: {id: system, title: system === "sf2e" ? "Starfinder Second Edition" : system === "pf2e" ? "Pathfinder Second Edition" : system},
    user,
    userId,
    users: [user],
    modules: new Map([[moduleData.id, moduleData]]),
    settings: {
      register(ns, key, cfg) { settings.set(`${ns}.${key}`, cfg); },
      registerMenu(ns, key, cfg) { menus.set(`${ns}.${key}`, cfg); },
      get(ns, key) {
        const id = `${ns}.${key}`;
        return structuredClone(values.has(id) ? values.get(id) : settings.get(id)?.default);
      },
      async set(ns, key, value) {
        const id = `${ns}.${key}`;
        const cfg = settings.get(id);
        if (cfg?.scope === "world" && !user.can("SETTINGS_MODIFY")) throw new Error("no permission to modify world settings");
        values.set(id, structuredClone(value));
        cfg?.onChange?.(value);
        return value;
      },
    },
    keybindings: {register(ns, key, cfg) { keybindings.set(`${ns}.${key}`, cfg); }},
    folders: Object.assign(folders, {}),
    journal: journals,
  };
  globalThis.ui = {
    notifications: {
      info: m => notes.push(["info", m]),
      warn: m => notes.push(["warn", m]),
      error: m => notes.push(["error", m]),
    },
    controls: {render: () => {}},
  };
  globalThis.ChatMessage = {
    getSpeaker: ({user: u}) => ({alias: u.name}),
    getWhisperRecipients: name => (name === "GM" ? [{id: "gm1"}] : []),
    async create(data) { chat.push(data); return data; },
  };
  let n = 0;
  globalThis.Folder = {async create(data) { const f = {id: `f${++n}`, folder: null, ...data}; folders.push(f); return f; }};
  class FakeJournal {
    constructor(data) {
      Object.assign(this, {id: `j${++n}`, ...data});
      this.pages = (data.pages ?? []).map(p => ({id: `p${++n}`, ...p}));
      this.sheet = {render: () => {}};
    }
    getFlag(ns, key) { return this.flags?.[ns]?.[key]; }
    async deleteEmbeddedDocuments(type, ids) { this.pages = this.pages.filter(p => !ids.includes(p.id)); }
    async createEmbeddedDocuments(type, data) { this.pages.push(...data.map(p => ({id: `p${++n}`, ...p}))); }
    async update(data) {
      for (const [k, v] of Object.entries(data)) {
        if (k.startsWith("flags.")) {
          const ns = k.slice(6);
          this.flags = {...this.flags, [ns]: v};
        } else this[k] = v;
      }
    }
  }
  globalThis.JournalEntry = {async create(data) { const j = new FakeJournal(data); journals.push(j); return j; }};
  globalThis.foundry.utils.deepClone = v => structuredClone(v);

  await import("../scripts/main.mjs");
  Hooks.callAll("init");
  Hooks.callAll("setup");
  Hooks.callAll("ready");
  // The module folder is served at the harness's parent path, not at /modules/<id>/: point the snapshot there.
  const {services} = await import("../scripts/services.mjs");
  const {createDataClient} = await import("../scripts/data/client.mjs");
  const {indexedDbStorage} = await import("../scripts/data/idb.mjs");
  const notify = services.data && ((kind, info) => notes.push(["data", kind, info?.date ?? null]));
  services.data = createDataClient({
    apiBase: apiBase ?? "http://127.0.0.1:9/unreachable/",
    snapshotBase: new URL("../data/snapshot/", import.meta.url).href,
    storage: await indexedDbStorage({dbName: `tablegoblin-harness-${system}`}),
    notify,
    moduleVersion: "0.1.0",
  });
  const controls = () => {
    const c = {tokens: {tools: {select: {name: "select"}}}};
    Hooks.callAll("getSceneControlButtons", c);
    return c;
  };
  return {game: globalThis.game, api: moduleData.api, settings, values, menus, keybindings, notes, chat, journals, folders, controls, user, permissions};
}
