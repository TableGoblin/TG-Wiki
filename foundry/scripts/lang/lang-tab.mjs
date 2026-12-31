// The Languages tab of the settings window (owner 2026-12-28): Table Goblin's own languages, by our names, each with what it pairs best
// with, and an alias box per language where the GM types the names their game uses for it (goblin, tengu). A chat tag then takes our
// name or any alias. Kept in the world's `config` setting (languages.aliases: {service id: [alias, ...]}). An alias belongs to one
// language: one another language already has (or another of our names, or Common) is not saved, and the GM is told which.
//
// The game system's own languages are read live (CONFIG; the module ships no list of setting language names) only to list the ones
// that aren't an alias yet. Owner 2026-12-31 -- quick links: each of those has a "Link to..." menu of our languages; picking one adds
// that language's name as an alias of ours and saves the tab at once (the same save as the alias boxes; an alias still belongs to one
// language). The list of our languages, what each pairs best with and the disclaimer come from the translator
// service (GET /languages).

import {services} from "../services.mjs";
import {registerToolDefaults} from "../settings/config.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {ALIAS_MAX, aliasClash, buildTable, cleanAliases, norm, resolve, splitAliases} from "./lang-core.mjs";
import {cachedLanguages, languagesDisclaimer, loadLanguages, systemLanguages} from "./lang-chat.mjs";

export const LANGUAGES_TOOL_ID = "languages";
const FIELD = "languages.aliases.";
const LINK_FIELD = "languages.link.";         // a quick link: the system language's name -> the service id picked
const HINT_LEN = 70;

registerToolDefaults(LANGUAGES_TOOL_ID, {aliases: {}}, value => ({aliases: cleanAliases(value?.aliases)}));

function sorted(service) {
  return service.slice().sort((a, b) => String(a.setting).localeCompare(String(b.setting)) || String(a.name).localeCompare(String(b.name)));
}

/** The game system's languages a tag can't use yet: not Common, and not our name or a GM alias. [label]. Pure. */
export function unaliased(system, service, aliases) {
  const table = buildTable(service, {}, aliases);
  return Object.entries(system ?? {}).filter(([slug, label]) => norm(slug) !== "common"
    && !resolve(table, slug, {typed: true}) && !resolve(table, label, {typed: true}))
    .map(([slug, label]) => String(label || slug)).sort((a, b) => a.localeCompare(b));
}

/**
 * A quick link: `name` (a system language's label, as unaliased() lists it) becomes an alias of our language `id`. Returns
 * {aliases, clash}: aliases = the new {service id: [alias, ...]} (unchanged when it can't be added); clash = {alias, owner} when the
 * name is already another language's alias or name (or Common), {alias, full: true} when `id` already has ALIAS_MAX aliases, else
 * null. A name `id` already has changes nothing. Pure.
 */
export function quickLink(aliases, id, name, service = []) {
  const before = cleanAliases(aliases);
  const alias = String(name ?? "").replace(/\s+/g, " ").trim();
  const known = (service ?? []).some(r => String(r?.id) === String(id));
  if (!alias || !known) return {aliases: before, clash: null};
  const have = before[id] ?? [];
  if (have.some(a => norm(a) === norm(alias))) return {aliases: before, clash: null};
  const clash = aliasClash(String(id), [alias], before, service);
  if (clash) return {aliases: before, clash};
  if (have.length >= ALIAS_MAX) return {aliases: before, clash: {alias, full: true}};
  return {aliases: cleanAliases({...before, [id]: [...have, alias]}), clash: null};
}

/** One quick-link menu entry's text: our name, its setting, and a short "pairs best with" hint. Pure. */
export function linkOptionText(row) {
  const hint = String(row?.description ?? "").replace(/\s+/g, " ").trim();
  const short = hint.length > HINT_LEN ? hint.slice(0, HINT_LEN - 3).trimEnd() + "..." : hint;
  const setting = row?.setting ? ` (${row.setting})` : "";
  return `${row?.name ?? row?.id ?? ""}${setting}${short ? `: ${short}` : ""}`;
}

/** The tab's markup. vm: {system: {slug: label}, service: [{id, name, setting, description}], aliases, disclaimer, canSave}. Pure. */
export function renderLanguagesTab(vm, tr = t) {
  const service = Array.isArray(vm.service) ? vm.service : [];
  const intro = `<p class="tgt-lede">${esc(tr("Lang.Map.Intro"))}</p>`;
  const note = vm.disclaimer ? `<p class="tgt-hint tgt-lang-disclaimer">${esc(vm.disclaimer)}</p>` : "";
  if (!service.length) return intro + `<p class="tgt-hint">${esc(tr(vm.loading ? "Lang.Map.Loading" : "Lang.Map.Unreachable"))}</p>` + note;
  const aliases = cleanAliases(vm.aliases);
  const rows = sorted(service).map(r => `<tr><th scope="row">${esc(r.name)}</th>`
    + `<td><span class="tgt-lang-setting">${esc(r.setting)}</span> ${esc(r.description ?? "")}</td>`
    + `<td><input type="text" name="${esc(FIELD + r.id)}" value="${esc((aliases[r.id] ?? []).join(", "))}" maxlength="400"`
    + ` placeholder="${esc(tr("Lang.Map.AliasPlaceholder"))}" aria-label="${esc(tr("Lang.Map.AliasesFor", {language: r.name}))}"`
    + `${vm.canSave ? "" : " disabled"}></td></tr>`).join("");
  const missing = unaliased(vm.system, service, aliases);
  const options = `<option value="">${esc(tr("Lang.Map.LinkTo"))}</option>`
    + sorted(service).map(r => `<option value="${esc(r.id)}">${esc(linkOptionText(r))}</option>`).join("");
  const links = missing.map(name => `<li><span class="tgt-lang-sysname">${esc(name)}</span> `
    + `<select name="${esc(LINK_FIELD + name)}" data-tgt-submit aria-label="${esc(tr("Lang.Map.LinkFor", {language: name}))}"`
    + `${vm.canSave ? "" : " disabled"}>${options}</select></li>`).join("");
  const remind = missing.length ? `<div class="tgt-lang-unaliased"><p class="tgt-hint">${esc(tr("Lang.Map.Unaliased"))}</p>`
    + `<ul class="tgt-lang-links">${links}</ul></div>` : "";
  return intro
    + `<table class="tgt-table tgt-lang-map"><thead><tr><th>${esc(tr("Lang.Map.Language"))}</th><th>${esc(tr("Lang.Map.PairsWith"))}</th>`
    + `<th>${esc(tr("Lang.Map.Aliases"))}</th></tr></thead><tbody>${rows}</tbody></table>`
    + remind + note;
}

/**
 * The tab's form values -> config.languages.aliases. A box that didn't change keeps its aliases first, so a language that already had
 * an alias keeps it against a newcomer; an alias that clashes (another language has it, it is another of our names, or Common) is
 * dropped. Returns [{alias, owner, language}] for what was dropped. Pure (`service` = the translator's list, for the names).
 */
export function readLanguagesTab(form, config, service = []) {
  const before = cleanAliases(config?.[LANGUAGES_TOOL_ID]?.aliases);
  const names = new Map((service ?? []).map(r => [String(r.id), String(r.name)]));
  const wanted = {};
  const links = [];
  for (const [name, value] of Object.entries(form ?? {})) {
    if (name.startsWith(FIELD)) wanted[name.slice(FIELD.length)] = splitAliases(value);
    else if (name.startsWith(LINK_FIELD) && value) links.push([String(value), name.slice(LINK_FIELD.length)]);
  }
  if (!Object.keys(wanted).length && !links.length) return [];
  const same = id => JSON.stringify(wanted[id]) === JSON.stringify(before[id] ?? []);
  const order = Object.keys(wanted).sort((a, b) => Number(!same(a)) - Number(!same(b)));
  const next = {...before};
  for (const id of Object.keys(wanted)) delete next[id];
  const dropped = [];
  for (const id of order) {
    const keep = [];
    for (const alias of wanted[id]) {
      const clash = aliasClash(id, [alias], next, service);
      if (clash) dropped.push({...clash, language: names.get(id) ?? id});
      else if (keep.length < 10) keep.push(alias);
    }
    if (keep.length) next[id] = keep;
  }
  let linked = next;
  for (const [id, sysName] of links) {                    // the quick links, after the boxes: each adds one alias, or says why not
    const out = quickLink(linked, id, sysName, service);
    if (out.clash) dropped.push({...out.clash, language: names.get(id) ?? id});
    linked = out.aliases;
  }
  const ordered = Object.fromEntries(Object.keys(linked).sort().map(id => [id, linked[id]]));
  config[LANGUAGES_TOOL_ID] = {...(config[LANGUAGES_TOOL_ID] ?? {}), aliases: cleanAliases(ordered)};
  return dropped;
}

let tabData = {service: [], disclaimer: ""};

export const LANGUAGES_TOOL = {
  id: LANGUAGES_TOOL_ID,
  label: "Lang.Map.Title",
  icon: "fa-solid fa-language",
  notice: true,                // a settings tab only: no window, button, launcher entry or permissions row (saving needs settings rights)
  async prepareTab() {
    // Never hold the window up for the network: the first open asks the service and draws the tab again once it answers.
    const have = cachedLanguages();
    if (!have) {
      loadLanguages().then(list => {
        if (list) globalThis.foundry?.applications?.instances?.get?.("tgt-settings")?.render?.();
      }).catch(() => {});
    }
    tabData = {service: have ?? [], disclaimer: languagesDisclaimer(), loading: !have};
  },
  renderTab(config, ctx) {
    return renderLanguagesTab({system: systemLanguages(), service: tabData.service, aliases: config?.[LANGUAGES_TOOL_ID]?.aliases,
      disclaimer: tabData.disclaimer, loading: tabData.loading, canSave: !!ctx?.canSave});
  },
  readTab(form, config) {
    for (const d of readLanguagesTab(form, config, cachedLanguages() ?? tabData.service)) services.notify("warn", d.full ? "Lang.Map.LinkFull" : "Lang.Map.Clash", d);
  },
};
