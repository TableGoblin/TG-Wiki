// The Languages tab of the settings window (owner 2026-12-28, the language mapping tool): the GM maps each language of the installed
// game system -- read live from the system (CONFIG), the module ships no list of setting language names -- to one of Table Goblin's own
// languages. A `| <language>` chat tag then posts in the language picked. Kept in the world's `config` setting (languages.map:
// {system slug: translator id}); a language left on Default keeps its automatic match (the same id or a typed name), if any.
//
// The list of our languages, what each pairs best with and the disclaimer come from the translator service (GET /languages).

import {registerToolDefaults} from "../settings/config.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {buildTable, cleanLanguageMap, resolve} from "./lang-core.mjs";
import {cachedLanguages, languagesDisclaimer, loadLanguages, systemLanguages} from "./lang-chat.mjs";

export const LANGUAGES_TOOL_ID = "languages";
const FIELD = "languages.map.";

registerToolDefaults(LANGUAGES_TOOL_ID, {map: {}}, value => ({map: cleanLanguageMap(value?.map)}));

/** The tab's markup. vm: {system: {slug: label}, service: [{id, name, setting, description}], map, disclaimer, canSave}. Pure. */
export function renderLanguagesTab(vm, tr = t) {
  const service = Array.isArray(vm.service) ? vm.service : [];
  const intro = `<p class="tgt-lede">${esc(tr("Lang.Map.Intro"))}</p>`;
  const note = vm.disclaimer ? `<p class="tgt-hint tgt-lang-disclaimer">${esc(vm.disclaimer)}</p>` : "";
  if (!service.length) return intro + `<p class="tgt-hint">${esc(tr(vm.loading ? "Lang.Map.Loading" : "Lang.Map.Unreachable"))}</p>` + note;
  const map = cleanLanguageMap(vm.map);
  const auto = buildTable(service, vm.system ?? {}, {});
  const names = new Map(service.map(r => [r.id, r.name]));
  const settings = [...new Set(service.map(r => r.setting || ""))];
  const options = picked => settings.map(setting => {
    const rows = service.filter(r => (r.setting || "") === setting).sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map(r => `<option value="${esc(r.id)}"${r.id === picked ? " selected" : ""} title="${esc(`${r.setting}: ${r.description ?? ""}`)}">`
        + `${esc(r.name)}</option>`).join("");
    return setting ? `<optgroup label="${esc(setting)}">${rows}</optgroup>` : rows;
  }).join("");
  const slugs = Object.keys(vm.system ?? {}).filter(slug => slug !== "common")
    .sort((a, b) => String(vm.system[a]).localeCompare(String(vm.system[b])));
  const body = slugs.map(slug => {
    const label = vm.system[slug] || slug;
    const found = resolve(auto, slug);
    const fallback = found && names.has(found) ? tr("Lang.Map.DefaultIs", {language: names.get(found)}) : tr("Lang.Map.DefaultNone");
    const picked = map[slug] && names.has(map[slug]) ? map[slug] : "";
    return `<tr><th scope="row">${esc(label)}</th><td><select name="${esc(FIELD + slug)}"${vm.canSave ? "" : " disabled"}>`
      + `<option value=""${picked ? "" : " selected"}>${esc(fallback)}</option>${options(picked)}</select></td></tr>`;
  }).join("");
  const pairs = service.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.setting)}: ${esc(r.description ?? "")}</td></tr>`).join("");
  return intro
    + `<table class="tgt-table tgt-lang-map"><thead><tr><th>${esc(tr("Lang.Map.System"))}</th><th>${esc(tr("Lang.Map.Ours"))}</th></tr></thead>`
    + `<tbody>${body || `<tr><td colspan="2">${esc(tr("Lang.Map.NoSystem"))}</td></tr>`}</tbody></table>`
    + `<details class="tgt-lang-pairs"><summary>${esc(tr("Lang.Map.Pairs"))}</summary>`
    + `<table class="tgt-table"><thead><tr><th>${esc(tr("Lang.Map.Language"))}</th><th>${esc(tr("Lang.Map.PairsWith"))}</th></tr></thead>`
    + `<tbody>${pairs}</tbody></table></details>`
    + note;
}

/** The tab's form values -> config.languages.map (a Default pick removes the entry). Pure. */
export function readLanguagesTab(form, config) {
  const map = {...cleanLanguageMap(config?.[LANGUAGES_TOOL_ID]?.map)};
  let any = false;
  for (const [name, value] of Object.entries(form ?? {})) {
    if (!name.startsWith(FIELD)) continue;
    any = true;
    const slug = name.slice(FIELD.length);
    if (value) map[slug] = String(value);
    else delete map[slug];
  }
  if (any) config[LANGUAGES_TOOL_ID] = {...(config[LANGUAGES_TOOL_ID] ?? {}), map};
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
    return renderLanguagesTab({system: systemLanguages(), service: tabData.service, map: config?.[LANGUAGES_TOOL_ID]?.map,
      disclaimer: tabData.disclaimer, loading: tabData.loading, canSave: !!ctx?.canSave});
  },
  readTab(form, config) {
    readLanguagesTab(form, config);
  },
};
