// SYS-tg-settings-panel: the ONE "Table Goblin" settings window (Game Settings -> PF2e Table Goblin Tools -> Open). ApplicationV2 with
// our own string views (no Handlebars), so the same markup is rendered by the browser test harness.

import {MODULE_ID} from "../constants.mjs";
import {footerHTML} from "../foundry/docs.mjs";
import {services} from "../services.mjs";
import {t} from "../util/i18n.mjs";
import {canAccess, migrateConfig} from "./config.mjs";
import {applyCoreForm, panelTabs, readForm, renderPanel} from "./panel-views.mjs";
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
    },
  };

  /** The tab shown; kept across re-renders. */
  activeTab = "general";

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
    const ctx = {config, tools, canSave: services.canSaveConfig(), system: services.system};
    const toolPanels = {};
    for (const tool of tools) {
      try { await tool.prepareTab?.(ctx); } catch (err) { console.warn(`${MODULE_ID} | ${tool.id} tab data`, err); }
      toolPanels[tool.id] = tool.renderTab ? tool.renderTab(config, ctx) : "";
    }
    return {
      ...ctx, toolPanels, dataRows, siteIndex,
      tabs: panelTabs(tools, t),
      active: this.activeTab,
      systemTitle: services.systemTitle ?? services.system,
      storageKind: services.data?.storageKind ?? "memory",
      apiHost: hostOf(services.data?.apiBase),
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

function hostOf(url) {
  try { return new URL(url).host; } catch { return null; }
}

export const PANEL_MENU_KEY = "panel";
export const PANEL_MENU_ID = `${MODULE_ID}.${PANEL_MENU_KEY}`;
