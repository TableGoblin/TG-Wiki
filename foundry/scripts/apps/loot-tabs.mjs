// The Monster parts and Pocket trinkets tabs in the settings window, and the tools' registry entries. Neither tool has a window: they
// work from the Combat Tracker (a per-encounter toggle for GMs) and these tabs; the scene-control group and the launcher open the tab.

import {registerToolDefaults} from "../settings/config.mjs";
import {partsData} from "../loot/loot-drops.mjs";
import {NOTE_MODES, PARTS_DEFAULTS, PARTS_ID, PART_MODES, TRINKETS_DEFAULTS, TRINKETS_ID, normalizePartsConfig,
  normalizeTrinketsConfig} from "../loot/loot-rules.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

registerToolDefaults(PARTS_ID, PARTS_DEFAULTS, normalizePartsConfig);
registerToolDefaults(TRINKETS_ID, TRINKETS_DEFAULTS, normalizeTrinketsConfig);

const NOTE_KEYS = {gm: "Loot.NoteGm", public: "Loot.NotePublic", off: "Loot.NoteOff"};
const MODE_KEYS = {all: "Parts.ModeAll", one: "Parts.ModeOne"};

function select(name, value, list, keys, off) {
  return `<select name="${name}"${off ? " disabled" : ""}>`
    + list.map(v => `<option value="${v}"${String(v) === String(value) ? " selected" : ""}>${esc(t(keys[v]))}</option>`).join("")
    + `</select>`;
}

function box(name, on, label, off) {
  return `<label class="tgt-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}${off ? " disabled" : ""}> ${esc(t(label))}</label>`;
}

function cell(html, hint = "") {
  return `<div class="tgt-pair-cell">${html}${hint ? `<p class="hint">${esc(t(hint))}</p>` : ""}</div>`;
}

function stacked(label, control) {
  return `<label class="tgt-stack-label">${esc(t(label))}</label>${control}`;
}

let partsAvailable = null;          // null: not checked yet; true / false for the world's system

export const MONSTER_PARTS_TOOL = {
  id: PARTS_ID,
  label: "Parts.Title",
  icon: "fa-solid fa-bone",
  systems: ["pf2e", "sf2e"],
  async prepareTab(ctx) {
    if (!ctx.system) return;
    partsAvailable = !!(await partsData(ctx.system));
  },
  renderTab(config, ctx) {
    const c = normalizePartsConfig(config[PARTS_ID]);
    const off = !ctx.canSave;
    return `<p class="tgt-lede">${esc(t("Parts.TabIntro"))}</p>`
      + (partsAvailable === false ? `<p class="tgt-hint tgt-warn">${esc(t("Parts.Unavailable"))}</p>` : "")
      + `<div class="tgt-pair">${cell(box(`${PARTS_ID}.enabled`, c.enabled, "Parts.Enabled", off), "Loot.EnabledHint")}`
      + `${cell(box(`${PARTS_ID}.newEncounters`, c.newEncounters, "Loot.NewEncounters", off), "Loot.NewEncountersHint")}</div>`
      + `<div class="tgt-pair">${cell(stacked("Parts.Mode", select(`${PARTS_ID}.mode`, c.mode, PART_MODES, MODE_KEYS, off)), "Parts.ModeHint")}`
      + `${cell(stacked("Loot.Note", select(`${PARTS_ID}.note`, c.note, NOTE_MODES, NOTE_KEYS, off)), "Loot.NoteHint")}</div>`
      + `<p class="tgt-hint">${esc(t("Parts.RuleHint"))}</p>`
      + `<p class="tgt-hint">${esc(t("Loot.ItemsHint"))}</p>`;
  },
  readTab(form, config) {
    const has = k => form[`${PARTS_ID}.${k}`] !== undefined;
    const next = {...(config[PARTS_ID] ?? {})};
    for (const k of ["enabled", "newEncounters"]) if (has(k)) next[k] = !!form[`${PARTS_ID}.${k}`];
    for (const k of ["mode", "note"]) if (has(k)) next[k] = form[`${PARTS_ID}.${k}`];
    config[PARTS_ID] = normalizePartsConfig(next);
  },
};

export const TRINKETS_TOOL = {
  id: TRINKETS_ID,
  label: "Trinkets.Title",
  icon: "fa-solid fa-coins",
  systems: ["pf2e", "sf2e"],
  renderTab(config, ctx) {
    const c = normalizeTrinketsConfig(config[TRINKETS_ID]);
    const off = !ctx.canSave;
    const chance = `<input type="number" name="${TRINKETS_ID}.chance" value="${c.chance}" min="0" max="100" step="1"${off ? " disabled" : ""}>`;
    return `<p class="tgt-lede">${esc(t("Trinkets.TabIntro"))}</p>`
      + `<div class="tgt-pair">${cell(box(`${TRINKETS_ID}.enabled`, c.enabled, "Trinkets.Enabled", off), "Loot.EnabledHint")}`
      + `${cell(box(`${TRINKETS_ID}.newEncounters`, c.newEncounters, "Loot.NewEncounters", off), "Loot.NewEncountersHint")}</div>`
      + `<div class="tgt-pair">${cell(stacked("Trinkets.Chance", chance), "Trinkets.ChanceHint")}`
      + `${cell(stacked("Loot.Note", select(`${TRINKETS_ID}.note`, c.note, NOTE_MODES, NOTE_KEYS, off)), "Loot.NoteHint")}</div>`
      + `<div class="tgt-pair">${cell(box(`${TRINKETS_ID}.silly`, c.silly, "Trinkets.Silly", off), "Trinkets.SillyHint")}`
      + `${cell(box(`${TRINKETS_ID}.hooks`, c.hooks, "Trinkets.Hooks", off), "Trinkets.HooksHint")}</div>`
      + `<p class="tgt-hint">${esc(t("Trinkets.RuleHint"))}</p>`
      + `<p class="tgt-hint">${esc(t("Loot.ItemsHint"))}</p>`;
  },
  readTab(form, config) {
    const has = k => form[`${TRINKETS_ID}.${k}`] !== undefined;
    const next = {...(config[TRINKETS_ID] ?? {})};
    for (const k of ["enabled", "newEncounters", "silly", "hooks"]) if (has(k)) next[k] = !!form[`${TRINKETS_ID}.${k}`];
    if (has("note")) next.note = form[`${TRINKETS_ID}.note`];
    if (has("chance")) next.chance = form[`${TRINKETS_ID}.chance`];
    config[TRINKETS_ID] = normalizeTrinketsConfig(next);
  },
};

/** Test helper. */
export function _resetLootTabs() {
  partsAvailable = null;
}
