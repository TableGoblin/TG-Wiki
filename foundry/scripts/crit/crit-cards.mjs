// Crit / fumble cards in Foundry (plan F9): on a qualifying Strike / spell attack roll, draw from the vendored crit-draw lib (never code
// from the site) and post the card for everyone; with 2-3 cards the player who rolled (or the GM, for them or for an NPC) picks in a
// private chat picker -- 30 seconds, then one at random, like the bot. Damage is never changed: the card says what to do (GM).
//
// Who acts: one client per roll -- the active GM's (game.users.activeGM), or the roller's own when no GM is online. A pick is resolved
// by the client that wrote the picker message (it can always update its own message); a player's click reaches it over the module
// socket. Pending picks survive a reload: the picker message carries its deadline, and its writer finishes it on "ready".

import {MODULE_ID} from "../constants.mjs";
import {canAccess} from "../settings/config.mjs";
import {services} from "../services.mjs";
import TGCritDraw from "../vendor/crit-draw.mjs";
import {
  PICK_SECONDS, TOOL_ID, deckFor, drawFor, effectiveRule, normalizeCritConfig, randomIndex, readAttack, ruleFor, shouldDraw,
} from "./crit-rules.mjs";
import {cardHTML, drawButtonHTML, pickerHTML} from "./crit-views.mjs";
import {afterCard, conditionUuid, dragLinks, onApplyNowSocket, onApplySocket, wireApplyButtons, wireEffectLinks} from "./crit-apply.mjs";

export const SOCKET = `module.${MODULE_ID}`;
export const timing = {pickMs: PICK_SECONDS * 1000, rng: Math.random};   // the harness shortens the wait / seeds the rng

const timers = new Map();          // picker message id -> timeout
const resolving = new Set();       // picker message ids being resolved on this client
const drawing = new Set();         // attack message ids being drawn for on this client

function cfg() {
  return normalizeCritConfig(services.getConfig()?.[TOOL_ID]);
}

function me() {
  return game.user;
}

function activeGM() {
  return game.users?.activeGM ?? [...(game.users ?? [])].filter(u => u.isGM && u.active).sort((a, b) => (a.id > b.id ? 1 : -1))[0] ?? null;
}

function authorOf(message) {
  return message?.author ?? message?.user ?? null;
}

/** The one client that draws for an attack message: the active GM, else the roller. */
export function drawsHere(message) {
  const gm = activeGM();
  if (gm) return gm.id === me().id;
  return authorOf(message)?.id === me().id;
}

/** The one client that resolves a picker: the picker's writer while online, else the active GM. */
function resolvesHere(pickMsg) {
  const author = authorOf(pickMsg);
  if (author?.active !== false && author?.id) return author.id === me().id;
  return activeGM()?.id === me().id;
}

function actorOf(message) {
  return message?.actor ?? (globalThis.ChatMessage?.getSpeakerActor?.(message?.speaker) ?? null);
}

function gmIds() {
  return (ChatMessage.getWhisperRecipients("GM") ?? []).map(u => u.id);
}

/** Players who may pick for this actor: its non-GM owners, the roller first when the roller is one. */
function pickersFor(actor, message) {
  const ids = [];
  const author = authorOf(message);
  if (author && !author.isGM) ids.push(author.id);
  if (actor?.hasPlayerOwner) {
    for (const u of game.users ?? []) {
      if (!u.isGM && !ids.includes(u.id) && actor.testUserPermission?.(u, "OWNER")) ids.push(u.id);
    }
  }
  return ids;
}

function attackLabel(message, info, actor) {
  const item = info.itemUuid ? globalThis.fromUuidSync?.(info.itemUuid, {strict: false}) : null;
  const who = actor?.name ?? message?.speaker?.alias ?? "";
  return item?.name ? `${who}: ${item.name}` : who;
}

/** Every card id already offered in this combat (no repeats until the pool runs out); none outside a combat, as on the bot. */
function shownInCombat(combatId) {
  const shown = {};
  if (!combatId) return shown;
  for (const m of game.messages ?? []) {
    const f = m.flags?.[MODULE_ID];
    if (f?.combat === combatId && Array.isArray(f.offered)) for (const id of f.offered) shown[id] = true;
  }
  return shown;
}

function alreadyDrawn(messageId) {
  for (const m of game.messages ?? []) {
    const f = m.flags?.[MODULE_ID];
    if (f?.source === messageId && (f.kind === "crit-card" || f.kind === "crit-pick")) return true;
  }
  return false;
}

async function cardRows() {
  const ds = await services.data.get("crit-cards");
  return ds?.data ?? null;
}

/** Who sees the chosen card: the tab's choice, but never more than saw the roll (a whispered / blind roll keeps its card private). */
function postWhisper(mode, pickers, rollerId, rollWhisper = null) {
  if (mode === "public" && !rollWhisper) return undefined;
  const ids = new Set(gmIds());
  if (mode === "public") {
    for (const id of rollWhisper) ids.add(id);
    return [...ids];
  }
  if (mode === "roller") {
    for (const id of pickers) ids.add(id);
    if (rollerId) ids.add(rollerId);
  }
  return [...ids];
}

async function postChosen({card, rule, how, who, attack, source, offered, combat, speaker, pickers, rollerId, rollWhisper, actors = {}}) {
  let drag = {html: "", sources: []};
  try { drag = await dragLinks(card[0], actors); } catch (err) { console.error(MODULE_ID, err); }
  const data = {
    content: cardHTML({card, rule, how, who, attack, gmNote: cfg().apply === "off" ? "Crit.GmNoteAll" : "Crit.GmNote",
      uuidOf: conditionUuid, dragHTML: drag.html}),
    speaker,
    flags: {[MODULE_ID]: {kind: "crit-card", source, card: card[0], title: card[4], deck: card[1], rule, offered, combat, how, ...actors,
      dragEffects: drag.sources}},
  };
  const whisper = postWhisper(cfg().post, pickers, rollerId, rollWhisper);
  if (whisper) data.whisper = whisper;
  const msg = await ChatMessage.create(data);
  try { await afterCard(msg); } catch (err) { console.error(MODULE_ID, err); }   // the card's conditions (crit-apply.mjs)
  return msg;
}

/**
 * Draw for an attack message. manual: a user pressed "Draw a card" (the rules on the tab don't gate it; the deck still follows the
 * roll). Returns the card message, the picker message, or null.
 */
export async function drawForMessage(message, {manual = false} = {}) {
  const system = services.system;
  if (!system || !message?.id) return null;
  const info = readAttack(message, game.system?.id ?? system);
  if (!info) return null;
  const deck = deckFor(info.natural, info.degree);
  if (!deck) return null;
  const c = cfg();
  const actor = actorOf(message);
  const isPlayer = !!actor?.hasPlayerOwner;
  if (!manual && (!c.enabled || !shouldDraw(ruleFor(c, isPlayer), info.natural, info.degree, deck))) return null;
  if (drawing.has(message.id) || alreadyDrawn(message.id)) return null;
  drawing.add(message.id);
  try {
    const data = await cardRows();
    if (!data) return null;
    const combat = game.combat?.id ?? null;
    const result = drawFor(TGCritDraw, data, {
      deck, info, level: actor?.level ?? 1, system, genre: c.genre, count: c.draws, shown: shownInCombat(combat), rng: timing.rng,
    });
    if (!result.cards.length) {
      if (me().isGM) services.notify("warn", "Crit.NoCards");
      return null;
    }
    const pickers = pickersFor(actor, message);
    const who = actor?.name ?? authorOf(message)?.name ?? "";
    const attack = attackLabel(message, info, actor);
    const offered = result.cards.map(x => x[0]);
    const rules = result.cards.map(x => effectiveRule(x, info.degree));
    const speaker = message.speaker ?? ChatMessage.getSpeaker({user: me()});
    const rollerId = authorOf(message)?.id ?? null;
    const rollWhisper = message.blind ? [] : message.whisper?.length ? [...message.whisper] : null;
    // Who the card's effects act on: the roller and the attack's target (uuids), the weapon, the attack's damage type.
    const actors = {attackerUuid: actor?.uuid ?? info.originUuid ?? null, targetUuid: info.targetUuid ?? null, weaponUuid: info.itemUuid,
      damageType: info.types[0] ?? null, level: actor?.level ?? 1};
    if (result.cards.length === 1) {
      return postChosen({card: result.cards[0], rule: rules[0], how: "auto", who, attack, source: message.id, offered, combat, speaker,
        pickers, rollerId, rollWhisper, actors});
    }
    const deadline = Date.now() + timing.pickMs;
    const pick = await ChatMessage.create({
      content: pickerHTML({cards: result.cards, rules, who, attack, uuidOf: conditionUuid}),
      speaker,
      whisper: [...new Set([...pickers, ...gmIds()])],
      flags: {[MODULE_ID]: {kind: "crit-pick", status: "pending", source: message.id, offered, rules, degree: info.degree, combat, who,
        attack, pickers, rollerId, rollWhisper, deadline, actors}},
    });
    schedule(pick, timing.pickMs);
    return pick;
  } finally {
    drawing.delete(message.id);
  }
}

function schedule(pick, ms) {
  if (!pick?.id) return;
  clearTimeout(timers.get(pick.id));
  timers.set(pick.id, setTimeout(() => resolvePick(pick.id, null, null), Math.max(0, ms)));
}

/** May this user pick on this picker? Its listed players, or any GM. */
export function mayPick(pickMsg, user) {
  const f = pickMsg?.flags?.[MODULE_ID];
  if (!f || f.kind !== "crit-pick" || !user) return false;
  return !!user.isGM || (f.pickers ?? []).includes(user.id);
}

/**
 * Resolve a picker on its resolving client (first answer wins; index null = the timeout's random pick). userId = who picked.
 * Returns the posted card message, or null when it was already resolved / not ours.
 */
export async function resolvePick(pickId, index, userId) {
  const pick = game.messages?.get(pickId);
  const f = pick?.flags?.[MODULE_ID];
  if (!f || f.kind !== "crit-pick" || f.status !== "pending" || resolving.has(pickId) || !resolvesHere(pick)) return null;
  const picking = index !== null && index !== undefined;
  if (picking && !mayPick(pick, game.users?.get(userId))) return null;   // a stranger's click is ignored (only the timeout picks at random)
  resolving.add(pickId);
  try {
    clearTimeout(timers.get(pickId));
    timers.delete(pickId);
    const data = await cardRows();
    const rows = (f.offered ?? []).map(id => data?.cards.find(x => x[0] === id)).filter(Boolean);
    if (!rows.length) return null;
    const user = userId ? game.users?.get(userId) : null;
    let how = "random";
    let chosen = randomIndex(rows.length, timing.rng);
    if (picking && user && rows[Number(index)]) {
      chosen = Number(index);
      how = user.isGM && !(f.pickers ?? []).includes(user.id) ? "gm" : "picked";
    }
    const who = how === "picked" ? user.name : f.who;
    await pick.update({
      content: pickerHTML({cards: rows, rules: f.rules, who, attack: f.attack, status: "done", chosen, how, uuidOf: conditionUuid}),
      [`flags.${MODULE_ID}.status`]: "done",
      [`flags.${MODULE_ID}.chosen`]: rows[chosen][0],
    });
    return postChosen({card: rows[chosen], rule: f.rules?.[chosen] ?? "normal_crit", how, who, attack: f.attack, source: f.source,
      offered: f.offered, combat: f.combat, speaker: pick.speaker, pickers: f.pickers ?? [], rollerId: f.rollerId,
      rollWhisper: f.rollWhisper ?? null, actors: f.actors ?? {}});
  } finally {
    resolving.delete(pickId);
  }
}

/** A click on a Pick button: resolve here, or send it to the picker's resolving client. */
export async function clickPick(pickMsg, index) {
  if (!mayPick(pickMsg, me())) return null;
  if (resolvesHere(pickMsg)) return resolvePick(pickMsg.id, index, me().id);
  const to = authorOf(pickMsg)?.active !== false && authorOf(pickMsg)?.id ? authorOf(pickMsg).id : activeGM()?.id;
  game.socket?.emit(SOCKET, {type: "crit-pick", pickId: pickMsg.id, index, userId: me().id}, to ? {recipients: [to]} : {});
  return null;
}

export function onSocket(payload, senderId) {
  if (payload?.type === "crit-apply") return onApplySocket(payload);
  if (payload?.type === "crit-apply-now") return onApplyNowSocket(payload, senderId);
  if (payload?.type !== "crit-pick") return;
  // The server appends the sender's user id to every module-socket message (v14 handleCustomSocket); only that id is trusted when
  // present -- a payload can't pick in another user's name. The picker's allowed list is checked in resolvePick.
  const userId = typeof senderId === "string" ? senderId : payload.userId;
  resolvePick(payload.pickId, payload.index, userId);
}

/** Finish or re-arm this client's pending pickers (after a reload). */
export function resumePending() {
  for (const m of game.messages ?? []) {
    const f = m.flags?.[MODULE_ID];
    if (f?.kind !== "crit-pick" || f.status !== "pending" || !resolvesHere(m)) continue;
    schedule(m, (f.deadline ?? 0) - Date.now());
  }
}

/** The chat-message render: wire the picker's buttons, and add the manual draw button under qualifying attack rolls. */
export function onRenderMessage(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || !services.system) return;
  const f = message.flags?.[MODULE_ID];
  if (f?.kind === "crit-applied" || f?.kind === "crit-apply") return wireApplyButtons(message, root);
  if (f?.kind === "crit-card") return wireEffectLinks(message, root);
  if (f?.kind === "crit-pick") {
    for (const b of root.querySelectorAll("[data-tgt-pick]")) {
      if (f.status !== "pending" || !mayPick(message, me())) { b.disabled = true; continue; }
      b.addEventListener("click", ev => {
        ev.preventDefault();
        b.disabled = true;
        clickPick(message, Number(b.dataset.tgtPick));
      });
    }
    return;
  }
  const c = cfg();
  if (!c.manual || !canAccess(services.getConfig(), TOOL_ID, services.userRole())) return;
  const info = readAttack(message, game.system?.id ?? services.system);
  const deck = info && deckFor(info.natural, info.degree);
  if (!deck || alreadyDrawn(message.id) || root.querySelector("[data-tgt-crit-draw]")) return;
  const holder = document.createElement("div");
  holder.innerHTML = drawButtonHTML(deck);
  const box = holder.firstElementChild;
  box.querySelector("button").addEventListener("click", async ev => {
    ev.preventDefault();
    ev.currentTarget.disabled = true;
    const out = await drawForMessage(message, {manual: true});
    if (out) box.remove();
  });
  (root.querySelector(".message-content") ?? root).append(box);
}

/** Hooks: one roll -> one draw on the drawing client. */
export async function onCreateMessage(message) {
  if (!services.system || !drawsHere(message)) return null;
  if (!cfg().enabled) return null;
  return drawForMessage(message);
}

export function installCritCards() {
  Hooks.on("createChatMessage", message => { onCreateMessage(message).catch(err => console.error(MODULE_ID, err)); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    try { onRenderMessage(message, html); } catch (err) { console.error(MODULE_ID, err); }
  });
  Hooks.once("ready", () => {
    game.socket?.on(SOCKET, onSocket);
    resumePending();
  });
}
