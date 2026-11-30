// Crit / fumble cards -- applying a chosen card's conditions (owner 2026-11-29: "cards need to be able to apply their conditions to the
// target"). Only the active GM's client writes to actors, so players never need permission on a creature: a card resolved elsewhere
// asks the active GM over the module socket, and with no GM online it waits in a GM-only "Apply" message. Every application posts a
// line saying what was applied (and what the GM still handles), with an Undo button for GMs. Damage is never applied here.
//
// The plan (which op becomes which PF2e item) is pure: crit-apply-plan.mjs.

import {MODULE_ID} from "../constants.mjs";
import {services} from "../services.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {DEGREE_BY_INDEX, planOps, saveDC} from "./crit-apply-plan.mjs";
import {TOOL_ID, normalizeCritConfig} from "./crit-rules.mjs";
import {linkConditions} from "./crit-views.mjs";

export const SOCKET = `module.${MODULE_ID}`;
const applying = new Set();         // card message ids being applied on this client

function cfg() {
  return normalizeCritConfig(services.getConfig()?.[TOOL_ID]);
}

function activeGM() {
  return game.users?.activeGM ?? [...(game.users ?? [])].filter(u => u.isGM && u.active).sort((a, b) => (a.id > b.id ? 1 : -1))[0] ?? null;
}

function iAmActiveGM() {
  return !!game.user?.isGM && activeGM()?.id === game.user.id;
}

function gmIds() {
  return (ChatMessage.getWhisperRecipients("GM") ?? []).map(u => u.id);
}

/** The game system's API object (PF2e: game.pf2e; the SF2e system is built from the same code). */
function sysApi() {
  return game.pf2e ?? game.sf2e ?? game[game.system?.id] ?? null;
}

function actorAt(uuid) {
  if (!uuid) return null;
  const doc = globalThis.fromUuidSync?.(uuid, {strict: false}) ?? null;
  return doc?.documentName === "Actor" || doc?.items ? doc : doc?.actor ?? null;
}

/** Where `actor`'s turn is against the turn now: current | later | earlier | null (no running combat / not in it). */
export function turnPosition(actor) {
  const combat = game.combat;
  if (!actor || !combat?.started) return null;
  const turns = combat.turns ?? [];
  const idx = turns.findIndex(c => c.actor === actor || (c.actor?.uuid && c.actor.uuid === actor.uuid));
  if (idx < 0) return null;
  if (idx === combat.turn) return "current";
  return idx > combat.turn ? "later" : "earlier";
}

export function conditionUuid(slug) {
  try {
    const c = sysApi()?.ConditionManager?.getCondition(slug);
    // The system builds its conditions with pack pf2e.conditionitems, so uuid is the compendium entry too (8.6.0 ConditionManager).
    const uuid = c?._stats?.compendiumSource ?? c?.sourceId ?? c?.uuid ?? null;
    return typeof uuid === "string" && uuid.startsWith("Compendium.") ? uuid : null;
  } catch {
    return null;
  }
}

async function effectsFor(cardId) {
  const live = await services.data.get("crit-cards");
  if (live?.effects?.[cardId]) return live.effects[cardId];
  const bundled = await services.data.bundled?.("crit-cards");       // an older site copy without the block: the bundled one has it
  return bundled?.effects?.[cardId] ?? null;
}

function classDCs(actor) {
  const out = [actor?.classDC?.dc?.value, actor?.system?.attributes?.classDC?.value];
  for (const e of actor?.itemTypes?.spellcastingEntry ?? []) out.push(e.statistic?.dc?.value);
  return out.map(Number).filter(Number.isFinite);
}

function contextFor(flags, attacker, target) {
  return {
    card: {id: flags.card, title: flags.title ?? flags.card},
    deck: flags.deck,
    attacker: attacker ? {uuid: attacker.uuid, name: attacker.name, level: attacker.level ?? flags.level ?? 1, signature: attacker.signature}
      : null,
    target: target ? {uuid: target.uuid, name: target.name, signature: target.signature} : null,
    damageType: flags.damageType ?? null,
    weaponUuid: flags.weaponUuid ?? null,
    position: role => turnPosition(role === "target" ? target : attacker),
    conditionUuid,
  };
}

/** Run the planned actions on the actors; returns {lines, stated, receipt}. depth guards a save's nested ops. */
export async function execute(plan, ctx, actors, depth = 0) {
  const lines = [];
  const stated = [...plan.stated];
  const receipt = [];
  const api = sysApi();
  for (const a of plan.actions) {
    const actor = a.role === "target" ? actors.target : actors.attacker;
    try {
      if (!actor) throw new Error("no actor");
      if (a.type === "condition") {
        const existing = (actor.itemTypes?.condition ?? []).find(c => c.slug === a.slug && !c.isLocked);
        const prev = existing?._source?.system?.value?.value ?? null;
        if (existing && (!a.value || (prev !== null && prev >= a.value))) { lines.push(`${a.line} (already)`); continue; }
        if (existing) {
          await api.ConditionManager.updateConditionValue(existing.id, actor, a.value);
          receipt.push({actor: actor.uuid, kind: "value", itemId: existing.id, prev});
        } else {
          const made = await actor.increaseCondition(a.slug, a.value ? {value: a.value} : {});
          if (made?.id) receipt.push({actor: actor.uuid, kind: "item", itemId: made.id});
        }
        lines.push(a.line);
      } else if (a.type === "effect") {
        const [made] = await actor.createEmbeddedDocuments("Item", [a.source]);
        if (made?.id) receipt.push({actor: actor.uuid, kind: "item", itemId: made.id});
        lines.push(a.line);
      } else if (a.type === "persistent") {
        const base = api.ConditionManager.getCondition("persistent-damage").toObject();
        base.system = {...base.system, persistent: {formula: a.formula, damageType: a.damageType, dc: 15}};
        const [made] = await actor.createEmbeddedDocuments("Item", [base]);
        if (made?.id) receipt.push({actor: actor.uuid, kind: "item", itemId: made.id});
        lines.push(a.line);
      } else if (a.type === "drop") {
        const item = ctx.weaponUuid ? globalThis.fromUuidSync?.(ctx.weaponUuid, {strict: false}) : null;
        const eq = item?.system?.equipped;
        if (!item || item.actor !== actor || !eq || typeof actor.changeCarryType !== "function" || item.type !== "weapon") {
          stated.push(`${a.line} (GM)`);
          continue;
        }
        const prev = {carryType: eq.carryType, handsHeld: eq.handsHeld ?? 0};
        await actor.changeCarryType(item, {carryType: "dropped", handsHeld: 0});
        receipt.push({actor: actor.uuid, kind: "carry", itemId: item.id, prev});
        lines.push(a.line);
      } else if (a.type === "save") {
        const stat = actor.saves?.[a.save];
        const dc = saveDC(a.basis, {level: ctx.attacker?.level, classDCs: classDCs(actors.attacker)});
        const roll = stat ? await stat.roll({dc: {value: dc}, skipDialog: true}) : null;
        const degree = DEGREE_BY_INDEX[roll?.degreeOfSuccess ?? roll?.options?.degreeOfSuccess];
        if (!degree) { stated.push(`${a.line} against DC ${dc}, then the card's result (GM)`); continue; }
        lines.push(`${a.line} against DC ${dc}: ${degree.replace("_", " ")}`);
        if (depth < 2) {
          const sub = await execute(planOps(a.on?.[degree] ?? [], ctx), ctx, actors, depth + 1);
          lines.push(...sub.lines.map(x => `  ${x}`));
          stated.push(...sub.stated);
          receipt.push(...sub.receipt);
        }
      }
    } catch (err) {
      console.error(MODULE_ID, err);
      stated.push(`${a.line} -- couldn't be applied (${err?.message ?? err}); apply it by hand`);
    }
  }
  return {lines, stated, receipt};
}

/** Take back what an application added (items deleted, condition values restored, the weapon picked back up). */
export async function undo(receipt) {
  const api = sysApi();
  for (const r of [...(receipt ?? [])].reverse()) {
    const actor = actorAt(r.actor);
    if (!actor) continue;
    try {
      if (r.kind === "item") await actor.items?.get(r.itemId)?.delete();
      else if (r.kind === "value") await api.ConditionManager.updateConditionValue(r.itemId, actor, r.prev);
      else if (r.kind === "carry") {
        const item = actor.items?.get(r.itemId);
        if (item) await actor.changeCarryType(item, r.prev);
      }
    } catch (err) {
      console.error(MODULE_ID, err);
    }
  }
}

function list(items) {
  return items.length ? `<ul>${items.map(x => `<li>${linkConditions(esc(x), conditionUuid)}</li>`).join("")}</ul>` : "";
}

export function appliedHTML({title, lines, stated, undone = false}) {
  return `<div class="tgt-card tgt-crit-applied" data-tgt-kind="crit-applied">`
    + `<p><strong>${esc(t("CritApply.Applied", {title}))}</strong></p>`
    + (lines.length ? list(lines) : `<p>${esc(t("CritApply.Nothing"))}</p>`)
    + (stated.length ? `<p>${esc(t("CritApply.Stated"))}</p>${list(stated)}` : "")
    + (undone ? `<p class="tgt-crit-undone">${esc(t("CritApply.Undone"))}</p>`
      : `<button type="button" data-tgt-undo="1"><i class="fa-solid fa-rotate-left" inert></i> ${esc(t("CritApply.Undo"))}</button>`)
    + `</div>`;
}

export function confirmHTML({title, lines, stated, status = "pending"}) {
  return `<div class="tgt-card tgt-crit-confirm" data-tgt-kind="crit-apply">`
    + `<p><strong>${esc(t("CritApply.Confirm", {title}))}</strong></p>${list(lines)}`
    + (stated.length ? `<p>${esc(t("CritApply.Stated"))}</p>${list(stated)}` : "")
    + (status === "pending"
      ? `<div class="tgt-buttons"><button type="button" data-tgt-apply="yes">${esc(t("CritApply.Yes"))}</button>`
        + `<button type="button" data-tgt-apply="no">${esc(t("CritApply.No"))}</button></div>`
      : `<p>${esc(t(status === "skipped" ? "CritApply.Skipped" : "CritApply.Done"))}</p>`)
    + `</div>`;
}

function cardActors(flags) {
  return {attacker: actorAt(flags.attackerUuid), target: actorAt(flags.targetUuid)};
}

function alreadyApplied(cardId) {
  for (const m of game.messages ?? []) {
    const f = m.flags?.[MODULE_ID];
    if ((f?.kind === "crit-applied" || f?.kind === "crit-apply") && f.cardMessage === cardId) return true;
  }
  return false;
}

/** The plan for a card message (and its actors), or null when the card has no effects to apply. */
async function planFor(cardMsg) {
  const f = cardMsg?.flags?.[MODULE_ID];
  if (f?.kind !== "crit-card") return null;
  const ops = await effectsFor(f.card);
  if (!ops?.length) return null;
  const actors = cardActors(f);
  const ctx = contextFor(f, actors.attacker, actors.target);
  return {f, actors, ctx, plan: planOps(ops, ctx)};
}

/** Apply a card's effects now (active GM only) and post the applied line. */
export async function applyCard(cardMsg) {
  if (!iAmActiveGM() || !cardMsg?.id || applying.has(cardMsg.id)) return null;
  applying.add(cardMsg.id);
  try {
    const p = await planFor(cardMsg);
    if (!p) return null;
    const out = await execute(p.plan, p.ctx, p.actors);
    const data = {
      content: appliedHTML({title: p.f.title ?? "", lines: out.lines, stated: out.stated}),
      speaker: cardMsg.speaker,
      flags: {[MODULE_ID]: {kind: "crit-applied", cardMessage: cardMsg.id, receipt: out.receipt, undone: false}},
    };
    if (cardMsg.whisper?.length) data.whisper = [...cardMsg.whisper];
    return ChatMessage.create(data);
  } finally {
    applying.delete(cardMsg.id);
  }
}

/** A GM-only "Apply these?" message (the tab's confirm mode, a card a player posted, or no GM online). */
async function askGM(cardMsg) {
  const p = await planFor(cardMsg);
  if (!p) return null;
  const lines = p.plan.actions.map(a => a.line);
  return ChatMessage.create({
    content: confirmHTML({title: p.f.title ?? "", lines, stated: p.plan.stated}),
    speaker: cardMsg.speaker,
    whisper: gmIds(),
    flags: {[MODULE_ID]: {kind: "crit-apply", status: "pending", cardMessage: cardMsg.id}},
  });
}

/**
 * After a card is posted (on whichever client posted it): the active GM applies (auto) or asks itself (confirm); any other client
 * hands the card to the active GM over the socket; with no GM online a GM-only Apply message waits.
 */
export async function afterCard(cardMsg) {
  const mode = cfg().apply;
  if (mode === "off" || !cardMsg?.id || alreadyApplied(cardMsg.id)) return null;
  if (iAmActiveGM()) return handleOnGM(cardMsg, mode);
  const gm = activeGM();
  if (gm) {
    game.socket?.emit(SOCKET, {type: "crit-apply", cardMessage: cardMsg.id}, {recipients: [gm.id]});
    return null;
  }
  return askGM(cardMsg);
}

async function handleOnGM(cardMsg, mode) {
  if (alreadyApplied(cardMsg.id)) return null;
  // A card a GM didn't write (a player's client drew it) always waits for the GM's yes: a chat message alone never writes to actors.
  const byGM = !!cardMsg.author?.isGM;
  if (mode === "confirm" || !byGM) return askGM(cardMsg);
  return applyCard(cardMsg);
}

/** Socket: a player's client posted a card; the active GM takes it from here. */
export function onApplySocket(payload) {
  if (payload?.type !== "crit-apply" || !iAmActiveGM()) return null;
  const card = game.messages?.get(payload.cardMessage);
  if (card?.flags?.[MODULE_ID]?.kind !== "crit-card") return null;
  return handleOnGM(card, cfg().apply);
}

/** The GM's Apply / Skip on a confirm message. */
export async function confirm(msg, yes) {
  const f = msg?.flags?.[MODULE_ID];
  if (!game.user?.isGM || f?.kind !== "crit-apply" || f.status !== "pending") return null;
  const card = game.messages?.get(f.cardMessage);
  const p = card ? await planFor(card) : null;
  await msg.update({
    content: confirmHTML({title: p?.f.title ?? "", lines: p?.plan.actions.map(a => a.line) ?? [], stated: p?.plan.stated ?? [],
      status: yes ? "done" : "skipped"}),
    [`flags.${MODULE_ID}.status`]: yes ? "done" : "skipped",
  });
  if (!yes || !card) return null;
  if (!iAmActiveGM()) {
    game.socket?.emit(SOCKET, {type: "crit-apply-now", cardMessage: card.id}, {recipients: [activeGM()?.id].filter(Boolean)});
    return null;
  }
  return applyCard(card);
}

/** Undo on an applied line (GMs). */
export async function undoApplied(msg) {
  const f = msg?.flags?.[MODULE_ID];
  if (!game.user?.isGM || f?.kind !== "crit-applied" || f.undone) return null;
  await undo(f.receipt);
  const content = String(msg.content).replace(/<button type="button" data-tgt-undo="1">[\s\S]*?<\/button>/,
    `<p class="tgt-crit-undone">${esc(t("CritApply.Undone"))}</p>`);
  return msg.update({content, [`flags.${MODULE_ID}.undone`]: true});
}

/** The render hook's part: wire Undo / Apply / Skip for GMs, remove them for everyone else. */
export function wireApplyButtons(message, root) {
  const f = message.flags?.[MODULE_ID];
  if (f?.kind === "crit-applied") {
    for (const b of root.querySelectorAll("[data-tgt-undo]")) {
      if (!game.user?.isGM || f.undone) { b.remove(); continue; }
      b.addEventListener("click", ev => { ev.preventDefault(); b.disabled = true; undoApplied(message); });
    }
  } else if (f?.kind === "crit-apply") {
    for (const b of root.querySelectorAll("[data-tgt-apply]")) {
      if (!game.user?.isGM || f.status !== "pending") { b.remove(); continue; }
      b.addEventListener("click", ev => { ev.preventDefault(); b.disabled = true; confirm(message, b.dataset.tgtApply === "yes"); });
    }
  }
}

/** Socket: "apply now" from an Assistant GM's confirm click reaches the active GM. */
export function onApplyNowSocket(payload, senderId) {
  if (payload?.type !== "crit-apply-now" || !iAmActiveGM()) return null;
  const sender = game.users?.get(typeof senderId === "string" ? senderId : null);
  if (!sender?.isGM) return null;
  const card = game.messages?.get(payload.cardMessage);
  return card ? applyCard(card) : null;
}

// ---- the manual fallback: draggable links on the card (owner 2026-11-29) --------------------------------------------------------
// Every condition and effect a card gives appears on the card as the system's own kind of link, which a GM drags onto any token or
// sheet: a condition as @UUID[<its compendium entry>]{Clumsy 1} (PF2e reads the value from the link text when it's dragged),
// persistent damage as @Damage[2d6[persistent,bleed]] (the system's draggable persistent-damage roll), a save as @Check[reflex|dc:20],
// and a timed or custom effect (a penalty, "until the end of its next turn", off-guard to one attacker) as a draggable link carrying
// the effect item's data ({type: "Item", data} -- Foundry's Item.fromDropData accepts data). Shown whatever the Apply setting is.

/** Drag links for a card: {html, sources} (sources = the effect items' data, stored on the card message for the drag handler). */
export async function dragLinks(cardId, actorFlags = {}) {
  const ops = await effectsFor(cardId).catch(() => null);
  if (!ops?.length) return {html: "", sources: []};
  const attacker = actorAt(actorFlags.attackerUuid);
  const target = actorAt(actorFlags.targetUuid);
  const ctx = contextFor({card: cardId, ...actorFlags}, attacker, target);
  // Links work without a target too: plan against a stand-in so nothing is skipped (the GM drops them where they belong).
  ctx.target ??= {uuid: "tgt-drag", name: t("Crit.TheTarget")};
  ctx.attacker ??= {uuid: "tgt-drag", name: t("Crit.TheAttacker"), level: actorFlags.level ?? 1};
  const sources = [];
  const links = [];
  const walk = (list, depth = 0) => {
    const plan = planOps(list, ctx);
    for (const a of plan.actions) {
      if (a.type === "condition") links.push(conditionLink(a.slug, a.value));
      else if (a.type === "persistent") links.push(`@Damage[${a.formula}[persistent,${a.damageType}]]`);
      else if (a.type === "effect") {
        if (a.source.system?.context?.origin?.actor === "tgt-drag") a.source.system.context = null;   // no real clock creature
        if (a.slug) links.push(conditionLink(a.slug, a.value));        // a timed condition: the plain condition link too
        sources.push(a.source);
        links.push(`<a class="content-link tgt-effect-link" draggable="true" data-tgt-effect="${sources.length - 1}" `
          + `data-tooltip="${esc(t("Crit.DragEffect"))}"><i class="fa-solid fa-person-rays" inert></i>${esc(a.line)}</a>`);
      } else if (a.type === "save") {
        const dc = saveDC(a.basis, {level: ctx.attacker?.level, classDCs: classDCs(attacker)});
        links.push(`@Check[${a.save}|dc:${dc}]`);
        if (depth < 2) for (const ops2 of Object.values(a.on ?? {})) walk(ops2, depth + 1);
      }
    }
  };
  walk(ops);
  const unique = [...new Set(links)];
  if (!unique.length) return {html: "", sources: []};
  return {html: `<p class="tgt-crit-drag"><span class="tgt-crit-drag-label">${esc(t("Crit.DragLabel"))}</span> ${unique.join(" ")}</p>`, sources};
}

function conditionLink(slug, value) {
  const uuid = conditionUuid(slug);
  const label = slug.replace(/(^|-)([a-z])/g, (m, a, b) => a + b.toUpperCase()) + (value ? ` ${value}` : "");
  return uuid ? `@UUID[${uuid}]{${label}}` : esc(label);
}

/** dragstart on an effect link: the effect item's data, as Foundry's Item drop handlers read it. */
export function wireEffectLinks(message, root) {
  const sources = message.flags?.[MODULE_ID]?.dragEffects ?? [];
  for (const a of root.querySelectorAll("[data-tgt-effect]")) {
    const source = sources[Number(a.dataset.tgtEffect)];
    if (!source) continue;
    a.addEventListener("dragstart", ev => {
      ev.stopPropagation();
      ev.dataTransfer?.setData("text/plain", JSON.stringify({type: "Item", data: source}));
    });
  }
}
