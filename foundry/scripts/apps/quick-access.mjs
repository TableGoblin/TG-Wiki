// Quick GM access (owner 2026-11-29, 0.3.1): a "Table Goblin" group in the left scene controls (GMs only) with a button per tool and
// the settings window; a small launcher window (api.open() with no tool); and, on a GM's first load, a "Table Goblin Tools" script
// macro in that GM's first EMPTY hotbar slot -- never over an occupied slot, never made again once made (a user flag remembers it,
// so a GM who deletes it keeps it deleted). A world option (General tab) turns the macro off.

import {MODULE_ID} from "../constants.mjs";
import {footerHTML} from "../foundry/docs.mjs";
import {canAccess} from "../settings/config.mjs";
import {TGSettingsPanel} from "../settings/panel.mjs";
import {getTool, orderedTools, toolGate} from "../settings/registry.mjs";
import {services} from "../services.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

const {ApplicationV2} = foundry.applications.api;

export const CONTROL_GROUP = "tablegoblin";
export const MACRO_COMMAND = `game.modules.get("${MODULE_ID}")?.api?.open();`;
export const HOTBAR_FLAG = "hotbarMacro";

/** Open the settings window, on a tab when given (the Crit cards button opens its tab: the tool has no window of its own). */
export function openSettings(tab = null) {
  const existing = foundry.applications.instances.get("tgt-settings");
  if (existing) {
    if (tab) existing.showTab?.(tab);
    existing.bringToFront?.();
    return existing;
  }
  const app = new TGSettingsPanel();
  if (tab) app.activeTab = tab;
  return app.render({force: true});
}

/** Open a tool: its window, or (a tool without one) its settings tab. A tool whose link need isn't met says why instead. */
export function launchTool(id) {
  const tool = getTool(id);
  if (!tool) return null;
  const gate = toolGate(tool, services.link());
  if (gate) {
    services.notify("warn", gate.reason);
    return null;
  }
  return tool.open ? tool.open() : openSettings(id);
}

/** The entries the group and the launcher show: every tool this world offers that the role may use, then the settings window.
 *  locked: the i18n key of why a tool can't be used yet (its link need isn't met); it still shows, disabled. */
export function quickEntries(role = services.userRole()) {
  const config = services.getConfig();
  const link = services.link();
  const tools = orderedTools(services.system).filter(tool => !tool.notice && canAccess(config, tool.id, role))
    .map(tool => ({id: tool.id, label: tool.label, icon: tool.icon, locked: toolGate(tool, link)?.reason ?? null}));
  if (canAccess(config, "config", role)) tools.push({id: "settings", label: "Quick.Settings", icon: "fa-solid fa-gear"});
  return tools;
}

function runEntry(id) {
  return id === "settings" ? openSettings() : launchTool(id);
}

/** Add the "Table Goblin" group to the scene controls (v13+/v14 record shape). GMs only. */
export function addControlGroup(controls) {
  if (!services.system || !controls || Array.isArray(controls)) return;
  const tools = {};
  quickEntries().forEach((e, i) => {
    tools[`tgt-q-${e.id}`] = {
      name: `tgt-q-${e.id}`,
      title: `TGT.${e.label}`,
      icon: e.locked ? "fa-solid fa-lock" : e.icon,
      order: i,
      button: true,
      onChange: () => runEntry(e.id),
    };
  });
  controls[CONTROL_GROUP] = {
    name: CONTROL_GROUP,
    title: "TGT.Quick.Group",
    icon: "tgt-goblin-icon",                  // the Table Goblin logo, assets/table-goblin.png (styles: a background image on the button's ::before)
    order: Object.keys(controls).length + 1,
    visible: services.isGM(),
    tools,
    activeTool: "",
  };
}

/** The launcher: a button per tool (and the settings). api.open() with no tool opens it; the hotbar macro calls that. */
export class TGLauncher extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "tgt-launcher",
    classes: ["tgt-app", "tgt-launcher"],
    window: {title: "TGT.Quick.Title", icon: "fa-solid fa-dice-d20"},
    position: {width: 320, height: "auto"},
    actions: {launch: TGLauncher.#onLaunch},
  };

  async _prepareContext() {
    return {entries: quickEntries()};
  }

  async _renderHTML(context) {
    return renderLauncher(context.entries) + footerHTML();
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  static #onLaunch(event, target) {
    runEntry(target.dataset.tool);
    this.close();
  }
}

export function renderLauncher(entries) {
  if (!entries.length) return `<p class="tgt-hint">${esc(t("Quick.Nothing"))}</p>`;
  return `<div class="tgt-launcher-list">`
    + entries.map(e => (e.locked
      ? `<button type="button" disabled data-tool="${esc(e.id)}" title="${esc(t(e.locked))}"><i class="fa-solid fa-lock" inert></i> ${esc(t(e.label))}`
        + ` <span class="tgt-hint">${esc(t(e.locked))}</span></button>`
      : `<button type="button" data-action="launch" data-tool="${esc(e.id)}"><i class="${esc(e.icon)}" inert></i> ${esc(t(e.label))}</button>`)).join("")
    + `</div>`;
}

export function openLauncher() {
  const existing = foundry.applications.instances.get("tgt-launcher");
  if (existing) {
    existing.bringToFront?.();
    return existing;
  }
  return new TGLauncher().render({force: true});
}

/** The first empty hotbar slot (1-50): no macro assigned, or one that no longer exists. Pure. */
export function firstEmptySlot(hotbar, macroExists) {
  for (let s = 1; s <= 50; s++) {
    const id = hotbar?.[s] ?? hotbar?.[String(s)];
    if (!id || !macroExists(id)) return s;
  }
  return null;
}

export const MACRO_ICON = `modules/${MODULE_ID}/assets/table-goblin.png`;
const OLD_MACRO_ICONS = [`modules/${MODULE_ID}/assets/tg-goblin-icon.webp`];   // 0.5.3-0.5.4's goblin face (file removed in 0.5.5)

/** 0.5.5: macros this module made with 0.5.3-0.5.4's goblin face move back to the Table Goblin logo, each one this GM owns (a macro
 * whose image the GM changed is left alone). */
async function refreshMacroIcon() {
  for (const macro of game.macros ?? []) {
    if (macro?.flags?.[MODULE_ID]?.kind !== "hotbar-macro" || !OLD_MACRO_ICONS.includes(macro.img) || !macro.isOwner) continue;
    try { await macro.update({img: MACRO_ICON}); } catch (err) { console.error(`${MODULE_ID} | macro icon`, err); }
  }
}

/**
 * On a GM's load: make the "Table Goblin Tools" macro once for this GM (owned by them) and put it in their first empty hotbar slot.
 * Resolves to {macro, slot} when it made one, else null (not a GM, turned off, or already made once -- even if since deleted).
 */
export async function ensureHotbarMacro() {
  const user = game.user;
  if (!user?.isGM || !services.system) return null;
  await refreshMacroIcon();
  if (services.getConfig()?.general?.hotbarMacro === false) return null;
  if (user.getFlag?.(MODULE_ID, HOTBAR_FLAG)) return null;
  const macro = await Macro.create({
    name: t("Quick.MacroName"),
    type: "script",
    img: MACRO_ICON,
    command: MACRO_COMMAND,
    ownership: {default: 0, [user.id]: 3},
    flags: {[MODULE_ID]: {kind: "hotbar-macro", user: user.id}},
  });
  const slot = firstEmptySlot(user.hotbar ?? {}, id => !!game.macros?.get?.(id));
  if (macro && slot) await user.assignHotbarMacro(macro, slot);
  await user.setFlag(MODULE_ID, HOTBAR_FLAG, {id: macro?.id ?? null, slot: slot ?? null, at: Date.now()});
  return {macro, slot};
}
