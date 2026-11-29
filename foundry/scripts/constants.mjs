// PF2e Table Goblin Tools -- shared constants. No Foundry globals at import time (the browser test harness imports this).

export const MODULE_ID = "pf2e-table-goblin-tools";
export const MODULE_TITLE = "PF2e Table Goblin Tools";

/** The game systems the module serves. Every tool is filtered by the world's system; any other system gets a polite refusal. */
export const SYSTEMS = Object.freeze(["pf2e", "sf2e"]);

/** Order of the tool tabs in the settings window (and of the tool buttons). One array: reorder freely. Unbuilt tools never show. */
export const TOOL_TABS = Object.freeze(["gm-screen", "crit-cards", "trinkets", "monster-parts", "towns", "treasure", "npc"]);

/** The site data API. A world setting may point it at a local dev server (developer mode). */
export const DEFAULT_API_BASE = "https://tablegoblin.com/api/v1/";

/** Dataset schema versions this module's code understands (by dataset format). A newer one falls back to the bundled snapshot. */
export const KNOWN_VERSIONS = Object.freeze({
  "tablegoblin-api": 1,
  "tablegoblin-gm-screen": 1,
  "tablegoblin-crit-cards": 1,
  "tablegoblin-trinkets": 1,
  "tablegoblin-salvage": 1,
  "tablegoblin-town-loot": 1,
  "tablegoblin-town-tables": 1,
  "tablegoblin-npc": 1,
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
export const BOT_INVITE_URL = "https://discord.com/oauth2/authorize?client_id=1550867869066076263";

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
