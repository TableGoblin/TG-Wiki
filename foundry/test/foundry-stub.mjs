// Just enough of Foundry for the browser harness: game.i18n over lang/en.json, and (for the preview page) a tiny ApplicationV2 with
// the same contract the module uses -- DEFAULT_OPTIONS merged down the class chain, _canRender / _prepareContext / _renderHTML /
// _replaceHTML / _onRender, [data-action] clicks dispatched to options.actions with `this` = the app, a form's submit to
// options.form.handler. It is NOT Foundry: it proves our code's logic and markup, not Foundry's behavior.

function lookup(dict, key) {
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), dict);
}

export async function installI18n(url = new URL("../lang/en.json", import.meta.url)) {
  const dict = await (await fetch(url)).json();
  const localize = key => {
    const v = lookup(dict, key);
    return typeof v === "string" ? v : key;
  };
  globalThis.game = {
    ...(globalThis.game ?? {}),
    i18n: {
      localize,
      format: (key, data = {}) => localize(key).replace(/\{(\w+)\}/g, (m, k) => (data[k] !== undefined ? String(data[k]) : m)),
    },
  };
  return dict;
}

function isPlainObject(v) {
  return v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Function);
}

function merge(a, b) {
  const out = {...a};
  for (const [k, v] of Object.entries(b ?? {})) out[k] = isPlainObject(v) && isPlainObject(a?.[k]) ? merge(a[k], v) : v;
  return out;
}

export function installFoundry({stage = document.body} = {}) {
  if (globalThis.foundry?.applications?.api?.ApplicationV2) {      // once per page: imported apps keep the class they extended
    return {ApplicationV2: globalThis.foundry.applications.api.ApplicationV2, instances: globalThis.foundry.applications.instances};
  }
  const instances = new Map();
  let z = 100;

  class ApplicationV2 {
    static DEFAULT_OPTIONS = {tag: "div", classes: [], window: {title: ""}, actions: {}, form: {}, position: {}};

    constructor(options = {}) {
      const chain = [];
      for (let c = this.constructor; c && c !== Object; c = Object.getPrototypeOf(c)) {
        if (Object.prototype.hasOwnProperty.call(c, "DEFAULT_OPTIONS")) chain.unshift(c.DEFAULT_OPTIONS);
      }
      this.options = [...chain, options].reduce(merge, {});
      this.id = this.options.id ?? `app-${Math.random().toString(36).slice(2, 8)}`;
      this.element = null;
    }

    get title() {
      return game.i18n.localize(this.options.window?.title ?? "");
    }

    async render() {
      if (this._canRender?.({}) === false) return this;
      const ctx = await this._prepareContext({});
      const html = await this._renderHTML(ctx, {});
      if (!this.element) this.#frame();
      this._replaceHTML(html, this.element.querySelector(".window-content"), {});
      this._onRender?.(ctx, {});
      instances.set(this.id, this);
      return this;
    }

    bringToFront() {
      if (this.element) this.element.style.zIndex = String(++z);
    }

    async close() {
      this.element?.remove();
      this.element = null;
      instances.delete(this.id);
    }

    #frame() {
      const el = document.createElement(this.options.tag ?? "div");
      el.id = this.id;
      el.className = ["application", ...(this.options.classes ?? [])].join(" ");
      const {width, height} = this.options.position ?? {};
      if (typeof width === "number") el.style.width = `${width}px`;
      if (typeof height === "number") el.style.height = `${height}px`;
      el.innerHTML = `<header class="window-header"><i class="${this.options.window?.icon ?? ""}"></i><h1 class="window-title"></h1>`
        + `<button type="button" class="header-control" data-action="close">x</button></header><section class="window-content"></section>`;
      el.querySelector(".window-title").textContent = this.title;
      el.addEventListener("click", ev => {
        const target = ev.target.closest("[data-action]");
        if (!target || !el.contains(target)) return;
        const action = target.dataset.action;
        if (action === "close") return this.close();
        const fn = this.options.actions?.[action];
        if (fn) fn.call(this, ev, target);
      });
      if (el.tagName === "FORM") {
        el.addEventListener("submit", ev => {
          ev.preventDefault();
          this.options.form?.handler?.call(this, ev, el, null);
        });
      }
      stage.append(el);
      this.element = el;
    }

    _canRender() {}
    async _prepareContext() { return {}; }
    _onRender() {}
  }

  globalThis.foundry = {
    applications: {api: {ApplicationV2}, instances},
    utils: {deepClone: v => structuredClone(v)},
  };
  globalThis.CONST = {
    USER_ROLES: {NONE: 0, PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4},
    SETTING_SCOPES: {CLIENT: "client", WORLD: "world", USER: "user"},
    JOURNAL_ENTRY_PAGE_FORMATS: {HTML: 1, MARKDOWN: 2},
  };
  return {ApplicationV2, instances};
}
