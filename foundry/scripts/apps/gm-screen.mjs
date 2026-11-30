// The GM Screen window (plan F6-F7): the site's GM screen inside Foundry. Groups -> sections -> subsections, a checkbox picker per
// group, a subsection row in sections with more than one titled subsection, folding, Show all / Defaults / Hide all, a search over
// the whole screen, Post to chat per subsection, and "Save as journal". Ticks and folds are remembered per user and per system.
// The world's game system picks the screen (pf2e -> gm-screen-pf2e, sf2e -> gm-screen-sf2e).

import {MODULE_ID, ROLES} from "../constants.mjs";
import {footerHTML, postCard, upsertJournal} from "../foundry/docs.mjs";
import {canAccess} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {esc, sanitizeHTML} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import * as M from "./gm-screen-model.mjs";

const {ApplicationV2} = foundry.applications.api;

export const TOOL_ID = "gm-screen";
const clean = new WeakMap();          // dataset -> {html by subKey}
const sessionState = new Map();       // stateKind -> the latest state this session (a quick reopen beats the setting's round trip)

function sanitizedLookup(dataset) {
  if (!clean.has(dataset)) {
    const map = new Map();
    for (const s of dataset.sections) for (const x of s.subsections) map.set(M.subKey(s, x), sanitizeHTML(x.html));
    clean.set(dataset, map);
  }
  return clean.get(dataset);
}

export class TGGmScreen extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "tgt-gm-screen",
    classes: ["tgt-app", "tgt-gm-screen"],
    window: {title: "TGT.GmScreen.Title", icon: "fa-solid fa-book-open", resizable: true},
    position: {width: 880, height: 760},
    actions: {
      showAll: TGGmScreen.#onShowAll,
      hideAll: TGGmScreen.#onHideAll,
      defaults: TGGmScreen.#onDefaults,
      expandAll: TGGmScreen.#onExpandAll,
      collapseAll: TGGmScreen.#onCollapseAll,
      postSub: TGGmScreen.#onPostSub,
      saveJournal: TGGmScreen.#onSaveJournal,
      clearFilter: TGGmScreen.#onClearFilter,
    },
  };

  dataset = null;
  state = M.emptyState();
  query = "";
  #index = null;
  #saveTimer = null;
  #bound = false;

  get system() {
    return services.system;
  }

  get stateKind() {
    return `${TOOL_ID}:${this.system}`;
  }

  _canRender(options) {
    if (!this.system) {
      services.notify("warn", "Errors.UnsupportedSystem");
      return false;
    }
    if (!canAccess(services.getConfig(), TOOL_ID, services.userRole())) {
      services.notify("warn", "Errors.NoToolAccess", {tool: t("GmScreen.Title")});
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    if (!this.dataset) {
      this.dataset = await services.data.get(`gm-screen-${this.system}`);
      this.#index = M.searchIndex(this.dataset);
      this.state = M.cleanState(sessionState.get(this.stateKind) ?? services.getViewState(this.stateKind));
    }
    return {
      dataset: this.dataset,
      canPost: true,
      canJournal: services.userRole() >= ROLES.ASSISTANT,
    };
  }

  async _renderHTML(context) {
    return renderGmScreen(context.dataset, this.state, {canPost: context.canPost, canJournal: context.canJournal, query: this.query});
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    if (!this.#bound) {                                                       // the frame element outlives re-renders
      this.#bound = true;
      root.addEventListener("change", ev => this.#onChange(ev));
      root.addEventListener("toggle", ev => this.#onToggle(ev), true);       // "toggle" doesn't bubble: capture it
    }
    const filter = root.querySelector("input.tgt-gs-filter");
    filter?.addEventListener("input", () => {
      this.query = filter.value;
      this.apply();
    });
    this.apply();
  }

  /** Show/hide sections and subsections for the ticks (or the search), and refresh the counts. DOM only -- no re-render. */
  apply() {
    applyVisibility(this.element, this.dataset, this.state, this.query, this.#index, t);
  }

  #persist() {
    sessionState.set(this.stateKind, structuredClone(this.state));
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.#flush().catch(err => console.warn(err)), 300);
  }

  #flush() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = null;
    const state = structuredClone(this.state);
    return Promise.resolve().then(() => services.setViewState(this.stateKind, state));
  }

  async close(options) {
    if (this.#saveTimer) await this.#flush().catch(err => console.warn(err));  // a change in the last 300 ms is kept
    return super.close(options);
  }

  #onChange(ev) {
    const box = ev.target;
    if (!(box instanceof HTMLInputElement) || box.type !== "checkbox") return;
    if (box.dataset.section) M.setSection(this.state, box.dataset.section, box.checked);
    else if (box.dataset.sub) M.setSub(this.state, box.dataset.sub, box.checked);
    else return;
    this.apply();
    this.#persist();
  }

  #onToggle(ev) {
    const d = ev.target;
    if (!(d instanceof HTMLDetailsElement) || !d.dataset.fold) return;
    if (M.queryTerms(this.query).length && d.dataset.fold.startsWith("section:")) return;   // a search opens sections; don't save that
    this.state.open[d.dataset.fold] = d.open;
    this.#persist();
  }

  #setTicks(fn) {
    fn(this.state);
    for (const box of this.element.querySelectorAll("input[data-section]")) box.checked = M.sectionOn(this.state, this.dataset, box.dataset.section);
    for (const box of this.element.querySelectorAll("input[data-sub]")) box.checked = M.subOn(this.state, box.dataset.sub);
    this.apply();
    this.#persist();
  }

  #fold(open) {
    for (const d of this.element.querySelectorAll("details.tgt-gs-section")) {
      d.open = open;
      this.state.open[d.dataset.fold] = open;
    }
    this.#persist();
  }

  static #onShowAll() { this.#setTicks(s => M.setAll(s, this.dataset, true)); }
  static #onHideAll() { this.#setTicks(s => M.setAll(s, this.dataset, false)); }
  static #onDefaults() { this.#setTicks(s => M.resetDefaults(s)); }
  static #onExpandAll() { this.#fold(true); }
  static #onCollapseAll() { this.#fold(false); }

  static #onClearFilter() {
    this.query = "";
    const f = this.element.querySelector("input.tgt-gs-filter");
    if (f) f.value = "";
    this.apply();
  }

  static async #onPostSub(event, target) {
    const found = M.findSub(this.dataset, target.dataset.sub);
    if (!found) return;
    const card = M.cardHTML(this.dataset, found.section.key, target.dataset.sub, {sanitize: sanitizeHTML});
    const mode = services.getConfig()?.[TOOL_ID]?.postMode ?? "whisper";
    await postCard({title: card.title, html: card.html, source: card.source, credit: this.dataset.credit, mode, kind: "gm-screen"});
  }

  static async #onSaveJournal() {
    const pages = journalPages(this.dataset, this.state, sanitizeHTML);
    if (!pages.length) return services.notify("warn", "GmScreen.JournalEmpty");
    const entry = await upsertJournal({
      key: `${TOOL_ID}-${this.system}`,
      name: t("GmScreen.JournalName"),
      folderName: null,                  // one entry: top level, no folder (owner 2026-11-29; FOLDERS in constants.mjs)
      pages,
      flags: {system: this.system, release: this.dataset.release},
    });
    services.notify("info", "GmScreen.JournalSaved", {name: entry?.name ?? ""});
    entry?.sheet?.render(true);
  }
}

/** One journal page per ticked section (its ticked subsections), plus the credit on each page. */
export function journalPages(dataset, state, sanitize) {
  return dataset.sections.filter(s => M.sectionOn(state, dataset, s.key)).map(s => {
    const card = M.cardHTML(dataset, s.key, null, {sanitize, state});
    return {name: s.title, html: `${card.source}${card.html}<p class="tgt-card-credit"><em>${esc(dataset.credit ?? "")}</em></p>`};
  });
}

/** The window's whole body. Pure (string). */
export function renderGmScreen(dataset, state, {canPost = true, canJournal = false, query = ""} = {}) {
  const lookup = sanitizedLookup(dataset);
  const sanitize = (html, key) => lookup.get(key) ?? sanitizeHTML(html);
  const tools = `<div class="tgt-gs-toolbar">`
    + `<input type="search" class="tgt-gs-filter" placeholder="${esc(t("GmScreen.Filter"))}" aria-label="${esc(t("GmScreen.Filter"))}" value="${esc(query)}">`
    + `<button type="button" data-action="clearFilter" title="${esc(t("GmScreen.ClearFilter"))}"><i class="fa-solid fa-xmark" inert></i></button>`
    + `<span class="tgt-gs-matches" aria-live="polite"></span>`
    + `<span class="tgt-gs-spacer"></span>`
    + `<button type="button" data-action="showAll">${esc(t("GmScreen.ShowAll"))}</button>`
    + `<button type="button" data-action="defaults">${esc(t("GmScreen.Defaults"))}</button>`
    + `<button type="button" data-action="hideAll">${esc(t("GmScreen.HideAll"))}</button>`
    + `<button type="button" data-action="expandAll" title="${esc(t("GmScreen.ExpandAll"))}"><i class="fa-solid fa-angles-down" inert></i></button>`
    + `<button type="button" data-action="collapseAll" title="${esc(t("GmScreen.CollapseAll"))}"><i class="fa-solid fa-angles-up" inert></i></button>`
    + (canJournal ? `<button type="button" data-action="saveJournal" title="${esc(t("GmScreen.JournalHint"))}"><i class="fa-solid fa-book" inert></i> ${esc(t("GmScreen.Journal"))}</button>` : "")
    + `</div>`;
  const pickerOpen = M.isOpen(state, "picker");
  const picker = `<details class="tgt-gs-picker" data-fold="picker"${pickerOpen ? " open" : ""}><summary>${esc(t("GmScreen.Choose"))}</summary>`
    + M.renderPicker(dataset, state, {t}) + `</details>`;
  const sections = `<div class="tgt-gs-sections">${M.renderSections(dataset, state, {t, sanitize, canPost})}`
    + `<p class="tgt-gs-empty tgt-hidden">${esc(t("GmScreen.Empty"))}</p></div>`;
  return `<div class="tgt-gs-body">${tools}${picker}${sections}</div>${footerHTML(dataset.credit)}`;
}

/** Apply the model's visibility to a rendered GM Screen element. Pure DOM (the harness uses it too). */
export function applyVisibility(root, dataset, state, query, index, tr = t) {
  if (!root || !dataset) return;
  const vis = M.visibility(state, dataset, query, index);
  let shown = 0;
  for (const el of root.querySelectorAll("[data-section-block]")) {
    const on = !!vis.sections[el.dataset.sectionBlock];
    el.classList.toggle("tgt-hidden", !on);
    if (on) shown++;
    if (on && vis.matches !== null) el.open = true;
  }
  for (const el of root.querySelectorAll("[data-sub-block]")) el.classList.toggle("tgt-hidden", !vis.subs[el.dataset.subBlock]);
  for (const c of M.groupCounts(state, dataset)) {
    const g = [...root.querySelectorAll("details.tgt-gs-group")].find(x => x.dataset.group === c.group);
    const span = g?.querySelector(".tgt-gs-count");
    if (span) span.textContent = tr("GmScreen.Count", {shown: c.shown, total: c.total});
  }
  const m = root.querySelector(".tgt-gs-matches");
  if (m) m.textContent = vis.matches === null ? "" : tr("GmScreen.Matches", {count: vis.matches});
  root.querySelector(".tgt-gs-empty")?.classList.toggle("tgt-hidden", shown > 0);
  root.querySelector(".tgt-gs-sections")?.classList.toggle("tgt-gs-searching", vis.matches !== null);
}

/** Open (or bring forward) the GM Screen. */
export function openGmScreen() {
  const existing = foundry.applications.instances.get("tgt-gm-screen");
  if (existing) {
    existing.bringToFront?.();
    return existing;
  }
  return new TGGmScreen().render({force: true});
}

export const GM_SCREEN_FLAG = `${MODULE_ID}.${TOOL_ID}`;
