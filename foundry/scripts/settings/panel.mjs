// SYS-tg-settings-panel: the ONE "Table Goblin" settings window (Game Settings -> PF2e Table Goblin Tools -> Open). ApplicationV2 with
// our own string views (no Handlebars), so the same markup is rendered by the browser test harness.

import {MODULE_ID} from "../constants.mjs";
import {footerHTML} from "../foundry/docs.mjs";
import {maskKey, statusLines} from "../link/link-core.mjs";
import {checkLink, clientCache, clientKey, currentLink, linkDeps, saveKey, unlink} from "../link/link-state.mjs";
import {services} from "../services.mjs";
import {t} from "../util/i18n.mjs";
import {canAccess, migrateConfig} from "./config.mjs";
import {applyCoreForm, panelTabs, readForm, renderPanel, showDeveloperSection} from "./panel-views.mjs";
import {getTool, orderedTools} from "./registry.mjs";

const {ApplicationV2} = foundry.applications.api;

export class TGSettingsPanel extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "tgt-settings",
    tag: "form",
    classes: ["tgt-app", "tgt-settings"],
    window: {title: "TGT.Settings.Title", icon: "fa-solid fa-dice-d20", resizable: true},
    position: {width: 640, height: "auto"},
    form: {handler: TGSettingsPanel.#onSubmit, submitOnChange: false, closeOnSubmit: false},
    actions: {
      tgTab: TGSettingsPanel.#onTab,
      refreshData: TGSettingsPanel.#onRefresh,
      clearData: TGSettingsPanel.#onClear,
      openTool: TGSettingsPanel.#onOpenTool,
      toolAction: TGSettingsPanel.#onToolAction,
      linkSave: TGSettingsPanel.#onLinkSave,
      linkCheck: TGSettingsPanel.#onLinkCheck,
      linkUnlink: TGSettingsPanel.#onLinkUnlink,
    },
  };

  /** The tab shown; kept across re-renders. */
  activeTab = "general";

  /** The link check made when the window opens (once per window). */
  #openCheck = null;

  _canRender(options) {
    if (!canAccess(services.getConfig(), "config", services.userRole())) {
      services.notify("warn", "Settings.NoAccess");
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    const config = services.getConfig();
    const tools = orderedTools(services.system);
    const siteIndex = services.data ? await services.data.getIndex() : null;
    const loaded = Object.fromEntries((services.data?.loaded() ?? []).map(r => [r.name, r]));
    const saved = Object.fromEntries(((await services.data?.savedRows()) ?? []).map(r => [r.name, r]));
    const names = new Set([...Object.keys(loaded), ...Object.keys(saved)]);
    for (const [name, entry] of Object.entries(siteIndex?.datasets ?? {})) {
      if (!services.system || (entry.systems ?? []).includes(services.system)) names.add(name);
    }
    const dataRows = [...names].sort().map(name => {
      const l = loaded[name];
      const s = saved[name];
      return {name, revision: l?.revision ?? s?.revision ?? siteIndex?.datasets?.[name]?.revision ?? null,
        source: l?.source ?? (s ? "saved" : null), date: l?.date ?? s?.date ?? null};
    });
    if (!this.#openCheck && services.isGM() && clientKey()) {
      this.#openCheck = checkLink().then(result => { if (result && this.element) this.render(); }).catch(err => console.warn(`${MODULE_ID} | link check`, err));
    }
    const ctx = {config, tools, canSave: services.canSaveConfig(), system: services.system};
    const toolPanels = {};
    for (const tool of tools) {
      try { await tool.prepareTab?.(ctx); } catch (err) { console.warn(`${MODULE_ID} | ${tool.id} tab data`, err); }
      toolPanels[tool.id] = tool.renderTab ? tool.renderTab(config, ctx) : "";
    }
    return {
      ...ctx, toolPanels, dataRows, siteIndex,
      tabs: panelTabs(tools, t, services.link()),
      link: linkView(),
      active: this.activeTab,
      systemTitle: services.systemTitle ?? services.system,
      storageKind: services.data?.storageKind ?? "memory",
      apiHost: hostOf(services.data?.apiBase),
      showDeveloper: showDeveloperSection(config, services.showDeveloper?.()),
    };
  }

  async _renderHTML(context) {
    return renderPanel(context, t, footerHTML());
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("[data-link-key]")?.addEventListener("keydown", ev => {
      if (ev.key !== "Enter") return;
      ev.preventDefault();                                  // Enter links the key; it never submits the settings form
      this.element.querySelector('[data-action="linkSave"]')?.click();
    });
    // A menu that saves as soon as it is picked (the Languages tab's quick links): the same save as the Save button.
    for (const el of this.element.querySelectorAll("[data-tgt-submit]")) {
      el.addEventListener("change", () => { if (el.value) this.element.requestSubmit?.(); });
    }
    const dev = this.element.querySelector('input[name="general.developer"]');
    dev?.addEventListener("change", () => this.element.querySelector(".tgt-dev")?.classList.toggle("tgt-hidden", !dev.checked));
  }

  showTab(id) {
    this.activeTab = id;
    for (const el of this.element.querySelectorAll("[data-tab]")) el.classList.toggle("active", el.dataset.tab === id);
  }

  static #onTab(event, target) {
    event.preventDefault();
    this.showTab(target.dataset.tab);
  }

  static async #onRefresh() {
    services.data?.refresh();
    await services.data?.getIndex();
    services.notify("info", "Settings.Data.Checked");
    this.render();
  }

  static async #onClear() {
    await services.data?.clearSaved();
    services.notify("info", "Settings.Data.Cleared");
    this.render();
  }

  static #onOpenTool(event, target) {
    getTool(target.dataset.tool)?.open?.();
  }

  /** A button inside a tool's tab: data-tool names the tool, data-tool-action what to do (the tool's onAction). */
  static async #onToolAction(event, target) {
    event.preventDefault();
    try {
      await getTool(target.dataset.tool)?.onAction?.(target.dataset.toolAction, target, this);
    } catch (err) {
      console.error(`${MODULE_ID} | ${target.dataset.tool} ${target.dataset.toolAction}`, err);
    }
  }

  static async #onLinkSave(event) {
    event?.preventDefault?.();
    const input = this.element?.querySelector("[data-link-key]");
    const out = await saveKey(input?.value ?? "");
    if (!out.ok) return services.notify("warn", out.reason);
    if (input) input.value = "";
    services.notify("info", "Link.Saved");
    if (out.result?.kind === "linked" && out.result.worldChanged) services.notify("info", "Link.Moved");
    this.render();
  }

  static async #onLinkCheck(event) {
    event?.preventDefault?.();
    await checkLink({force: true});
    this.render();
  }

  static async #onLinkUnlink(event) {
    event?.preventDefault?.();
    await unlink();
    services.notify("info", "Link.Unlinked");
    this.render();
  }

  static async #onSubmit(event, form) {
    if (!services.canSaveConfig()) return services.notify("warn", "Settings.ReadOnly");
    const values = readForm(form);
    const tools = orderedTools(services.system);
    let next = applyCoreForm(services.getConfig(), values, tools);
    for (const tool of tools) tool.readTab?.(values, next);
    next = migrateConfig(next);
    await services.saveConfig(next);
    services.notify("info", "Settings.Saved");
    this.render();
  }
}

/** The General tab's link fieldset: this browser's key and answer (GMs), or the world's link (everyone else). */
export function linkView() {
  const isGM = services.isGM();
  const key = clientKey();
  const now = linkDeps.now();
  let state;
  let lines;
  if (isGM && key) {
    const view = statusLines(clientCache(), now, ms => new Date(ms).toLocaleString(), f => t(`Link.Feature.${f}`));
    state = view.state;
    lines = view.lines.map(l => t(l.key, l.data));
  } else {
    const world = currentLink(now);
    state = world.linked ? "world" : "none";
    lines = [t(isGM ? "Link.State.None" : world.linked ? "Link.WorldLinked" : "Link.WorldNotLinked")];
    if (isGM && world.linked) lines.push(t("Link.LinkedElsewhere"));
  }
  return {isGM, hasKey: !!key, masked: maskKey(key), state, lines};
}

function hostOf(url) {
  try { return new URL(url).host; } catch { return null; }
}

export const PANEL_MENU_KEY = "panel";
export const PANEL_MENU_ID = `${MODULE_ID}.${PANEL_MENU_KEY}`;
