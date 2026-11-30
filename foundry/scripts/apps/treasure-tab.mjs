// The Treasure tab in the settings window (the window's defaults: encounters per level, uncommon / rare items, the chat note when a
// list is given), and the tool's registry entry (minus `open`, which main.mjs adds).

import {registerToolDefaults} from "../settings/config.mjs";
import {DEFAULTS, MAX_ENCOUNTERS, NOTE_MODES, TOOL_ID, normalizeTreasureConfig} from "../treasure/treasure-model.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

registerToolDefaults(TOOL_ID, DEFAULTS, normalizeTreasureConfig);

const NOTE_KEYS = {gm: "Treasure.NoteGm", public: "Treasure.NotePublic", off: "Treasure.NoteOff"};

export const TREASURE_TOOL = {
  id: TOOL_ID,
  label: "Treasure.Title",
  icon: "fa-solid fa-gem",
  systems: ["pf2e", "sf2e"],
  renderTab(config, ctx) {
    const c = normalizeTreasureConfig(config[TOOL_ID]);
    const off = ctx.canSave ? "" : " disabled";
    const box = (k, label) => `<label class="tgt-check"><input type="checkbox" name="${TOOL_ID}.${k}"${c[k] ? " checked" : ""}${off}> ${esc(t(label))}</label>`;
    const note = `<select name="${TOOL_ID}.note"${off}>`
      + NOTE_MODES.map(m => `<option value="${m}"${m === c.note ? " selected" : ""}>${esc(t(NOTE_KEYS[m]))}</option>`).join("") + `</select>`;
    return `<p class="tgt-lede">${esc(t("Treasure.TabIntro"))}</p>`
      + `<div class="tgt-pair"><div class="tgt-pair-cell"><label class="tgt-stack-label">${esc(t("Treasure.DefaultEncounters"))}</label>`
      + `<input type="number" name="${TOOL_ID}.encounters" value="${c.encounters}" min="1" max="${MAX_ENCOUNTERS}" step="1"${off}>`
      + `<p class="hint">${esc(t("Treasure.DefaultEncountersHint"))}</p></div>`
      + `<div class="tgt-pair-cell"><label class="tgt-stack-label">${esc(t("Treasure.Note"))}</label>${note}`
      + `<p class="hint">${esc(t("Treasure.NoteHint"))}</p></div></div>`
      + `<div class="tgt-pair"><div class="tgt-pair-cell">${box("uncommon", "Treasure.Uncommon")}</div>`
      + `<div class="tgt-pair-cell">${box("rare", "Treasure.Rare")}</div></div>`
      + `<p class="hint tgt-pair-hint">${esc(t("Treasure.RarityHint"))}</p>`
      + `<p class="tgt-hint">${esc(t("Treasure.TabAccessHint"))}</p>`
      + `<div class="tgt-buttons"><button type="button" data-action="openTool" data-tool="${TOOL_ID}"><i class="fa-solid fa-gem" inert></i> ${esc(t("Treasure.Open"))}</button></div>`;
  },
  readTab(form, config) {
    const has = k => form[`${TOOL_ID}.${k}`] !== undefined;
    const next = {...(config[TOOL_ID] ?? {})};
    for (const k of ["uncommon", "rare"]) if (has(k)) next[k] = !!form[`${TOOL_ID}.${k}`];
    if (has("encounters")) next.encounters = form[`${TOOL_ID}.encounters`];
    if (has("note")) next.note = form[`${TOOL_ID}.note`];
    config[TOOL_ID] = normalizeTreasureConfig(next);
  },
};
