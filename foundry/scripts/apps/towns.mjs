// The Towns & Shops window (owner 2026-11-29): one "Roll a town" button that works with no input, and the optional picks of the
// site's Town builder (size, theme, biome, people, seed) plus the GM's own region (folders). A roll writes the town into the world at
// once -- a journal entry (overview + a page per shop) and a Merchant loot actor per shop, stocked from the installed system's
// compendium. 0.3.1: the world's towns are listed with the ACTIVE one (players can shop there) and Activate / Deactivate / Restock
// all shops. Only a GM client writes documents: other roles the Permissions tab lets in see the window but can't change anything.

import {MODULE_ID} from "../constants.mjs";
import {footerHTML} from "../foundry/docs.mjs";
import {canAccess} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {SIZES, TOOL_ID, avoidRepeats, cleanRegion, normalizeTownConfig, pickerOptions, rollTown, townKey} from "../towns/town-model.mjs";
import {activateTown, activeTownKey, deactivateTown, loadTownData, restockTown, townActors, townJournals,
  townLabels, usedInWorld} from "../towns/town-state.mjs";
import {findTownJournal, writeTown} from "../towns/town-writer.mjs";

export {townLabels};

const {ApplicationV2} = foundry.applications.api;
const VIEW = "towns";

/** Roll and write a town (the window's button, and api.towns.roll for macros). opts: {seed, size, theme, biome, people, region}. */
export async function rollAndWriteTown(opts = {}) {
  const system = services.system;
  if (!system) throw new Error("unsupported system");
  if (!services.isGM()) {
    services.notify("warn", "Towns.GmOnly");
    return null;
  }
  const {tables, loot} = await loadTownData(system);
  const town = rollTown(tables, loot.data ?? loot, system, opts);
  if (!findTownJournal(townKey(town, system))) avoidRepeats(tables, town, system, usedInWorld(tables));   // owner 2026-12-01
  const out = await writeTown(town, {tables, loot, system, labels: townLabels()});
  services.notify("info", out.existing ? "Towns.Existing" : "Towns.Created", {name: town.name, shops: town.shops.length});
  if (out.skipped) services.notify("info", "Towns.SkippedNote", {count: out.skipped});
  return {town, ...out};
}

/** The towns in this world for the window's list: [{key, name, uuid, active, shops}]. */
export function worldTowns() {
  const active = activeTownKey();
  return townJournals().map(j => {
    const key = j.getFlag?.(MODULE_ID, "key") ?? j.flags?.[MODULE_ID]?.key;
    return {key, name: j.name, uuid: j.uuid, active: !!key && key === active, shops: townActors(key).length};
  });
}

export class TGTowns extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "tgt-towns",
    classes: ["tgt-app", "tgt-towns"],
    window: {title: "TGT.Towns.Title", icon: "fa-solid fa-store", resizable: true},
    position: {width: 560, height: "auto"},
    actions: {
      rollTown: TGTowns.#onRoll,
      openDoc: TGTowns.#onOpenDoc,
      activateTown: TGTowns.#onActivate,
      deactivateTown: TGTowns.#onDeactivate,
      restockTown: TGTowns.#onRestock,
    },
  };

  tables = null;
  picks = null;
  results = [];
  busy = false;

  _canRender(options) {
    if (!services.system) {
      services.notify("warn", "Errors.UnsupportedSystem");
      return false;
    }
    if (!canAccess(services.getConfig(), TOOL_ID, services.userRole())) {
      services.notify("warn", "Errors.NoToolAccess", {tool: t("Towns.Title")});
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    if (!this.tables) {
      const ds = await services.data.get("town-tables");
      this.tables = ds.data ?? ds;
    }
    if (!this.picks) {
      const d = normalizeTownConfig(services.getConfig()[TOOL_ID]);
      const region = cleanRegion(services.getViewState(VIEW)?.region);
      this.picks = {size: d.size, theme: d.theme, biome: "", people: "", seed: "", region};
    }
    return {options: pickerOptions(this.tables, services.system), picks: this.picks, results: this.results, canRoll: services.isGM(),
      busy: this.busy, towns: worldTowns()};
  }

  async _renderHTML(context) {
    return `<div class="tgt-town-body">${renderTowns(context)}</div>` + footerHTML(t("Towns.Credit"));   // the body scrolls; the footer stays put
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  readPicks() {
    const el = this.element;
    const v = name => el?.querySelector(`[name="${name}"]`)?.value ?? "";
    this.picks = {size: v("size"), theme: v("theme"), biome: v("biome"), people: v("people"), seed: v("seed").trim(),
      region: cleanRegion(v("region"))};
    return this.picks;
  }

  static async #onRoll(event) {
    event?.preventDefault?.();
    if (this.busy) return;
    const picks = this.readPicks();
    this.busy = true;
    await this.render();
    try {
      try {
        await services.setViewState(VIEW, {...services.getViewState(VIEW), region: picks.region});     // remembered: last used
      } catch (err) { console.warn(err); }
      const out = await rollAndWriteTown(picks);
      if (out) {
        this.results.unshift({name: out.journal?.name ?? out.town.name, seed: out.town.seed, existing: out.existing,
          journal: out.journal?.uuid ?? null,
          shops: out.town.shops.map((s, i) => ({name: s.name, uuid: out.actors[i]?.uuid ?? null}))});
        this.results = this.results.slice(0, 5);
        if (!out.existing) out.journal?.sheet?.render?.(true);
      }
    } catch (err) {
      console.error(err);
      services.notify("error", "Towns.Failed", {error: err?.message ?? err});
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  static async #onOpenDoc(event, target) {
    const doc = await globalThis.fromUuid?.(target.dataset.uuid);
    doc?.sheet?.render?.(true);
  }

  static async #run(fn) {
    if (this.busy) return;
    this.busy = true;
    try {
      await fn();
    } catch (err) {
      console.error(err);
      services.notify("error", "Towns.Failed", {error: err?.message ?? err});
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  static async #onActivate(event, target) {
    await TGTowns.#run.call(this, () => activateTown(target.dataset.key));
  }

  static async #onDeactivate() {
    await TGTowns.#run.call(this, () => deactivateTown());
  }

  static async #onRestock(event, target) {
    await TGTowns.#run.call(this, () => restockTown(target.dataset.key));
  }
}

function select(name, value, rows, first) {
  const opts = [first, ...rows].map(r => `<option value="${esc(r.key)}"${r.key === value ? " selected" : ""}>${esc(r.label)}</option>`).join("");
  return `<select name="${name}">${opts}</select>`;
}

/** The world's towns: the active one marked, Activate / Deactivate and Restock all shops per town (GMs). */
export function renderTownList(towns, canChange) {
  if (!towns.length) return `<h3>${esc(t("Towns.WorldTowns"))}</h3><p class="tgt-hint">${esc(t("Towns.NoTowns"))}</p>`;
  const active = towns.find(r => r.active);
  const off = canChange ? "" : " disabled";
  return `<h3>${esc(t("Towns.WorldTowns"))}</h3>`
    + `<p class="tgt-hint tgt-active-line">${esc(active ? t("Towns.ActiveIs", {name: active.name}) : t("Towns.NoActive"))}</p>`
    + `<ul class="tgt-town-list">`
    + towns.map(r => `<li class="${r.active ? "tgt-town-active" : ""}" data-town-key="${esc(r.key)}">`
      + `<button type="button" class="tgt-link" data-action="openDoc" data-uuid="${esc(r.uuid)}">${esc(r.name)}</button>`
      + (r.active ? ` <span class="tgt-badge"><i class="fa-solid fa-store" inert></i> ${esc(t("Towns.ActiveBadge"))}</span>` : "")
      + ` <span class="tgt-hint">${esc(t("Towns.ShopCount", {count: r.shops}))}</span>`
      + `<span class="tgt-town-buttons">`
      + (r.active
        ? `<button type="button" data-action="deactivateTown" data-key="${esc(r.key)}"${off}><i class="fa-solid fa-toggle-on" inert></i> ${esc(t("Towns.Deactivate"))}</button>`
        : `<button type="button" data-action="activateTown" data-key="${esc(r.key)}"${off}><i class="fa-solid fa-toggle-off" inert></i> ${esc(t("Towns.Activate"))}</button>`)
      + `<button type="button" data-action="restockTown" data-key="${esc(r.key)}"${off}><i class="fa-solid fa-boxes-stacked" inert></i> ${esc(t("Towns.RestockAll"))}</button>`
      + `</span></li>`).join("")
    + `</ul><p class="hint">${esc(t("Towns.ActiveHint"))}</p>`;
}

/** The window's markup (pure: the harness renders it too). */
export function renderTowns({options, picks, results, canRoll, busy, towns = []}) {
  const sizes = SIZES.map(key => ({key, label: t(`Towns.Size.${key}`)}));
  const field = (label, control) => `<div class="tgt-pair-cell"><label class="tgt-stack-label">${esc(t(label))}</label>${control}</div>`;
  let html = `<p class="tgt-lede">${esc(t("Towns.Intro"))}</p>`
    + `<div class="tgt-buttons tgt-town-roll"><button type="button" data-action="rollTown"${canRoll && !busy ? "" : " disabled"}>`
    + `<i class="fa-solid fa-dice" inert></i> ${esc(t(busy ? "Towns.Rolling" : "Towns.Roll"))}</button></div>`
    + (canRoll ? "" : `<p class="tgt-hint">${esc(t("Towns.GmOnly"))}</p>`)
    + `<details class="tgt-town-picks"${picks.biome || picks.people || picks.seed || picks.region ? " open" : ""}><summary>${esc(t("Towns.Options"))}</summary>`
    + `<p class="hint">${esc(t("Towns.OptionsHint"))}</p>`
    + `<div class="tgt-pair">`
    + field("Towns.SizeLabel", select("size", picks.size, sizes, {key: "", label: t("Towns.AnySize")}))
    + field("Towns.ThemeLabel", select("theme", picks.theme, options.themes, {key: "", label: t("Towns.NoTheme")}))
    + field("Towns.BiomeLabel", select("biome", picks.biome, options.biomes, {key: "", label: t("Towns.AnyBiome")}))
    + field("Towns.PeopleLabel", select("people", picks.people, [{key: "mixed", label: t("Towns.Mixed")}, ...options.people],
      {key: "", label: t("Towns.FromTheme")}))
    + `</div>`
    + `<div class="form-group"><label>${esc(t("Towns.SeedLabel"))}</label><input type="text" name="seed" maxlength="40" value="${esc(picks.seed)}"`
    + ` placeholder="${esc(t("Towns.SeedPlaceholder"))}"><p class="hint">${esc(t("Towns.SeedHint"))}</p></div>`
    + `<div class="form-group"><label>${esc(t("Towns.RegionLabel"))}</label><input type="text" name="region" maxlength="60" value="${esc(picks.region ?? "")}"`
    + ` placeholder="${esc(t("Towns.RegionPlaceholder"))}"><p class="hint">${esc(t("Towns.RegionHint"))}</p></div>`
    + `</details>`;
  if (results.length) {
    html += `<h3>${esc(t("Towns.Made"))}</h3><ul class="tgt-town-results">`
      + results.map(r => `<li><button type="button" class="tgt-link" data-action="openDoc" data-uuid="${esc(r.journal)}">${esc(r.name)}</button>`
        + ` <span class="tgt-hint">${esc(t("Towns.SeedShort", {seed: r.seed}))}${r.existing ? ` -- ${esc(t("Towns.AlreadyThere"))}` : ""}</span>`
        + (r.shops.some(s => s.uuid) ? `<ul>${r.shops.filter(s => s.uuid).map(s => `<li><button type="button" class="tgt-link" data-action="openDoc" data-uuid="${esc(s.uuid)}">${esc(s.name)}</button></li>`).join("")}</ul>` : "")
        + `</li>`).join("")
      + `</ul>`;
  }
  html += renderTownList(towns, canRoll && !busy);
  return html;
}

export function openTowns() {
  const existing = foundry.applications.instances.get("tgt-towns");
  if (existing) {
    existing.bringToFront?.();
    return existing;
  }
  return new TGTowns().render({force: true});
}
