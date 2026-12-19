// Table Goblin Creature Tokens -- shared constants. A standalone, self-published module: it needs no other module.

export const MODULE_ID = "table-goblin-creature-tokens";
export const MODULE_TITLE = "Table Goblin Creature Tokens";

/** The game systems the module serves. */
export const SYSTEMS = Object.freeze(["pf2e", "sf2e"]);

/** The site data API (the creature-tokens dataset; the images sit beside it on the site). */
export const DEFAULT_API_BASE = "https://tablegoblin.com/api/v1/";

/** Dataset schema versions this module's code understands. A newer one falls back to the bundled snapshot. */
export const KNOWN_VERSIONS = Object.freeze({
  "tablegoblin-api": 1,
  "tablegoblin-creature-tokens": 1,
});

/** Foundry's user roles (CONST.USER_ROLES), named here so the pure code and the tests don't need Foundry. */
export const ROLES = Object.freeze({PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4});

export const SITE_URL = "https://tablegoblin.com/?ref=foundry-tokens";
export const DISCORD_INVITE_URL = "https://discord.gg/cHMex5xFsV";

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
