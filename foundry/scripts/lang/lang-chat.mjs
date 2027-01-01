// The chat language tag (VTT plan step V5), VTT part: the chatMessage hook, the speaker check, the posts and whispers, the
// missing-word preview and its Post anyway button. The pure rules are in lang-core.mjs.
//
// Free for any linked campaign (owner answer 3). Without a link, or when the translator can't be reached, a tagged line is refused
// with one line and the text goes back into the chat box: there is no fallback (owner answer 14).
//
// Who is checked: the speaker is the actor the line would speak as (the selected token, else the assigned character). A player's
// speaker must know the language; a GM may speak any (the bot's rule, owner 2026-12-06), so a GM speaking as an NPC isn't checked.
//
// What is posted: the line in the language (romanized) + "Spoken in X", in character as the speaker. The English never goes in the
// public message (not even in a flag). The English and the pronunciation are whispered to every GM and to each player who owns a
// character that knows the language (owner answer 5). Missing words: nothing is posted; the typist alone gets a preview with [?] per
// missing word and a Post anyway button (the English waits in this browser's memory only, never in the message).

import {MODULE_ID, TRANSLATOR_SERVICE_URL} from "../constants.mjs";
import {clientKey, currentLink, worldId, worldLink} from "../link/link-state.mjs";
import {MAX_ENGLISH, REFUSALS, buildTable, chatBody, cleanAliases, plainChat, displayName, escapeHtml, fetchLanguageInfo, inService, knows,
  looksTagged, readerIds, splitTail, translateLine} from "./lang-core.mjs";
import {services} from "../services.mjs";
import {t} from "../util/i18n.mjs";

/** Swappable for the harness. restore(text): put the text back in the chat box; repost(text): send a line on as typed. */
export const langDeps = {
  fetchFn: (...args) => globalThis.fetch(...args),
  baseUrl: TRANSLATOR_SERVICE_URL,
  restore: text => setTimeout(() => restoreChatInput(text), 0),
  repost: text => ui.chat?.processMessage?.(text),
};

let serviceLanguages = null;            // the session cache of GET /languages
let serviceDisclaimer = "";             // its disclaimer (shown on the Languages tab)
let loading = null;
const bypass = new Set();               // lines the module sends on itself (not a tag, `| common`): the hook lets them through once
const previews = new Map();             // preview message id -> {english, language, speaker}: this browser only
let commonHinted = false;

/** Test helper: forget the language cache, the previews and the hint. */
export function _resetLang() {
  serviceLanguages = null;
  serviceDisclaimer = "";
  loading = null;
  bypass.clear();
  previews.clear();
  commonHinted = false;
}

export function restoreChatInput(text) {
  const box = document.querySelector("#chat-message") ?? ui.chat?.element?.querySelector?.("textarea, prose-mirror, [contenteditable='true']");
  if (!box) return false;
  const plainBox = box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement;
  // v14: the chat box is a rich-text editor whose value is HTML; older versions use a textarea.
  const current = plainBox ? box.value : String(box.value ?? box.innerHTML ?? "");
  if (current.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim()) return false;
  const html = String(text).split("\n").map(line => `<p>${escapeHtml(line)}</p>`).join("");
  if (plainBox) box.value = text;
  else if ("value" in box) box.value = html;
  else if (box.isContentEditable) box.innerHTML = html;
  else return false;
  box.dispatchEvent?.(new Event("input", {bubbles: true}));
  box.focus?.();
  return true;
}

/** The translator's languages, once per session (a failure is not cached). null when they can't be read. */
export function loadLanguages() {
  if (serviceLanguages) return Promise.resolve(serviceLanguages);
  loading ??= fetchLanguageInfo({fetchFn: langDeps.fetchFn, baseUrl: langDeps.baseUrl}).then(info => {
    if (info) {
      serviceLanguages = info.languages;
      serviceDisclaimer = info.disclaimer;
    }
    return info?.languages ?? null;
  }).finally(() => { loading = null; });
  return loading;
}

/** The session's list of the translator's languages, or null before it was read (no request made). */
export function cachedLanguages() {
  return serviceLanguages;
}

/** The translator's disclaimer from the last GET /languages ("" before one was read). */
export function languagesDisclaimer() {
  return serviceDisclaimer;
}

/** The GM's aliases (Languages tab, in the world's `config` setting): {service id: [alias, ...]}. */
export function languageAliases() {
  try { return cleanAliases(services.getConfig?.()?.languages?.aliases); } catch { return {}; }
}

/** The game system's language list: {slug: label}. */
export function systemLanguages() {
  const cfg = globalThis.CONFIG?.PF2E?.languages ?? globalThis.CONFIG?.SF2E?.languages ?? {};
  const out = {};
  for (const [slug, label] of Object.entries(cfg)) {
    if (typeof label !== "string") continue;
    out[slug] = globalThis.game?.i18n?.localize?.(label) ?? label;
  }
  return out;
}

export function languageTable() {
  return buildTable(serviceLanguages ?? [], systemLanguages(), languageAliases());
}

function refuse(kind, original, data) {
  services.notify("warn", REFUSALS[kind] ?? "Lang.Unreachable", data);
  langDeps.restore(original);
  return {kind};
}

function sendOn(text) {
  bypass.add(text);
  return langDeps.repost(text);
}

/** The key this browser translates with: its own GM key for this world, else the world's table key. "" when neither. */
export function translateKey() {
  return clientKey() || String(worldLink()?.tableKey ?? "");
}

function speakerActor(speaker) {
  return globalThis.ChatMessage?.getSpeakerActor?.(speaker) ?? (speaker?.actor ? game.actors?.get?.(speaker.actor) : null) ?? null;
}

function speakerName(speaker, actor) {
  return speaker?.alias || actor?.name || game.user?.name || "";
}

function chatStyle(speaker) {
  const styles = globalThis.CONST?.CHAT_MESSAGE_STYLES;
  if (!styles) return {};
  return {style: speaker?.actor || speaker?.token ? styles.IC : styles.OOC};
}

/**
 * The chatMessage hook (before a message exists). Returns false to stop Foundry posting the line; anything else lets it through.
 * Only plain lines and `/ic` lines are looked at.
 */
export function onChatMessage(_chatLog, message, chatData) {
  if (!services.system || typeof message !== "string") return undefined;
  if (bypass.has(message)) {
    bypass.delete(message);
    return undefined;
  }
  const text = plainChat(message);                       // v14 sends the editor's HTML
  const parts = chatBody(text);
  if (!parts || !looksTagged(parts.body)) return undefined;
  const {tag} = splitTail(parts.body, languageTable());
  // Untagged by the names known now: let it through, unless the service's list isn't here yet and the link could add the name.
  if (!tag && (serviceLanguages || !services.link().linked)) return undefined;
  handleTagged(text, chatData ?? {}, message).catch(err => {
    console.error(`${MODULE_ID} | language tag`, err);
    refuse("unreachable", text);
  });
  return false;
}

/** The tagged line, end to end. Resolves to what happened: {kind} ("posted", "preview", "sent_on", or a refusal kind). */
export async function handleTagged(message, chatData = {}, raw = message) {
  // message: the plain line; raw: as the chat box sent it (HTML on v14), what a line that isn't a tag is sent on as.
  const parts = chatBody(message);
  if (!parts) return {kind: "ignored"};
  if (!services.link().linked) {
    const {tag} = splitTail(parts.body, languageTable());
    if (tag?.common) { sendOn(parts.prefix + splitTail(parts.body, languageTable()).head.trimEnd()); return {kind: "sent_on"}; }
    if (!tag) { sendOn(raw); return {kind: "sent_on"}; }
    return refuse("needs_link", message);
  }
  if (!(await loadLanguages())) return refuse("unreachable", message);
  const table = languageTable();
  const {head, tag} = splitTail(parts.body, table);
  if (!tag) { sendOn(raw); return {kind: "sent_on"}; }
  if (tag.common) {
    if (!commonHinted) { commonHinted = true; services.notify("info", "Lang.CommonHint"); }
    sendOn(parts.prefix + head.trimEnd());
    return {kind: "sent_on"};
  }
  if (tag.unknown) return refuse("unknown_language", message, {name: tag.unknown});
  const language = tag.language;
  const name = displayName(table, language);
  if (!inService(table, language)) return refuse("unknown_language", message, {name});
  const english = head.trim();
  if (!english) { sendOn(raw); return {kind: "sent_on"}; }
  if (english.length > MAX_ENGLISH) return refuse("too_long", message, {limit: MAX_ENGLISH});
  const speaker = chatData.speaker ?? globalThis.ChatMessage?.getSpeaker?.() ?? {};
  const actor = speakerActor(speaker);
  if (!game.user?.isGM) {
    if (!actor) return refuse("no_speaker", message, {language: name});
    if (!knows(table, actor, language)) return refuse("not_known", message, {name: speakerName(speaker, actor), language: name});
  }
  const key = translateKey();
  if (!key || !worldId()) return refuse("needs_link", message);
  const out = await translateLine({text: english, language, key, worldId: worldId(), fetchFn: langDeps.fetchFn,
    baseUrl: langDeps.baseUrl});
  if (out.kind === "empty") { sendOn(raw); return {kind: "sent_on"}; }
  if (out.kind !== "ok") return refuse(out.kind, message, {name, limit: MAX_ENGLISH});
  if (out.missing.length) {
    await postPreview({english, language, name, speaker, out});
    langDeps.restore(message);
    return {kind: "preview"};
  }
  await postLine({english, language, name, speaker, actor, out, table});
  return {kind: "posted"};
}

// ------------------------------------------------------------------------------------------------------------------------- posts
export function lineHTML(out, name) {
  return `<p class="tgt-lang-line">${out.html}</p><p class="tgt-lang-footer">${escapeHtml(t("Lang.Footer", {language: name}))}</p>`;
}

export function revealHTML({speakerName: who, english, out, name}) {
  const said = out.said
    ? `<p class="tgt-lang-said">${escapeHtml(t("Lang.SaidAloud", {text: out.said}))}${out.approximate ? ` ${escapeHtml(t("Lang.Approximate"))}` : ""}</p>`
    : "";
  return `<div class="tgt-lang-reveal"><p><strong>${escapeHtml(t("Lang.RevealHead", {speaker: who, language: name}))}</strong></p>`
    + `<p>\u201c${escapeHtml(english)}\u201d</p>${said}<p class="tgt-lang-note">${escapeHtml(t("Lang.RevealNote", {language: name}))}</p></div>`;
}

export function previewHTML({out, name, status = "pending"}) {
  const words = out.missing.slice(0, 25).map(w => `<strong>${escapeHtml(w)}</strong>`).join(", ");
  const one = out.missing.length === 1;
  const button = status === "pending"
    ? `<button type="button" data-tgt-lang-anyway>${escapeHtml(t("Lang.PostAnyway"))}</button>`
    : `<p class="tgt-lang-note">${escapeHtml(t(status === "done" ? "Lang.Posted" : "Lang.PreviewGone"))}</p>`;
  return `<div class="tgt-lang-preview"><p>${escapeHtml(t(one ? "Lang.MissingOne" : "Lang.MissingSome", {language: name}))} ${words}.</p>`
    + `<p>${escapeHtml(t("Lang.Preview"))} ${out.html}</p><p class="tgt-lang-note">${escapeHtml(t(one ? "Lang.RewordOne" : "Lang.RewordSome"))}</p>`
    + `<p class="tgt-lang-note">${escapeHtml(t("Lang.AnywayHint"))}</p>${button}</div>`;
}

async function postLine({english, language, name, speaker, actor, out, table}) {
  const line = await ChatMessage.create({
    content: lineHTML(out, name),
    speaker,
    ...chatStyle(speaker),
    flags: {[MODULE_ID]: {kind: "lang-line", language}},
  });
  const whisper = readerIds({table: table ?? languageTable(), users: [...(game.users ?? [])], actors: [...(game.actors ?? [])], id: language});
  await ChatMessage.create({
    content: revealHTML({speakerName: speakerName(speaker, actor ?? speakerActor(speaker)), english, out, name}),
    speaker,
    whisper,
    flags: {[MODULE_ID]: {kind: "lang-reveal", language, line: line?.id ?? null}},
  });
  return line;
}

async function postPreview({english, language, name, speaker, out}) {
  const msg = await ChatMessage.create({
    content: previewHTML({out, name}),
    speaker,
    whisper: [game.user.id],
    flags: {[MODULE_ID]: {kind: "lang-preview", status: "pending", language}},
  });
  if (msg?.id) previews.set(msg.id, {english, language, speaker, out});
  return msg;
}

/** Post anyway on a preview: once, by its typist, in the browser that made it. {kind} ("posted", "gone", or a refusal kind). */
export async function postAnyway(message) {
  const f = message?.flags?.[MODULE_ID];
  const pending = previews.get(message?.id);
  if (f?.kind !== "lang-preview" || f.status !== "pending" || !pending) {
    services.notify("warn", "Lang.PreviewGone");
    return {kind: "gone"};
  }
  previews.delete(message.id);
  const {english, language, speaker} = pending;
  const table = languageTable();
  const name = displayName(table, language);
  const key = translateKey();
  if (!services.link().linked || !key || !worldId()) {
    previews.set(message.id, pending);
    services.notify("warn", REFUSALS.needs_link);
    return {kind: "needs_link"};
  }
  const out = await translateLine({text: english, language, key, worldId: worldId(), anyway: true, fetchFn: langDeps.fetchFn,
    baseUrl: langDeps.baseUrl});
  if (out.kind !== "ok") {
    previews.set(message.id, pending);                       // the button still works once the problem is gone
    services.notify("warn", REFUSALS[out.kind] ?? "Lang.Unreachable", {name, limit: MAX_ENGLISH});
    return {kind: out.kind};
  }
  await message.update({content: previewHTML({out: pending.out, name, status: "done"}), [`flags.${MODULE_ID}.status`]: "done"});
  await postLine({english, language, name, speaker, actor: speakerActor(speaker), out, table});
  return {kind: "posted"};
}

/** The preview's button: live only for its typist, while this browser still holds the line. */
export function onRenderMessage(message, html) {
  const f = message?.flags?.[MODULE_ID];
  if (f?.kind !== "lang-preview") return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const button = root?.querySelector?.("[data-tgt-lang-anyway]");
  if (!button) return;
  const mine = (message.author?.id ?? message.author) === game.user?.id;
  if (f.status !== "pending" || !mine || !previews.has(message.id)) {
    button.disabled = true;
    if (mine && f.status === "pending") button.title = t("Lang.PreviewGone");
    return;
  }
  button.addEventListener("click", async ev => {
    ev.preventDefault();
    button.disabled = true;
    const res = await postAnyway(message);
    if (res.kind !== "posted" && res.kind !== "gone") button.disabled = false;
  });
}

export function installLanguageTag() {
  Hooks.on("chatMessage", onChatMessage);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    try { onRenderMessage(message, html); } catch (err) { console.error(MODULE_ID, err); }
  });
}
