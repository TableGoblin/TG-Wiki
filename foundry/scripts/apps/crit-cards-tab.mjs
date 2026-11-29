// The Crit cards tab in the settings window, and the tool's registry entry. Pure. The tool has no window of its own: it works in chat
// (the automatic draw on a qualifying attack roll, and the "Draw a card" button for the roles the Permissions tab allows).

import {registerToolDefaults} from "../settings/config.mjs";
import {APPLY_MODES, DEFAULTS, GENRES, POST_MODES, RULES, TOOL_ID, normalizeCritConfig} from "../crit/crit-rules.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

registerToolDefaults(TOOL_ID, DEFAULTS, normalizeCritConfig);

const RULE_KEYS = {off: "Crit.RuleOff", nat: "Crit.RuleNat", all: "Crit.RuleAll"};
const GENRE_KEYS = {auto: "Crit.GenreAuto", fantasy: "Crit.GenreFantasy", scifi: "Crit.GenreScifi"};
const POST_KEYS = {public: "Crit.PostPublic", roller: "Crit.PostRoller", gm: "Crit.PostGm"};
const APPLY_KEYS = {auto: "Crit.ApplyAuto", confirm: "Crit.ApplyConfirm", off: "Crit.ApplyOff"};

function select(name, value, list, keys, disabled) {
  const opts = list.map(v => `<option value="${v}"${String(v) === String(value) ? " selected" : ""}>${esc(t(keys[v]))}</option>`).join("");
  return `<select name="${name}"${disabled ? " disabled" : ""}>${opts}</select>`;
}

function group(label, control, hint = "") {
  return `<div class="form-group"><label>${esc(t(label))}</label>${control}${hint ? `<p class="hint">${esc(t(hint))}</p>` : ""}</div>`;
}

/** Two settings side by side, half the width each (owner 2026-11-29); one column only when the window is very narrow. */
function pair(a, b, hint = "") {
  return `<div class="tgt-pair"><div class="tgt-pair-cell">${a}</div><div class="tgt-pair-cell">${b}</div></div>`
    + (hint ? `<p class="hint tgt-pair-hint">${esc(t(hint))}</p>` : "");
}

function stacked(label, control, hint = "") {
  return `<label class="tgt-stack-label">${esc(t(label))}</label>${control}${hint ? `<p class="hint">${esc(t(hint))}</p>` : ""}`;
}

export const CRIT_CARDS_TOOL = {
  id: TOOL_ID,
  label: "Crit.Title",
  icon: "fa-solid fa-diamond",
  systems: ["pf2e", "sf2e"],
  renderTab(config, ctx) {
    const c = normalizeCritConfig(config[TOOL_ID]);
    const off = !ctx.canSave;
    const box = (name, on, label) => `<label class="tgt-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}${off ? " disabled" : ""}> ${esc(t(label))}</label>`;
    const draws = {1: "Crit.Draws1", 2: "Crit.Draws2", 3: "Crit.Draws3"};
    return `<p class="tgt-lede">${esc(t("Crit.TabIntro"))}</p>`
      + pair(`${box(`${TOOL_ID}.enabled`, c.enabled, "Crit.Enabled")}<p class="hint">${esc(t("Crit.EnabledHint"))}</p>`,
        `${box(`${TOOL_ID}.manual`, c.manual, "Crit.Manual")}<p class="hint">${esc(t("Crit.ManualHint"))}</p>`)
      + pair(stacked("Crit.Players", select(`${TOOL_ID}.players`, c.players, RULES, RULE_KEYS, off)),
        stacked("Crit.Creatures", select(`${TOOL_ID}.creatures`, c.creatures, RULES, RULE_KEYS, off)), "Crit.RulesHint")
      + pair(stacked("Crit.Draws", select(`${TOOL_ID}.draws`, c.draws, [1, 2, 3], draws, off), "Crit.DrawsHint"),
        stacked("Crit.Genre", select(`${TOOL_ID}.genre`, c.genre, GENRES, GENRE_KEYS, off), "Crit.GenreHint"))
      + group("Crit.Post", select(`${TOOL_ID}.post`, c.post, POST_MODES, POST_KEYS, off), "Crit.PostHint")
      + group("Crit.Apply", select(`${TOOL_ID}.apply`, c.apply, APPLY_MODES, APPLY_KEYS, off), "Crit.ApplyHint")
      + `<p class="tgt-hint">${esc(t("Crit.DamageHint"))}</p>`;
  },
  readTab(form, config) {
    const has = k => form[`${TOOL_ID}.${k}`] !== undefined;
    const next = {...(config[TOOL_ID] ?? {})};
    if (has("enabled")) next.enabled = !!form[`${TOOL_ID}.enabled`];
    if (has("manual")) next.manual = !!form[`${TOOL_ID}.manual`];
    for (const k of ["players", "creatures", "genre", "post", "apply"]) if (has(k)) next[k] = form[`${TOOL_ID}.${k}`];
    if (has("draws")) next.draws = Number(form[`${TOOL_ID}.draws`]);
    config[TOOL_ID] = normalizeCritConfig(next);
  },
};
