// The one-time path fix window (a GM opens it from this module's settings): "Check" lists what would change (a dry run, nothing is
// written), "Fix" rewrites those images to the saved copies in this module's folder. See tokens/migrate.mjs.

import {services} from "../services.mjs";
import {tokenData} from "../tokens/token-art.mjs";
import {fixPaths, newPath, scanPaths} from "../tokens/migrate.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

const {ApplicationV2} = foundry.applications.api;
export const FIX_APP_ID = "tgct-path-fix";

/** The window body. vm: {found: null | [{where, from, to}], result: null | {changed, skipped, downloaded}, busy}. Pure. */
export function renderPathFix(vm) {
  let body = `<p>${esc(t("Fix.Intro"))}</p>`;
  if (vm.result) body += `<p class="tgct-ok">${esc(t("Fix.Done", vm.result))}</p>`;
  if (vm.found) {
    body += vm.found.length
      ? `<p>${esc(t("Fix.Found", {count: vm.found.length}))}</p><ul class="tgct-fix-list">`
        + vm.found.map(f => `<li><strong>${esc(f.where)}</strong><br><code>${esc(f.from)}</code> &rarr; <code>${esc(f.to)}</code></li>`).join("")
        + `</ul>`
      : `<p>${esc(t("Fix.Nothing"))}</p>`;
  }
  const busy = vm.busy ? " disabled" : "";
  body += `<div class="tgct-row"><button type="button" data-action="scan"${busy}><i class="fa-solid fa-magnifying-glass" inert></i> ${esc(t("Fix.Check"))}</button>`
    + `<button type="button" data-action="fix"${busy || !vm.found?.length ? " disabled" : ""}><i class="fa-solid fa-wrench" inert></i> ${esc(t("Fix.Run"))}</button></div>`;
  return body;
}

export class TGCPathFix extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: FIX_APP_ID,
    classes: ["tgct-app", "tgct-fix"],
    window: {title: "TGCT.Fix.Title", icon: "fa-solid fa-wrench", resizable: true},
    position: {width: 560, height: "auto"},
    actions: {scan: TGCPathFix.#onScan, fix: TGCPathFix.#onFix},
  };

  found = null;          // the last dry run's raw entries
  result = null;
  busy = false;

  _canRender(options) {
    if (!services.isGM()) {
      services.notify("warn", "Tokens.GmOnly");
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    const index = this.found ? await tokenData() : null;
    const found = this.found?.map(f => ({where: f.where, from: f.from, to: index ? newPath(index, f.stem) : f.stem}));
    return {found: found ?? null, result: this.result, busy: this.busy};
  }

  async _renderHTML(context) {
    return renderPathFix(context);
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  static async #onScan() {
    this.busy = true;
    this.result = null;
    await this.render();
    try {
      const index = await tokenData();
      if (!index) services.notify("warn", "Tokens.Unavailable");
      this.found = index ? await scanPaths({index}) : [];
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  static async #onFix() {
    if (!this.found?.length) return;
    this.busy = true;
    await this.render();
    try {
      this.result = await fixPaths({found: this.found});
      this.found = null;
    } finally {
      this.busy = false;
      await this.render();
    }
  }
}
