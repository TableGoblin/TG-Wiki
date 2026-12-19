// The Creature tokens window: the options (automatic art on placing, also update the actor, the image folder with a folder picker,
// the one-click pass over the world) and the art itself, searchable by name, game, level and creature type. A GM gives a token's art to the tokens
// selected on the canvas (they take it because the GM picked it; their actors are not changed). Thumbnails show from
// tablegoblin.com; an applied image is saved in the folder first, like the automatic art.

import {DISCORD_INVITE_URL, MODULE_ID, SITE_URL} from "../constants.mjs";
import {services} from "../services.mjs";
import {applyWorld, imageFor, tokenData, tokensConfig} from "../tokens/token-art.mjs";
import {DEFAULT_FOLDER, TOKEN_TYPES, filterTokens, mayOpen, normalizeFolder, remoteUrl, typeCounts} from "../tokens/token-rules.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

const {ApplicationV2} = foundry.applications.api;
export const APP_ID = "tgct-tokens";
const PAGE = 60;

function box(name, on, label, hint, off) {
  return `<div class="tgct-cell"><label class="tgct-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}${off ? " disabled" : ""}>`
    + ` ${esc(t(label))}</label><p class="hint">${esc(t(hint))}</p></div>`;
}

/** The options block (GMs only). Pure (the harness renders it). */
export function renderOptions(cfg) {
  const folder = `<div class="tgct-cell tgct-folder"><label>${esc(t("Tokens.Folder"))}</label>`
    + `<div class="tgct-row"><input type="text" name="folder" value="${esc(cfg.folder)}" placeholder="${DEFAULT_FOLDER}">`
    + `<button type="button" data-action="pickFolder" title="${esc(t("Tokens.Browse"))}"><i class="fa-solid fa-folder-open" inert></i></button></div>`
    + `<p class="hint">${esc(t("Tokens.FolderHint"))}</p></div>`;
  const apply = `<div class="tgct-cell"><button type="button" data-action="applyWorld"><i class="fa-solid fa-wand-magic-sparkles" inert></i>`
    + ` ${esc(t("Tokens.Apply"))}</button><p class="hint">${esc(t("Tokens.ApplyHint"))}</p></div>`;
  return `<details class="tgct-options"><summary>${esc(t("Tokens.Options"))}</summary>`
    + `<div class="tgct-grid2">${box("auto", cfg.auto, "Tokens.Auto", "Tokens.AutoHint")}${box("actor", cfg.actor, "Tokens.Actor", "Tokens.ActorHint")}`
    + `${folder}${apply}</div><p class="hint">${esc(t("Tokens.DefaultHint"))}</p></details>`;
}

/** The art: filters, the grid (first `shown` matches) and a More button. Pure (the harness renders it). */
export function renderGallery(vm) {
  const f = vm.filter;
  const game = ["pf2e", "sf2e"].map(s => `<option value="${s}"${f.system === s ? " selected" : ""}>${esc(t(`Tokens.Game.${s}`))}</option>`).join("");
  const filters = `<div class="tgct-filters">`
    + `<input type="search" name="text" value="${esc(f.text)}" placeholder="${esc(t("Tokens.Search"))}">`
    + `<select name="system">${game}</select>`
    + `<label>${esc(t("Tokens.Level"))} <input type="number" name="min" value="${esc(f.min)}" min="-1" max="25" step="1"></label>`
    + `<label>${esc(t("Tokens.To"))} <input type="number" name="max" value="${esc(f.max)}" min="-1" max="25" step="1"></label>`
    + `<button type="button" data-action="clearFilters">${esc(t("Tokens.Clear"))}</button></div>`;
  if (!vm.index) return filters + `<p class="hint tgct-warn">${esc(t("Tokens.Unavailable"))}</p>`;
  const counts = typeCounts(vm.index, f.system);
  const picked = new Set(f.types ?? []);
  const pills = TOKEN_TYPES.filter(ty => counts[ty]).map(ty => `<button type="button" class="tgct-pill" data-action="toggleType" data-type="${ty}"`
    + ` aria-pressed="${picked.has(ty)}">${esc(t(`Tokens.Types.${ty}`))}<span class="tgct-n">${counts[ty]}</span></button>`).join("");
  const types = `<div class="tgct-types"><span class="tgct-types-label">${esc(t("Tokens.Type"))}</span>`
    + `<div class="tgct-pills" role="group" aria-label="${esc(t("Tokens.Type"))}">${pills}</div></div>`;
  const cards = vm.matches.slice(0, vm.shown).map(tok => {
    const cs = tok.creatures.filter(c => c.system === f.system);
    const who = tok.general ? "" : cs.slice(0, 3).map(c => `${esc(c.name)} (${c.level})`).join(", ") + (cs.length > 3 ? ", …" : "");
    const kinds = (tok.types ?? []).map(ty => t(`Tokens.Types.${ty}`)).join(", ");
    return `<figure class="tgct-card"><img src="${esc(remoteUrl(vm.index, tok.stem, vm.apiBase))}" alt="" width="96" height="96" loading="lazy">`
      + `<figcaption><strong>${esc(tok.label)}</strong>${kinds ? `<em class="tgct-kind">${esc(kinds)}</em>` : ""}<span>${who}</span></figcaption>`
      + (vm.canApply ? `<button type="button" data-action="applyToken" data-stem="${esc(tok.stem)}">${esc(t("Tokens.ApplySelected"))}</button>` : "")
      + `</figure>`;
  }).join("");
  const count = `<p class="hint">${esc(t("Tokens.Showing", {shown: Math.min(vm.shown, vm.matches.length), count: vm.matches.length}))}`
    + (vm.canApply ? ` ${esc(t("Tokens.SelectHint"))}` : "") + `</p>`;
  const more = vm.matches.length > vm.shown ? `<button type="button" data-action="moreTokens">${esc(t("Tokens.More"))}</button>` : "";
  return filters + types + count + `<div class="tgct-cards">${cards}</div>${more}`;
}

export function footerHTML() {
  return `<footer class="tgct-footer"><a href="${SITE_URL}" target="_blank" rel="noopener">${esc(t("Footer.Site"))}</a> &middot; `
    + `<a href="${DISCORD_INVITE_URL}" target="_blank" rel="noopener">${esc(t("Footer.Discord"))}</a></footer>`;
}

/** Open Foundry's folder picker (user Data) and hand the chosen folder to `done`. */
export function pickFolder(current, done) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP) return;
  const fp = new FP({type: "folder", activeSource: "data", source: "data", current: normalizeFolder(current), callback: path => done(normalizeFolder(path))});
  fp.render?.({force: true}) ?? fp.browse?.();
}

export class TGCTokenWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["tgct-app", "tgct-tokens"],
    window: {title: "TGCT.Tokens.Title", icon: "fa-solid fa-chess-pawn", resizable: true},
    position: {width: 640, height: 680},
    actions: {
      applyToken: TGCTokenWindow.#onApply,
      moreTokens: TGCTokenWindow.#onMore,
      applyWorld: () => applyWorld(),
      pickFolder: TGCTokenWindow.#onPickFolder,
      toggleType: TGCTokenWindow.#onToggleType,
      clearFilters: TGCTokenWindow.#onClear,
    },
  };

  filter = {text: "", system: null, min: "", max: "", types: []};
  shown = PAGE;

  _canRender(options) {
    if (!services.system) {
      services.notify("warn", "Errors.UnsupportedSystem");
      return false;
    }
    if (!mayOpen(services.getConfig(), services.userRole())) {
      services.notify("warn", "Errors.NoAccess");
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    this.filter.system ??= services.system;
    const index = await tokenData();
    return {index, filter: this.filter, shown: this.shown, matches: filterTokens(index, this.filter), apiBase: services.data?.apiBase,
      canApply: services.isGM(), config: tokensConfig()};
  }

  async _renderHTML(context) {
    return `<div class="tgct-body">${context.canApply ? renderOptions(context.config) : ""}${renderGallery(context)}</div>` + footerHTML();
  }

  _replaceHTML(result, content) {
    const open = content.querySelector?.(".tgct-options")?.open;
    content.innerHTML = result;
    if (open) content.querySelector(".tgct-options")?.setAttribute("open", "");
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const el of this.element.querySelectorAll(".tgct-filters [name]")) {
      el.addEventListener("change", () => {
        this.filter[el.name] = el.value;
        this.shown = PAGE;
        this.render();
      });
    }
    for (const el of this.element.querySelectorAll(".tgct-options [name]")) {
      el.addEventListener("change", async () => {
        const value = el.type === "checkbox" ? el.checked : normalizeFolder(el.value);
        await services.setConfig(el.name, value);
        if (el.name === "folder") el.value = value;
      });
    }
  }

  static #onToggleType(event, target) {
    const ty = target.dataset.type;
    const types = new Set(this.filter.types);
    if (types.has(ty)) types.delete(ty);
    else types.add(ty);
    this.filter.types = TOKEN_TYPES.filter(x => types.has(x));
    this.shown = PAGE;
    this.render();
  }

  static #onClear() {
    this.filter = {text: "", system: services.system, min: "", max: "", types: []};
    this.shown = PAGE;
    this.render();
  }

  static #onMore() {
    this.shown += PAGE;
    this.render();
  }

  static #onPickFolder(event, target) {
    const input = target.closest(".tgct-folder")?.querySelector('input[name="folder"]');
    pickFolder(input?.value ?? tokensConfig().folder, async path => {
      await services.setConfig("folder", path);
      if (input) input.value = path;
    });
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

export function openTokenWindow() {
  const existing = foundry.applications.instances.get(APP_ID);
  if (existing) {
    existing.bringToFront?.();
    return existing;
  }
  return new TGCTokenWindow().render({force: true});
}

/** A settings-menu entry ("Open the creature tokens window"): opens the window instead of a form of its own. */
export class TGCTokenWindowMenu extends ApplicationV2 {
  static DEFAULT_OPTIONS = {id: `${MODULE_ID}-open`, window: {title: "TGCT.Tokens.Title"}};
  render() {
    openTokenWindow();
    return this;
  }
}
