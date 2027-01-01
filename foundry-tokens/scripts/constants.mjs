// Table Goblin Creature Tokens -- shared constants. A standalone, self-published module: it needs no other module.

export const MODULE_ID = "table-goblin-creature-tokens";
export const MODULE_TITLE = "Table Goblin Creature Tokens";

/** The game systems the module serves. */
export const SYSTEMS = Object.freeze(["pf2e", "sf2e"]);

/** The site data API, version 2 (the creature-tokens dataset; the images sit beside it on the site). Creatures are named by Table
 *  Goblin ids only; version 1 is withdrawn. */
export const DEFAULT_API_BASE = "https://tablegoblin.com/api/v2/";

/** Table Goblin's lookup service (the translator service, Cloud Run `tablegoblin-translator`): POST /module/resolve turns a world
 *  creature's compendium record id into its Table Goblin id, so its art can be found (scripts/data/tg-ids.mjs). Never names. */
export const TRANSLATOR_SERVICE_URL = "https://tablegoblin-translator-80200350949.us-east1.run.app";

/** Dataset schema versions this module's code understands. A newer one falls back to the bundled snapshot. */
export const KNOWN_VERSIONS = Object.freeze({
  "tablegoblin-api": 2,
  "tablegoblin-creature-tokens": 2,
});

/** Foundry's user roles (CONST.USER_ROLES), named here so the pure code and the tests don't need Foundry. */
export const ROLES = Object.freeze({PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4});

export const SITE_URL = "https://tablegoblin.com/?ref=foundry-tokens";
export const DISCORD_INVITE_URL = "https://discord.gg/ppUXmVJdTV";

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
