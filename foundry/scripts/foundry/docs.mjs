// SYS-tg-doc-writers: thin helpers that write Foundry documents (chat cards, journals, folders). Foundry v13+ / v14 document APIs.

import {DISCORD_INVITE_URL, MODULE_ID, SITE_URL} from "../constants.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

/** A Table Goblin chat card. mode "whisper": the GMs (and the poster); "public": everyone. Returns the ChatMessage. */
export async function postCard({title, html, source = "", credit = "", mode = "whisper", kind = "card"}) {
  const content = `<div class="tgt-card" data-tgt-kind="${esc(kind)}">`
    + `<header class="tgt-card-head"><img src="modules/${MODULE_ID}/assets/table-goblin.png" alt="" width="24" height="24">`
    + `<h3>${esc(title)}</h3></header>`
    + `<div class="tgt-card-body">${html}</div>${source}`
    + (credit ? `<footer class="tgt-card-credit">${esc(credit)}</footer>` : "")
    + `</div>`;
  const data = {content, speaker: ChatMessage.getSpeaker({user: game.user}), flags: {[MODULE_ID]: {kind}}};
  if (mode !== "public") {
    const ids = new Set(ChatMessage.getWhisperRecipients("GM").map(u => u.id));
    ids.add(game.user.id);
    data.whisper = [...ids];
  }
  return ChatMessage.create(data);
}

/** The folder of `type` named `name` (top level, or inside `parent`), created when missing (needs a GM / Assistant GM); a folder
 *  the module creates carries flags.<module>.kind = "folder" (so a later migration knows it is ours). */
export async function findOrCreateFolder(name, type, parent = null, flags = {}, color = "#2f6b3a") {
  const parentId = parent?.id ?? parent ?? null;
  const found = game.folders.find(f => f.type === type && f.name === name && (folderParentId(f) ?? null) === parentId);
  if (found) return found;
  return Folder.create({name, type, color, folder: parentId, flags: {[MODULE_ID]: {kind: "folder", ...flags}}});
}

/** Documents (of a world collection) and subfolders directly inside a folder: empty = [] for both. */
export function folderContents(folder) {
  const id = folder?.id;
  const coll = {JournalEntry: game.journal, Actor: game.actors, Item: game.items, Macro: game.macros}[folder?.type] ?? [];
  const docs = [...(coll ?? [])].filter(d => folderParentId(d) === id);
  const subs = [...(game.folders ?? [])].filter(f => f.type === folder?.type && folderParentId(f) === id);
  return {docs, subs};
}

/** A folder's parent id (Foundry: `folder` is the parent Folder document, or its id in plain data). */
export function folderParentId(f) {
  const p = f?.folder;
  return p && typeof p === "object" ? p.id ?? null : p ?? null;
}

/**
 * Create or update the one journal entry carrying flags[MODULE_ID].key === key: its pages are replaced (never a second entry).
 * pages: [{name, html}]. Returns the JournalEntry.
 */
export async function upsertJournal({key, name, folderName, pages, flags = {}}) {
  const existing = game.journal.find(j => j.getFlag(MODULE_ID, "key") === key);
  const pageData = pages.map((p, i) => ({
    name: p.name,
    type: "text",
    sort: (i + 1) * 100,
    text: {content: p.html, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML},
  }));
  if (existing) {
    const old = existing.pages.map(p => p.id);
    if (old.length) await existing.deleteEmbeddedDocuments("JournalEntryPage", old);
    if (pageData.length) await existing.createEmbeddedDocuments("JournalEntryPage", pageData);
    await existing.update({name, [`flags.${MODULE_ID}`]: {...flags, key, updated: Date.now()}});
    return existing;
  }
  const folder = folderName ? await findOrCreateFolder(folderName, "JournalEntry") : null;
  return JournalEntry.create({name, folder: folder?.id ?? null, pages: pageData, flags: {[MODULE_ID]: {...flags, key, updated: Date.now()}}});
}

/** The attention footer every tool window carries (site + Discord server links; plain links, nothing about the user). */
export function footerHTML(credit = "") {
  return `<footer class="tgt-footer">`
    + (credit ? `<p class="tgt-credit">${esc(credit)}</p>` : "")
    + `<p class="tgt-links"><img src="modules/${MODULE_ID}/assets/table-goblin.png" alt="" width="16" height="16"> `
    + `<a href="${SITE_URL}" target="_blank" rel="noopener">${esc(t("Footer.Site"))}</a> &middot; `
    + `<a href="${DISCORD_INVITE_URL}" target="_blank" rel="noopener">${esc(t("Footer.Discord"))}</a></p>`
    + `</footer>`;
}
