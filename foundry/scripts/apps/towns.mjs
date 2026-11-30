// The Towns & Shops window (owner 2026-11-29): one "Roll a town" button that works with no input, and the optional picks of the
// site's Town builder (size, theme, biome, people, seed). A roll writes the town into the world at once -- a journal entry (overview +
// a page per shop) and a Merchant loot actor per shop, stocked from the installed system's compendium -- and lists what it made.
// Only a GM client writes documents: other roles the Permissions tab lets in see the window but can't roll.

import {footerHTML} from "../foundry/docs.mjs";
import {canAccess} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {KINDS, SIZES, TOOL_ID, normalizeTownConfig, pickerOptions, rollTown} from "../towns/town-model.mjs";
import {writeTown} from "../towns/town-writer.mjs";

const {ApplicationV2} = foundry.applications.api;

/** The text the journal and actors carry, localized once per roll. */
export function townLabels() {
  const kinds = Object.fromEntries(KINDS.map(k => [k, t(`Towns.Kind.${k}`)]));
  const keys = ["seed", "level", "vendor", "personality", "hook", "services", "service", "price", "per", "gmPrice", "shops", "overview",
    "stock", "openMerchant", "skipped", "credit"];
  return {kinds, ...Object.fromEntries(keys.map(k => [k, t(`Towns.L.${k}`)]))};
}

async function loadData(system) {
  const [tables, loot] = await Promise.all([services.data.get("town-tables"), services.data.get(`town-loot-${system}`)]);
  return {tables: tables.data ?? tables, loot};
}

/** Roll and write a town (the window's button, and api.towns.roll for macros). opts: {seed, size, theme, biome, people}. */
export async function rollAndWriteTown(opts = {}) {
  const system = services.system;
  if (!system) throw new Error("unsupported system");
  if (!services.isGM()) {
    services.notify("warn", "Towns.GmOnly");
    return null;
  }
  const {tables, loot} = await loadData(system);
  const town = rollTown(tables, loot.data ?? loot, system, opts);
  const out = await writeTown(town, {tables, loot, system, labels: townLabels()});
  services.notify("info", out.existing ? "Towns.Existing" : "Towns.Created", {name: town.name, shops: town.shops.length});
  if (out.skipped) services.notify("info", "Towns.SkippedNote", {count: out.skipped});
  return {town, ...out};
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
      this.picks = {size: d.size, theme: d.theme, biome: "", people: "", seed: ""};
    }
    return {options: pickerOptions(this.tables, services.system), picks: this.picks, results: this.results, canRoll: services.isGM(),
      busy: this.busy};
  }

  async _renderHTML(context) {
    return renderTowns(context) + footerHTML(t("Towns.Credit"));
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  readPicks() {
    const el = this.element;
    const v = name => el?.querySelector(`[name="${name}"]`)?.value ?? "";
    this.picks = {size: v("size"), theme: v("theme"), biome: v("biome"), people: v("people"), seed: v("seed").trim()};
    return this.picks;
  }

  static async #onRoll(event) {
    event?.preventDefault?.();
    if (this.busy) return;
    const picks = this.readPicks();
    this.busy = true;
    await this.render();
    try {
      const out = await rollAndWriteTown(picks);
      if (out) {
        this.results.unshift({name: out.town.name, seed: out.town.seed, existing: out.existing, journal: out.journal?.uuid ?? null,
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
}

function select(name, value, rows, first) {
  const opts = [first, ...rows].map(r => `<option value="${esc(r.key)}"${r.key === value ? " selected" : ""}>${esc(r.label)}</option>`).join("");
  return `<select name="${name}">${opts}</select>`;
}

/** The window's markup (pure: the harness renders it too). */
export function renderTowns({options, picks, results, canRoll, busy}) {
  const sizes = SIZES.map(key => ({key, label: t(`Towns.Size.${key}`)}));
  const field = (label, control) => `<div class="tgt-pair-cell"><label class="tgt-stack-label">${esc(t(label))}</label>${control}</div>`;
  let html = `<p class="tgt-lede">${esc(t("Towns.Intro"))}</p>`
    + `<div class="tgt-buttons tgt-town-roll"><button type="button" data-action="rollTown"${canRoll && !busy ? "" : " disabled"}>`
    + `<i class="fa-solid fa-dice" inert></i> ${esc(t(busy ? "Towns.Rolling" : "Towns.Roll"))}</button></div>`
    + (canRoll ? "" : `<p class="tgt-hint">${esc(t("Towns.GmOnly"))}</p>`)
    + `<details class="tgt-town-picks"${picks.biome || picks.people || picks.seed ? " open" : ""}><summary>${esc(t("Towns.Options"))}</summary>`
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
    + `</details>`;
  if (results.length) {
    html += `<h3>${esc(t("Towns.Made"))}</h3><ul class="tgt-town-results">`
      + results.map(r => `<li><button type="button" class="tgt-link" data-action="openDoc" data-uuid="${esc(r.journal)}">${esc(r.name)}</button>`
        + ` <span class="tgt-hint">${esc(t("Towns.SeedShort", {seed: r.seed}))}${r.existing ? ` -- ${esc(t("Towns.AlreadyThere"))}` : ""}</span>`
        + (r.shops.some(s => s.uuid) ? `<ul>${r.shops.filter(s => s.uuid).map(s => `<li><button type="button" class="tgt-link" data-action="openDoc" data-uuid="${esc(s.uuid)}">${esc(s.name)}</button></li>`).join("")}</ul>` : "")
        + `</li>`).join("")
      + `</ul>`;
  }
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
