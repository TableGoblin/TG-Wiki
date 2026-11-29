// The GM Screen's tab in the settings window, and its registry entry (minus `open`, which main.mjs adds). Pure.

import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

export const GM_SCREEN_TOOL = {
  id: "gm-screen",
  label: "GmScreen.Title",
  icon: "fa-solid fa-book-open",
  systems: ["pf2e", "sf2e"],
  renderTab(config, ctx) {
    const c = config["gm-screen"] ?? {};
    const opt = (value, key) => `<option value="${value}"${c.postMode === value ? " selected" : ""}>${esc(t(key))}</option>`;
    return `<p class="tgt-lede">${esc(t("GmScreen.TabIntro"))}</p>`
      + `<div class="form-group"><label>${esc(t("GmScreen.PostMode"))}</label>`
      + `<select name="gm-screen.postMode"${ctx.canSave ? "" : " disabled"}>${opt("whisper", "GmScreen.PostWhisper")}${opt("public", "GmScreen.PostPublic")}</select>`
      + `<p class="hint">${esc(t("GmScreen.PostModeHint"))}</p></div>`
      + `<p class="tgt-hint">${esc(t("GmScreen.TabAccessHint"))}</p>`
      + `<div class="tgt-buttons"><button type="button" data-action="openTool" data-tool="gm-screen"><i class="fa-solid fa-book-open" inert></i> ${esc(t("GmScreen.Open"))}</button></div>`;
  },
  readTab(form, config) {
    if (form["gm-screen.postMode"]) config["gm-screen"].postMode = form["gm-screen.postMode"];
  },
};
