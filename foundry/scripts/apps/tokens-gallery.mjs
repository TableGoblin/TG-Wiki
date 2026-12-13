// The Creature tokens window (0.6.0): Table Goblin's token art, searchable by name, game and level; a GM gives a token's art to the
// selected tokens on the canvas (the tokens take it because the GM picked it; their actors are not changed).
// The thumbnails show from tablegoblin.com; an applied image is saved in the tab's folder first, like the automatic art.

import {footerHTML} from "../foundry/docs.mjs";
import {canAccess} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {imageFor, tokenData, tokensConfig} from "../tokens/token-art.mjs";
import {TOKENS_ID, filterTokens, remoteUrl} from "../tokens/token-rules.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

const {ApplicationV2} = foundry.applications.api;
const APP_ID = "tgt-tokens";
const PAGE = 60;

/** The window body: filters, the grid (first `shown` matches) and a More button. Pure (the harness renders it). */
export function renderGallery(vm) {
  const f = vm.filter;
  const game = ["pf2e", "sf2e"].map(s => `<option value="${s}"${f.system === s ? " selected" : ""}>${esc(t(`Tokens.Game.${s}`))}</option>`).join("");
  const filters = `<div class="tgt-token-filters">`
    + `<input type="search" name="text" value="${esc(f.text)}" placeholder="${esc(t("Tokens.Search"))}">`
    + `<select name="system">${game}</select>`
    + `<label>${esc(t("Tokens.Level"))} <input type="number" name="min" value="${esc(f.min)}" min="-1" max="25" step="1"></label>`
    + `<label>${esc(t("Tokens.To"))} <input type="number" name="max" value="${esc(f.max)}" min="-1" max="25" step="1"></label></div>`;
  if (!vm.index) return filters + `<p class="tgt-hint tgt-warn">${esc(t("Tokens.Unavailable"))}</p>`;
  const cards = vm.matches.slice(0, vm.shown).map(tok => {
    const cs = tok.creatures.filter(c => c.system === f.system);
    const who = cs.slice(0, 3).map(c => `${esc(c.name)} (${c.level})`).join(", ") + (cs.length > 3 ? ", …" : "");
    return `<figure class="tgt-token-card"><img src="${esc(remoteUrl(vm.index, tok.stem, vm.apiBase))}" alt="" width="96" height="96" loading="lazy">`
      + `<figcaption><strong>${esc(tok.label)}</strong><span>${who}</span></figcaption>`
      + (vm.canApply ? `<button type="button" data-action="applyToken" data-stem="${esc(tok.stem)}">${esc(t("Tokens.ApplySelected"))}</button>` : "")
      + `</figure>`;
  }).join("");
  const count = `<p class="tgt-hint">${esc(t("Tokens.Showing", {shown: Math.min(vm.shown, vm.matches.length), count: vm.matches.length}))}`
    + (vm.canApply ? ` ${esc(t("Tokens.SelectHint"))}` : "") + `</p>`;
  const more = vm.matches.length > vm.shown ? `<button type="button" data-action="moreTokens">${esc(t("Tokens.More"))}</button>` : "";
  return filters + count + `<div class="tgt-token-grid">${cards}</div>${more}`;
}

export class TGTokenGallery extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["tgt-app", "tgt-tokens"],
    window: {title: "TGT.Tokens.Title", icon: "fa-solid fa-chess-pawn", resizable: true},
    position: {width: 620, height: 640},
    actions: {
      applyToken: TGTokenGallery.#onApply,
      moreTokens: TGTokenGallery.#onMore,
    },
  };

  filter = {text: "", system: null, min: "", max: ""};
  shown = PAGE;

  _canRender(options) {
    if (!services.system) {
      services.notify("warn", "Errors.UnsupportedSystem");
      return false;
    }
    if (!canAccess(services.getConfig(), TOKENS_ID, services.userRole())) {
      services.notify("warn", "Errors.NoToolAccess", {tool: t("Tokens.Title")});
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    this.filter.system ??= services.system;
    const index = await tokenData();
    return {index, filter: this.filter, shown: this.shown, matches: filterTokens(index, this.filter), apiBase: services.data?.apiBase,
      canApply: services.isGM()};
  }

  async _renderHTML(context) {
    return `<div class="tgt-token-body">${renderGallery(context)}</div>` + footerHTML();
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const el of this.element.querySelectorAll(".tgt-token-filters [name]")) {
      el.addEventListener("change", () => {
        this.filter[el.name] = el.value;
        this.shown = PAGE;
        this.render();
      });
    }
  }

  static #onMore() {
    this.shown += PAGE;
    this.render();
  }

  static async #onApply(event, target) {
    const tokens = (globalThis.canvas?.tokens?.controlled ?? []).map(x => x.document ?? x).filter(Boolean);
    if (!tokens.length) return services.notify("warn", "Tokens.SelectFirst");
    const index = await tokenData();
    if (!index) return services.notify("warn", "Tokens.Unavailable");
    target.disabled = true;
    try {
      const {src} = await imageFor(index, target.dataset.stem, tokensConfig().folder);
      for (const token of tokens) await token.update({"texture.src": src});
      services.notify("info", "Tokens.AppliedSelected", {count: tokens.length});
    } finally {
      target.disabled = false;
    }
  }
}

export function openTokenGallery() {
  const existing = foundry.applications.instances.get(APP_ID);
  if (existing) {
    existing.bringToFront?.();
    return existing;
  }
  return new TGTokenGallery().render({force: true});
}
