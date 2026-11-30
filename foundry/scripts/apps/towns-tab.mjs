// The Towns tab in the settings window (defaults for the window's quick roll: size and theme), and the tool's registry entry (minus
// `open`, which main.mjs adds). Pure apart from reading the town tables through the data client before the tab renders.

import {registerToolDefaults} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {DEFAULTS, SIZES, TOOL_ID, normalizeTownConfig, pickerOptions} from "../towns/town-model.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

registerToolDefaults(TOOL_ID, DEFAULTS, normalizeTownConfig);

let themes = null;

export const TOWNS_TOOL = {
  id: TOOL_ID,
  label: "Towns.Title",
  icon: "fa-solid fa-store",
  systems: ["pf2e", "sf2e"],
  async prepareTab(ctx) {
    if (themes || !services.data || !ctx.system) return;
    const ds = await services.data.get("town-tables");
    themes = pickerOptions(ds.data ?? ds, ctx.system).themes;
  },
  renderTab(config, ctx) {
    const c = normalizeTownConfig(config[TOOL_ID]);
    const off = ctx.canSave ? "" : " disabled";
    const opt = (key, label, value) => `<option value="${esc(key)}"${key === value ? " selected" : ""}>${esc(label)}</option>`;
    const sizes = opt("", t("Towns.AnySize"), c.size) + SIZES.map(k => opt(k, t(`Towns.Size.${k}`), c.size)).join("");
    const list = themes ?? (c.theme ? [{key: c.theme, label: c.theme}] : []);
    const themeOpts = opt("", t("Towns.NoTheme"), c.theme) + list.map(r => opt(r.key, r.label, c.theme)).join("");
    return `<p class="tgt-lede">${esc(t("Towns.TabIntro"))}</p>`
      + `<div class="tgt-pair"><div class="tgt-pair-cell"><label class="tgt-stack-label">${esc(t("Towns.DefaultSize"))}</label>`
      + `<select name="${TOOL_ID}.size"${off}>${sizes}</select></div>`
      + `<div class="tgt-pair-cell"><label class="tgt-stack-label">${esc(t("Towns.DefaultTheme"))}</label>`
      + `<select name="${TOOL_ID}.theme"${off}>${themeOpts}</select></div></div>`
      + `<p class="hint tgt-pair-hint">${esc(t("Towns.DefaultsHint"))}</p>`
      + `<p class="tgt-hint">${esc(t("Towns.TabAccessHint"))}</p>`
      + `<div class="tgt-buttons"><button type="button" data-action="openTool" data-tool="${TOOL_ID}"><i class="fa-solid fa-store" inert></i> ${esc(t("Towns.Open"))}</button></div>`;
  },
  readTab(form, config) {
    const next = {...(config[TOOL_ID] ?? {})};
    if (form[`${TOOL_ID}.size`] !== undefined) next.size = form[`${TOOL_ID}.size`];
    if (form[`${TOOL_ID}.theme`] !== undefined) next.theme = form[`${TOOL_ID}.theme`];
    config[TOOL_ID] = normalizeTownConfig(next);
  },
};

/** Test helper: forget the cached themes. */
export function _resetTownsTab() {
  themes = null;
}
