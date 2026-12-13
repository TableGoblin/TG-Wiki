// The Creature tokens tab in the settings window and the tool's registry entry (0.6.0). Options: give placed creatures the art
// automatically (off by default), also update their world actors, and the folder the images are saved in (a folder picker); plus
// the one-click "Apply Table Goblin tokens" pass. The tool's window is the token gallery (tokens-gallery.mjs).

import {registerToolDefaults} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {applyWorld, tokenData} from "../tokens/token-art.mjs";
import {DEFAULT_FOLDER, TOKENS_DEFAULTS, TOKENS_ID, normalizeFolder, normalizeTokensConfig} from "../tokens/token-rules.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

registerToolDefaults(TOKENS_ID, TOKENS_DEFAULTS, normalizeTokensConfig);

function box(name, on, label, off) {
  return `<label class="tgt-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}${off ? " disabled" : ""}> ${esc(t(label))}</label>`;
}

function cell(html, hint = "") {
  return `<div class="tgt-pair-cell">${html}${hint ? `<p class="hint">${esc(t(hint))}</p>` : ""}</div>`;
}

let tokenCount = null;          // null: not checked yet; a number once the data loaded; 0: not reachable

/** Open Foundry's folder picker (user Data) and put the chosen folder into the tab's field. */
function pickFolder(target) {
  const input = target.closest(".tgt-tokens-folder")?.querySelector(`input[name="${TOKENS_ID}.folder"]`);
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!input || !FP) return;
  const fp = new FP({
    type: "folder",
    activeSource: "data",
    source: "data",
    current: normalizeFolder(input.value),
    callback: path => { input.value = normalizeFolder(path); },
  });
  fp.render?.({force: true}) ?? fp.browse?.();
}

export const TOKENS_TOOL = {
  id: TOKENS_ID,
  label: "Tokens.Title",
  icon: "fa-solid fa-chess-pawn",
  systems: ["pf2e", "sf2e"],
  async prepareTab(ctx) {
    if (!ctx.system) return;
    const idx = await tokenData();
    tokenCount = idx ? idx.tokens.length : 0;
  },
  renderTab(config, ctx) {
    const c = normalizeTokensConfig(config[TOKENS_ID]);
    const off = !ctx.canSave;
    const folder = `<div class="tgt-tokens-folder"><label class="tgt-stack-label">${esc(t("Tokens.Folder"))}</label>`
      + `<div class="tgt-row"><input type="text" name="${TOKENS_ID}.folder" value="${esc(c.folder)}" placeholder="${DEFAULT_FOLDER}"${off ? " disabled" : ""}>`
      + `<button type="button" data-action="toolAction" data-tool="${TOKENS_ID}" data-tool-action="pickFolder"${off ? " disabled" : ""}`
      + ` title="${esc(t("Tokens.Browse"))}"><i class="fa-solid fa-folder-open" inert></i></button></div></div>`;
    return `<p class="tgt-lede">${esc(t("Tokens.TabIntro"))}</p>`
      + (tokenCount === 0 ? `<p class="tgt-hint tgt-warn">${esc(t("Tokens.Unavailable"))}</p>`
        : tokenCount ? `<p class="tgt-hint">${esc(t("Tokens.Count", {count: tokenCount}))}</p>` : "")
      + `<div class="tgt-pair">${cell(box(`${TOKENS_ID}.auto`, c.auto, "Tokens.Auto", off), "Tokens.AutoHint")}`
      + `${cell(box(`${TOKENS_ID}.actor`, c.actor, "Tokens.Actor", off), "Tokens.ActorHint")}</div>`
      + `<div class="tgt-pair">${cell(folder, "Tokens.FolderHint")}`
      + `${cell(`<button type="button" data-action="toolAction" data-tool="${TOKENS_ID}" data-tool-action="applyWorld"${services.isGM() ? "" : " disabled"}>`
        + `<i class="fa-solid fa-wand-magic-sparkles" inert></i> ${esc(t("Tokens.Apply"))}</button>`, "Tokens.ApplyHint")}</div>`
      + `<p class="tgt-hint">${esc(t("Tokens.DefaultHint"))}</p>`;
  },
  readTab(form, config) {
    const has = k => form[`${TOKENS_ID}.${k}`] !== undefined;
    const next = {...(config[TOKENS_ID] ?? {})};
    for (const k of ["auto", "actor"]) if (has(k)) next[k] = !!form[`${TOKENS_ID}.${k}`];
    if (has("folder")) next.folder = form[`${TOKENS_ID}.folder`];
    config[TOKENS_ID] = normalizeTokensConfig(next);
  },
  /** The tab's buttons (the settings window's toolAction). */
  async onAction(action, target) {
    if (action === "pickFolder") return pickFolder(target);
    if (action === "applyWorld") return applyWorld();
    return null;
  },
};

/** Test helper. */
export function _resetTokensTab() {
  tokenCount = null;
}
