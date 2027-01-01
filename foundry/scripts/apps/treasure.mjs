// The Treasure Planner window (0.5.0): the site's Treasure planner inside Foundry. Party level, players (both from the world's party
// by default), encounters, uncommon / rare; Roll treasure gives the level's treasure from GM Core's Party Treasure by Level split
// across the encounters; 🎲 rolls one item again; the plan and each list can be renamed. The plan is the world's (one per party
// level, like the bot's treasure plans): each list can be given -- its items from the system's compendium and its coin onto a
// character, the party actor or a new loot actor -- or just marked given. Copy as text, Download for Table Goblin and Load a plan
// read and write the site's / bot's plan file. Only a GM client changes anything; other roles the Permissions tab lets in can look.

import {footerHTML} from "../foundry/docs.mjs";
import {canAccess} from "../settings/config.mjs";
import {services} from "../services.mjs";
import {itemUuids} from "../towns/town-writer.mjs";
import {
  TOOL_ID, budget, gp, normalizeInputs, planFromFile, planText, planToFile, planTotals, rerollItem, resizeParty, resplitPlan, rollPlan,
} from "../treasure/treasure-model.mjs";
import {
  NEW_LOOT, allPlans, getPlan, giveList, loadTreasureData, markList, partyDefaults, recipients, removePlan, savePlan,
  treasureConfig,
} from "../treasure/treasure-state.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

const {ApplicationV2} = foundry.applications.api;
const VIEW = "treasure";
const APP_ID = "tgt-treasure";

/** Ask a GM to confirm (Foundry's DialogV2); no dialog class (the harness) = yes. */
async function confirm(title, text) {
  const D = foundry.applications?.api?.DialogV2;
  if (!D?.confirm) return true;
  try {
    return !!(await D.confirm({window: {title}, content: `<p>${esc(text)}</p>`, rejectClose: false}));
  } catch {
    return false;
  }
}

/** The labels plan text uses, localized. */
export function textLabels() {
  const keys = ["level", "players", "encounters", "encounter", "about", "given", "consumable", "permanent", "coin"];
  return Object.fromEntries(keys.map(k => [k, t(`Treasure.T.${k}`)]));
}

/** Roll a level's plan and store it (api.treasure.roll and the window's button). opts: {level, players, encounters, uncommon, rare}. */
export async function rollAndSavePlan(opts = {}, {rng} = {}) {
  if (!services.isGM()) {
    services.notify("warn", "Treasure.GmOnly");
    return null;
  }
  const cfg = treasureConfig();
  const party = partyDefaults();
  const inputs = normalizeInputs(opts, {...cfg, ...(party ?? {})});
  const {data} = await loadTreasureData();
  const plan = rollPlan(data, services.system, inputs, rng);
  if (!plan) return null;
  await savePlan(plan);
  return plan;
}

export class TGTreasure extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: APP_ID,
    classes: ["tgt-app", "tgt-treasure"],
    window: {title: "TGT.Treasure.Title", icon: "fa-solid fa-gem", resizable: true},
    position: {width: 640, height: "auto"},
    actions: {
      rollTreasure: TGTreasure.#onRoll,
      partyDefaults: TGTreasure.#onParty,
      reroll: TGTreasure.#onReroll,
      giveList: TGTreasure.#onGive,
      markGiven: TGTreasure.#onMark,
      markOpen: TGTreasure.#onMark,
      removePlan: TGTreasure.#onRemove,
      showLevel: TGTreasure.#onShowLevel,
      copyText: TGTreasure.#onCopy,
      downloadPlan: TGTreasure.#onDownload,
      loadPlan: TGTreasure.#onLoadClick,
      openDoc: TGTreasure.#onOpenDoc,
    },
  };

  inputs = null;
  data = null;
  keys = null;
  busy = false;
  message = "";
  /** Tests: the random source for rolls (default Math.random). */
  rng = undefined;

  _canRender(options) {
    if (!services.system) {
      services.notify("warn", "Errors.UnsupportedSystem");
      return false;
    }
    if (!canAccess(services.getConfig(), TOOL_ID, services.userRole())) {
      services.notify("warn", "Errors.NoToolAccess", {tool: t("Treasure.Title")});
      return false;
    }
    return super._canRender?.(options);
  }

  async _prepareContext() {
    if (!this.data) {
      const d = await loadTreasureData();
      this.data = d.data;
      this.keys = d.keys;
    }
    if (!this.inputs) {
      const saved = services.getViewState(VIEW) ?? {};
      const party = partyDefaults();
      this.inputs = normalizeInputs(saved.level ? saved : {}, {...treasureConfig(), ...(party ?? {})});
      this.fromParty = !saved.level && !!party;
    }
    const plan = getPlan(this.inputs.level);
    if (plan) {
      this.inputs.players = plan.players;
      this.inputs.encounters = plan.encounters.length;
    }
    const system = services.system;
    const linkable = plan ? plan.encounters.flatMap(e => e.items.filter(it => !it.estimate && it.idx >= 0).map(it => it.idx)) : [];
    const found = await itemUuids(this.keys, linkable, system);          // linked or not; the names show without links only when the service can't answer
    const uuids = plan ? plan.encounters.map(e => e.items.map(it => (it.estimate || it.idx < 0 ? null : found.get(it.idx) ?? null))) : [];
    return {inputs: this.inputs, plan, uuids, system, budget: budget(this.data, this.inputs.level, this.inputs.players),
      totals: planTotals(plan), canEdit: services.isGM(), busy: this.busy, message: this.message, party: partyDefaults(),
      levels: allPlans().map(p => ({level: p.level, name: p.name, given: p.encounters.filter(e => e.given).length, lists: p.encounters.length})),
      recipients: recipients()};
  }

  async _renderHTML(context) {
    return `<div class="tgt-treasure-body">${renderTreasure(context)}</div>` + footerHTML(t("Treasure.Credit"));
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;
    if (!el || el.dataset.tgtWired) return;
    el.dataset.tgtWired = "1";                 // the frame persists across renders: wire the change listener once
    el.addEventListener("change", ev => this.#onChange(ev));
  }

  async #saveInputs() {
    try {
      await services.setViewState(VIEW, {...this.inputs});
    } catch (err) {
      console.warn(err);
    }
  }

  async #onChange(ev) {
    const el = ev.target;
    const name = el?.name ?? "";
    try {
      if (name === "planFile") {
        const file = el.files?.[0];
        el.value = "";
        if (file) await this.loadFile(file);
        return;
      }
      if (name === "planName" || name === "listLabel") {
        if (!services.isGM()) return;
        const plan = getPlan(this.inputs.level);
        if (!plan) return;
        if (name === "planName") plan.name = el.value.replace(/\s+/g, " ").trim().slice(0, 80) || `Level ${plan.level} treasure`;
        else {
          const row = plan.encounters.find(e => e.id === el.dataset.list);
          if (!row || row.given) return;
          const i = plan.encounters.indexOf(row);
          row.label = el.value.replace(/\s+/g, " ").trim().slice(0, 60) || `Encounter ${i + 1}`;
        }
        await savePlan(plan);
        return;
      }
      if (!["level", "players", "encounters", "uncommon", "rare"].includes(name)) return;
      const next = {...this.inputs, [name]: el.type === "checkbox" ? el.checked : el.value};
      this.inputs = normalizeInputs(next);
      const plan = getPlan(this.inputs.level);
      if (plan && services.isGM() && (name === "players" || name === "encounters")) {
        if (name === "players") resizeParty(plan, this.data, this.inputs.players);
        else resplitPlan(plan, this.inputs.encounters);
        await savePlan(plan);
      }
      if (name === "level" && !plan) {
        const party = partyDefaults();
        this.inputs.players = party?.players ?? this.inputs.players;
        this.inputs.encounters = treasureConfig().encounters;
      }
      await this.#saveInputs();
      this.message = "";
    } catch (err) {
      console.error(err);
      services.notify("error", "Treasure.Failed", {error: err?.message ?? err});
    }
    await this.render();
  }

  /** Read a Table Goblin treasure file into this level's plan (asks before replacing one). */
  async loadFile(file) {
    if (!services.isGM()) return services.notify("warn", "Treasure.GmOnly");
    let plan;
    try {
      plan = planFromFile(JSON.parse(await file.text()), this.data, services.system);
    } catch (err) {
      this.message = t("Treasure.LoadFailed", {error: err?.message ?? err});
      return this.render();
    }
    const old = getPlan(plan.level);
    if (old && !(await confirm(t("Treasure.Title"), t("Treasure.ReplaceAsk", {level: plan.level, given: old.encounters.filter(e => e.given).length, lists: old.encounters.length})))) return null;
    await savePlan(plan);
    this.inputs = normalizeInputs({...this.inputs, level: plan.level, players: plan.players, encounters: plan.encounters.length});
    await this.#saveInputs();
    this.message = t("Treasure.Loaded", {name: plan.name});
    return this.render();
  }

  static async #run(fn) {
    if (this.busy) return;
    this.busy = true;
    try {
      await fn();
    } catch (err) {
      console.error(err);
      services.notify("error", "Treasure.Failed", {error: err?.message ?? err});
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  static async #onRoll() {
    await TGTreasure.#run.call(this, async () => {
      const old = getPlan(this.inputs.level);
      if (old && !(await confirm(t("Treasure.Title"), t("Treasure.ReplaceAsk", {level: old.level, given: old.encounters.filter(e => e.given).length, lists: old.encounters.length})))) return;
      const plan = rollPlan(this.data, services.system, this.inputs, this.rng);
      if (!plan) return;
      await savePlan(plan);
      await this.#saveInputs();
      this.message = "";
    });
  }

  static async #onParty() {
    const party = partyDefaults();
    if (!party) {
      this.message = t("Treasure.NoParty");
      return this.render();
    }
    this.inputs = normalizeInputs({...this.inputs, ...party});
    const plan = getPlan(this.inputs.level);
    if (plan && plan.players !== party.players && services.isGM()) {
      resizeParty(plan, this.data, party.players);
      await savePlan(plan);
    }
    await this.#saveInputs();
    this.message = "";
    return this.render();
  }

  static async #onReroll(event, target) {
    await TGTreasure.#run.call(this, async () => {
      if (!services.isGM()) return;
      const plan = getPlan(this.inputs.level);
      if (!plan) return;
      const li = plan.encounters.findIndex(e => e.id === target.dataset.list);
      if (rerollItem(plan, li, Number(target.dataset.item), this.data, services.system, this.inputs, this.rng)) await savePlan(plan);
    });
  }

  static async #onGive(event, target) {
    const id = target.dataset.list;
    const select = this.element?.querySelector(`select[data-recipient="${CSS.escape(id)}"]`);
    const to = select?.value || NEW_LOOT;
    await TGTreasure.#run.call(this, async () => {
      const out = await giveList(this.inputs.level, id, to);
      if (out) {
        services.notify("info", "Treasure.Given", {name: out.actor.name, count: out.items.length});
        if (out.manual.length) services.notify("info", "Treasure.ManualNote", {names: out.manual.join(", ")});
        if (to === NEW_LOOT) out.actor.sheet?.render?.(true);
      }
    });
  }

  static async #onMark(event, target) {
    await TGTreasure.#run.call(this, () => markList(this.inputs.level, target.dataset.list, target.dataset.action === "markGiven"));
  }

  static async #onRemove() {
    await TGTreasure.#run.call(this, async () => {
      if (!services.isGM()) return;
      const plan = getPlan(this.inputs.level);
      if (!plan) return;
      const given = plan.encounters.filter(e => e.given).length;
      if (!(await confirm(t("Treasure.Title"), t("Treasure.RemoveAsk", {name: plan.name, given})))) return;
      await removePlan(plan.level);
    });
  }

  static async #onShowLevel(event, target) {
    const plan = getPlan(Number(target.dataset.level));
    if (!plan) return;
    this.inputs = normalizeInputs({...this.inputs, level: plan.level, players: plan.players, encounters: plan.encounters.length});
    await this.#saveInputs();
    this.message = "";
    return this.render();
  }

  static async #onCopy() {
    const plan = getPlan(this.inputs.level);
    if (!plan) return;
    const text = planText(plan, services.system, textLabels());
    try {
      if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(text);
      else await navigator.clipboard.writeText(text);
      this.message = t("Treasure.Copied");
    } catch {
      this.message = t("Treasure.CopyFailed");
    }
    this.lastText = text;
    return this.render();
  }

  static #onDownload() {
    const plan = getPlan(this.inputs.level);
    if (!plan) return;
    const {data, name} = planToFile(plan, services.system);
    const json = JSON.stringify(data, null, 1);
    this.lastFile = {name, json};
    if (foundry.utils?.saveDataToFile) foundry.utils.saveDataToFile(json, "application/json", name);
    else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], {type: "application/json"}));
      a.download = name;
      document.body.append(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 0);
    }
    this.message = t("Treasure.Downloaded", {file: name});
    return this.render();
  }

  static #onLoadClick() {
    this.element?.querySelector('input[name="planFile"]')?.click();
  }

  static async #onOpenDoc(event, target) {
    const doc = await globalThis.fromUuid?.(target.dataset.uuid);
    doc?.sheet?.render?.(true);
  }
}

function num(name, value, min, max, off) {
  return `<input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="1"${off ? " disabled" : ""}>`;
}

function itemRow(it, uuid, list, j, canEdit, busy, system) {
  const rar = it.rarity && it.rarity !== "common" ? ` <span class="tgt-rar tgt-rar-${esc(it.rarity)}">${esc(it.rarity)}</span>` : "";
  const name = it.estimate
    ? `${esc(it.name)} <span class="tgt-rar tgt-est" title="${esc(t("Treasure.ChooseBaseHint"))}">${esc(t("Treasure.ChooseBase"))}</span>`
    : uuid ? `<button type="button" class="tgt-link" data-action="openDoc" data-uuid="${esc(uuid)}">${esc(it.name)}</button>${rar}`
      : `${esc(it.name)}${rar} <span class="tgt-hint" title="${esc(t("Treasure.NoEntryHint"))}">${esc(t("Treasure.NoEntry"))}</span>`;
  const die = canEdit && !list.given
    ? `<button type="button" class="tgt-die" data-action="reroll" data-list="${esc(list.id)}" data-item="${j}"${busy ? " disabled" : ""} title="${esc(t("Treasure.Reroll"))}" aria-label="${esc(t("Treasure.Reroll"))}">🎲</button>`
    : "";
  return `<tr><td>${name}</td><td>${esc(t(it.kind === "consumable" ? "Treasure.Consumable" : "Treasure.Permanent"))}</td>`
    + `<td>${it.level}</td><td>${it.estimate ? "≈ " : ""}${esc(gp(it.price, system))}</td><td>${die}</td></tr>`;
}

function givenLine(list) {
  if (!list.given) return "";
  const when = list.givenAt ? new Date(list.givenAt).toLocaleDateString() : "";
  const who = list.givenTo ? t("Treasure.GivenTo", {name: list.givenTo}) : t("Treasure.MarkedGiven");
  return `<span class="tgt-badge">${esc(who)}${when ? ` · ${esc(when)}` : ""}</span> `;
}

function recipientSelect(list, rows) {
  const groups = {party: t("Treasure.GroupParty"), character: t("Treasure.GroupCharacters"), loot: t("Treasure.GroupLoot")};
  const opts = Object.entries(groups).map(([g, label]) => {
    const inGroup = rows.filter(r => r.group === g);
    if (!inGroup.length) return "";
    return `<optgroup label="${esc(label)}">${inGroup.map(r => `<option value="${esc(r.value)}">${esc(r.label)}</option>`).join("")}</optgroup>`;
  }).join("");
  return `<select data-recipient="${esc(list.id)}" aria-label="${esc(t("Treasure.GiveTo"))}">${opts}</select>`;
}

/** The window's markup (pure: the harness renders it too). */
export function renderTreasure({inputs, plan, uuids = [], system, budget: b, totals, canEdit, busy, message, party, levels = [], recipients: who = []}) {
  const off = !canEdit || busy;
  const box = (name, on, label) => `<label class="tgt-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}> ${esc(t(label))}</label>`;
  let html = `<p class="tgt-lede">${esc(t("Treasure.Intro"))}</p>`
    + `<div class="tgt-treasure-inputs">`
    + `<label>${esc(t("Treasure.Level"))}${num("level", inputs.level, 1, 20, false)}</label>`
    + `<label>${esc(t("Treasure.Players"))}${num("players", inputs.players, 1, 10, false)}</label>`
    + `<label>${esc(t("Treasure.Encounters"))}${num("encounters", inputs.encounters, 1, 20, false)}</label>`
    + `<div class="tgt-treasure-rarity">${box("uncommon", inputs.uncommon, "Treasure.Uncommon")}${box("rare", inputs.rare, "Treasure.Rare")}</div>`
    + `</div>`
    + `<p class="hint">${esc(party ? t("Treasure.PartyIs", {level: party.level, players: party.players}) : t("Treasure.NoParty"))}`
    + (party ? ` <button type="button" class="tgt-link" data-action="partyDefaults">${esc(t("Treasure.UseParty"))}</button>` : "") + `</p>`
    + `<div class="tgt-buttons">`
    + `<button type="button" data-action="rollTreasure"${off ? " disabled" : ""}><i class="fa-solid fa-dice" inert></i> ${esc(t("Treasure.Roll"))}</button>`
    + `<button type="button" data-action="copyText"${plan ? "" : " disabled"}><i class="fa-solid fa-copy" inert></i> ${esc(t("Treasure.CopyText"))}</button>`
    + `<button type="button" data-action="downloadPlan"${plan ? "" : " disabled"}><i class="fa-solid fa-download" inert></i> ${esc(t("Treasure.Download"))}</button>`
    + `<button type="button" data-action="loadPlan"${off ? " disabled" : ""}><i class="fa-solid fa-upload" inert></i> ${esc(t("Treasure.Load"))}</button>`
    + `<input type="file" name="planFile" accept=".json,application/json" hidden>`
    + `</div>`
    + (canEdit ? "" : `<p class="tgt-hint">${esc(t("Treasure.GmOnly"))}</p>`)
    + (message ? `<p class="tgt-hint tgt-treasure-message" role="status">${esc(message)}</p>` : "");
  if (b) {
    html += `<p class="hint">${esc(t("Treasure.BudgetLine", {level: b.level, permanent: b.permanent, consumable: b.consumable,
      coin: gp(b.coin, system), players: b.players, total: gp(b.total, system)}))}</p>`;
  }
  if (levels.length > 1 || (levels.length === 1 && levels[0].level !== inputs.level)) {
    html += `<p class="hint tgt-treasure-levels">${esc(t("Treasure.OtherPlans"))} `
      + levels.map(l => `<button type="button" class="tgt-link" data-action="showLevel" data-level="${l.level}"${l.level === inputs.level ? ' aria-current="true"' : ""}>`
        + `${esc(t("Treasure.LevelShort", {level: l.level}))}</button> <span class="tgt-hint">(${esc(t("Treasure.GivenCount", {given: l.given, lists: l.lists}))})</span>`).join(" · ")
      + `</p>`;
  }
  if (!plan) return html + `<p class="tgt-hint">${esc(t("Treasure.NoPlan", {level: inputs.level}))}</p>`;
  html += `<section class="tgt-treasure-plan">`
    + `<h2><input type="text" name="planName" class="tgt-plan-name" maxlength="80" value="${esc(plan.name)}" aria-label="${esc(t("Treasure.PlanName"))}"${off ? " disabled" : ""}></h2>`
    + `<p>${esc(t("Treasure.PlanHead", {level: plan.level, players: plan.players}))}</p>`
    + `<p>${esc(t("Treasure.PlanSummary", {count: totals.count, items: gp(totals.itemsValue, system), coin: gp(plan.coin, system), lists: totals.lists}))}</p>`
    + `<p class="tgt-hint">${esc(t("Treasure.GivenSummary", {given: totals.givenLists, lists: totals.lists, value: gp(totals.givenValue, system), total: gp(totals.value, system)}))}</p>`;
  plan.encounters.forEach((e, i) => {
    const rows = e.items.map((it, j) => itemRow(it, uuids[i]?.[j] ?? null, e, j, canEdit, busy, system)).join("");
    html += `<div class="tgt-treasure-list${e.given ? " tgt-given" : ""}" data-list-id="${esc(e.id)}">`
      + `<div class="tgt-treasure-list-head"><input type="text" name="listLabel" data-list="${esc(e.id)}" class="tgt-list-label" maxlength="60" value="${esc(e.label)}"`
      + ` aria-label="${esc(t("Treasure.ListName"))}"${off || e.given ? " disabled" : ""}>`
      + `<span>${givenLine(e)}${esc(t("Treasure.Worth", {value: gp(e.value, system)}))}</span></div>`
      + (rows ? `<table class="tgt-table tgt-treasure-items"><thead><tr><th>${esc(t("Treasure.Item"))}</th><th>${esc(t("Treasure.Kind"))}</th>`
        + `<th>${esc(t("Treasure.Lvl"))}</th><th>${esc(t("Treasure.Value"))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : "")
      + `<p><strong>${esc(t("Treasure.T.coin"))}:</strong> ${esc(gp(e.coin, system))}</p>`;
    if (canEdit) {
      html += `<div class="tgt-buttons tgt-treasure-give">`
        + (e.given
          ? `<button type="button" data-action="markOpen" data-list="${esc(e.id)}"${busy ? " disabled" : ""}><i class="fa-solid fa-rotate-left" inert></i> ${esc(t("Treasure.MarkOpen"))}</button>`
          : recipientSelect(e, who)
            + `<button type="button" data-action="giveList" data-list="${esc(e.id)}"${busy ? " disabled" : ""}><i class="fa-solid fa-gift" inert></i> ${esc(t("Treasure.Give"))}</button>`
            + `<button type="button" data-action="markGiven" data-list="${esc(e.id)}"${busy ? " disabled" : ""}><i class="fa-solid fa-check" inert></i> ${esc(t("Treasure.MarkGiven"))}</button>`)
        + `</div>`;
    }
    html += `</div>`;
  });
  html += `<p class="hint">${esc(t("Treasure.GiveHint"))}</p>`;
  if (canEdit) html += `<div class="tgt-buttons"><button type="button" data-action="removePlan"${busy ? " disabled" : ""}><i class="fa-solid fa-trash" inert></i> ${esc(t("Treasure.Remove"))}</button></div>`;
  return html + `</section>`;
}

export function openTreasure() {
  const existing = foundry.applications.instances.get(APP_ID);
  if (existing) {
    existing.bringToFront?.();
    return existing.render();               // the world (party, plans, role) may have changed since it opened
  }
  return new TGTreasure().render({force: true});
}
