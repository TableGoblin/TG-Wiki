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
  const chat = [];
  const journals = [];
  const actors = Object.assign([], {get(id) { return this.find(a => a.id === id) ?? null; }});
  const packs = [];
  const folders = [];
  const keybindings = new Map();
  const moduleData = {id: "pf2e-table-goblin-tools", version: "0.1.0", api: null};
  const permissions = {SETTINGS_MODIFY: role >= 3};
  const user = {id: userId, name: role >= 4 ? "Gamemaster" : "Player", role, isGM: role >= 3, active: true, can: p => !!permissions[p]};
  // The world's users (a Collection in Foundry: iterable, get, activeGM). Tests add players and switch game.user.
  const users = Object.assign([user], {get(id) { return this.find(u => u.id === id) ?? null; }});
  Object.defineProperty(users, "activeGM", {
    get() { return this.filter(u => u.isGM && u.active).sort((a, b) => (a.id > b.id ? 1 : -1))[0] ?? null; },
  });
  // Chat messages as documents: id, author, flags, update (dotted keys), stored in game.messages (Collection-like).
  let mid = 0;
  const messages = Object.assign([], {get(id) { return this.find(m => m.id === id) ?? null; }});
  class FakeMessage {
    constructor(data) {
      const {author, actor, ...rest} = data;
      Object.assign(this, {id: `m${++mid}`, flags: {}, rolls: [], ...structuredClone(rest)});
      this.author = globalThis.game.users.get(author ?? globalThis.game.user.id) ?? globalThis.game.user;
      this.actor = actor ?? null;
    }
    getFlag(ns, key) { return this.flags?.[ns]?.[key]; }
    async update(data) {
      if (this.author.id !== globalThis.game.user.id && !globalThis.game.user.isGM) throw new Error("no permission to update the message");
      for (const [k, v] of Object.entries(data)) {
        const path = k.split(".");
        let o = this;
        for (const part of path.slice(0, -1)) o = (o[part] ??= {});
        o[path.at(-1)] = structuredClone(v);
      }
      return this;
    }
  }
  const socketLog = [];
  const socketHandlers = new Map();
  globalThis.game = {
    ...globalThis.game,
    system: {id: system, title: system === "sf2e" ? "Starfinder Second Edition" : system === "pf2e" ? "Pathfinder Second Edition" : system},
    user,
    userId,
    users,
    messages,
    combat: null,
    socket: {
      emit(name, payload, options = {}) { socketLog.push({name, payload, options, from: globalThis.game.user.id}); },
      on(name, fn) { socketHandlers.set(name, fn); },
    },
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
  globalThis.ChatMessage = {
    getSpeaker: ({user: u}) => ({alias: u.name}),
    getWhisperRecipients: name => (name === "GM" ? [{id: "gm1"}] : []),
    getSpeakerActor: () => null,
    async create(data) {
      const m = new FakeMessage(data);
      chat.push(m);
      messages.push(m);
      return m;
    },
  };
  /** A message as another client created it (an attack roll): stored, then createChatMessage fires on this client. */
  const receive = async data => {
    const m = new FakeMessage(data);
    messages.push(m);
    const out = [];
    for (const h of hooksFor("createChatMessage")) out.push(h(m, {}, m.author.id));
    await Promise.all(out);
    return m;
  };
  let n = 0;
  const getFlag = function (ns, key) { return this.flags?.[ns]?.[key]; };
  globalThis.Folder = {async create(data) { const f = {id: `f${++n}`, folder: null, ...data, getFlag}; folders.push(f); return f; }};
  // Actors (Towns & Shops' merchants): plain records with uuid, embedded items as data, a sheet stub.
  const makeActor = data => {
    const id = `a${++n}`;
    const a = {id, uuid: `Actor.${id}`, ...structuredClone(data), getFlag, sheet: {rendered: 0, render() { this.rendered++; }}};
    a.items = (data.items ?? []).map(i => ({...structuredClone(i), id: `i${++n}`}));
    actors.push(a);
    return a;
  };
  globalThis.Actor = {
    async create(data) { return makeActor(data); },
    async createDocuments(list) { return list.map(makeActor); },
  };
  // Compendium packs (tests push fake ones): metadata, documentName, getDocuments({_id__in}), getDocument(id).
  globalThis.fromUuid = async uuid => [...journals, ...actors].find(d => d.uuid === uuid) ?? null;
  class FakeJournal {
    constructor(data) {
      Object.assign(this, {id: `j${++n}`, ...data});
      this.uuid = `JournalEntry.${this.id}`;
      this.pages = (data.pages ?? []).map(p => ({id: `p${++n}`, ...p}));
      this.sheet = {rendered: 0, render() { this.rendered++; }};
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
  return {actors, packs, game: globalThis.game, api: moduleData.api, receive, messages, socketLog, socketHandlers, FakeMessage, hooksFor, settings, values, menus, keybindings, notes, chat, journals, folders, controls, user, permissions};
}
