// PF2e Table Goblin Tools -- shared constants. No Foundry globals at import time (the browser test harness imports this).

export const MODULE_ID = "pf2e-table-goblin-tools";
export const MODULE_TITLE = "PF2e Table Goblin Tools";

/** The game systems the module serves. Every tool is filtered by the world's system; any other system gets a polite refusal. */
export const SYSTEMS = Object.freeze(["pf2e", "sf2e"]);

/** Order of the tool tabs in the settings window (and of the tool buttons). One array: reorder freely. Unbuilt tools never show. */
export const TOOL_TABS = Object.freeze(["gm-screen", "crit-cards", "trinkets", "monster-parts", "towns", "treasure", "creature-tokens", "languages", "npc"]);

/** The site data API. A world setting may point it at a local dev server (developer mode). */
/** Hidden client setting: shows the General tab's Developer section (developer mode + site data address). Off by default; turned on
 *  from the browser console only (README, Development). The section also shows while developer mode is already on. */
export const SHOW_DEVELOPER_SETTING = "showDeveloper";

/** The site data API, version 2 (rules records named by Table Goblin ids only; version 1 is withdrawn). */
export const DEFAULT_API_BASE = "https://tablegoblin.com/api/v2/";

/** Table Goblin's translator service (Cloud Run `tablegoblin-translator`, the same address docs/translator.html calls). The campaign
 *  link's status check (/module/status), translation (/module/translate) and the id lookups (/module/resolve, /module/locate:
 *  data/tg-ids.mjs) go here. */
export const TRANSLATOR_SERVICE_URL = "https://tablegoblin-translator-80200350949.us-east1.run.app";

/** How long the last link answer is trusted when the service can't be reached (owner answer 10: 3 days). */
export const LINK_TRUST_MS = 3 * 24 * 60 * 60 * 1000;

/** Dataset schema versions this module's code understands (by dataset format). A newer one falls back to the bundled snapshot. */
export const KNOWN_VERSIONS = Object.freeze({
  "tablegoblin-api": 2,
  "tablegoblin-gm-screen": 1,
  "tablegoblin-crit-cards": 1,
  "tablegoblin-trinkets": 1,
  "tablegoblin-salvage": 2,
  "tablegoblin-town-loot": 2,
  "tablegoblin-town-tables": 1,
  "tablegoblin-npc": 2,
});

/** Foundry's user roles (CONST.USER_ROLES), named here so the pure code and the tests don't need Foundry. */
export const ROLES = Object.freeze({PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4});
export const ROLE_LIST = Object.freeze([
  {role: ROLES.PLAYER, key: "PLAYER"},
  {role: ROLES.TRUSTED, key: "TRUSTED"},
  {role: ROLES.ASSISTANT, key: "ASSISTANT"},
  {role: ROLES.GAMEMASTER, key: "GAMEMASTER"},
]);

export const SITE_URL = "https://tablegoblin.com/?ref=foundry";
/** The Table Goblin Discord server (a join link; 0.3.1 replaced the bot-install link). */
export const DISCORD_INVITE_URL = "https://discord.gg/ppUXmVJdTV";

/**
 * The module's sidebar folders, one place for every tool (owner 2026-11-29): each tool that writes several documents makes its OWN
 * top-level folder "Table Goblin <Tool>", only when the tool is first used; a tool that writes one document (the GM Screen's journal)
 * puts it at the top level with no folder. 0.3.0 used a shared "Table Goblin" journal folder with "Towns" inside (LEGACY_*); the
 * 0.3.1 migration moves the module's own documents out of it. Monster parts and Pocket trinkets (0.4.0) write no world documents:
 * their items are embedded on the defeated creatures, so they have no folder.
 */
export const FOLDERS = Object.freeze({
  towns: "Table Goblin Towns",            // Journal and Actors: [Region] > "<Town> (<Size>)"
  treasure: "Table Goblin Treasure",      // Actors: the Treasure Planner's loot actors (only when a list goes to a new one)
  creatures: "Table Goblin Creatures",    // the NPC tool (planned)
});
export const LEGACY_FOLDERS = Object.freeze({journalRoot: "Table Goblin", journalTowns: "Towns"});

/** Foundry's document ownership levels (CONST.DOCUMENT_OWNERSHIP_LEVELS), named for the pure code and the tests. */
export const OWNERSHIP = Object.freeze({INHERIT: -1, NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3});

/** "pf2e" / "sf2e" for a supported world, else null. */
export function detectSystem(systemId) {
  const id = String(systemId || "").toLowerCase();
  return SYSTEMS.includes(id) ? id : null;
}

/** Compare dotted versions ("0.1.10" > "0.1.9"). Returns -1, 0 or 1. */
export function compareVersions(a, b) {
  const pa = String(a || "0").split(".").map(n => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
