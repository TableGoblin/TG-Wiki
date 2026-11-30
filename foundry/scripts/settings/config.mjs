// The module's one world setting, `config`: who may open what (by Foundry role) and each tool's options. Pure (no Foundry globals),
// so the harness tests the defaults, the migration and the access rule.
//
// Shape (schema 1):
//   {schema: 1,
//    access: {config: [roles], "gm-screen": [roles], ...},     roles = CONST.USER_ROLES numbers; the Game Master (4) is always in
//    general: {developer: false, apiBase, hotbarMacro: true},     hotbarMacro: put the Table Goblin macro on a GM's hotbar
//    "gm-screen": {postMode: "whisper"|"public"}}
// Every tool follows the world's game system (owner 2026-11-29: auto-detect, no system picker).

import {DEFAULT_API_BASE, ROLES} from "../constants.mjs";

export const CONFIG_SCHEMA = 1;
export const ACCESS_KEYS_BUILTIN = Object.freeze(["config"]);
const ALL_ROLES = [ROLES.PLAYER, ROLES.TRUSTED, ROLES.ASSISTANT, ROLES.GAMEMASTER];

/** Tool option defaults, by tool id. Tools add theirs with registerToolDefaults (kept here so migration knows every key). */
const TOOL_DEFAULTS = {
  "gm-screen": {postMode: "whisper"},
};

const TOOL_NORMALIZERS = {};

/** A tool's option defaults; `normalize` (optional) cleans a merged value (enums, ranges) during migration. */
export function registerToolDefaults(toolId, defaults, normalize = null) {
  TOOL_DEFAULTS[toolId] = {...defaults};
  if (normalize) TOOL_NORMALIZERS[toolId] = normalize;
}

export function toolDefaults(toolId) {
  return {...(TOOL_DEFAULTS[toolId] ?? {})};
}

export function defaultConfig() {
  const config = {
    schema: CONFIG_SCHEMA,
    access: {config: [ROLES.GAMEMASTER]},
    general: {developer: false, apiBase: DEFAULT_API_BASE, hotbarMacro: true},
  };
  for (const [id, d] of Object.entries(TOOL_DEFAULTS)) {
    config.access[id] = [ROLES.GAMEMASTER];                 // owner 2026-11-29: tools are GM-only until the GM allows more roles
    config[id] = {...d};
  }
  return config;
}

/** A clean role list: known roles only, unique, sorted, and always the Game Master (no one can lock the GM out). */
export function normalizeRoles(list) {
  const set = new Set((Array.isArray(list) ? list : []).map(Number).filter(r => ALL_ROLES.includes(r)));
  set.add(ROLES.GAMEMASTER);
  return [...set].sort((a, b) => a - b);
}

/**
 * Bring any stored value up to the current schema. Schema 0 is anything without a `schema` number (an empty object from a fresh
 * world, or a hand-edited value): its known keys are kept, the rest filled from the defaults, unknown values dropped.
 */
export function migrateConfig(raw) {
  const base = defaultConfig();
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const schema = Number.isInteger(src.schema) ? src.schema : 0;
  const out = {...base, schema: CONFIG_SCHEMA};
  let access = src.access && typeof src.access === "object" ? src.access : {};
  if (schema === 0 && src.playersMayOpen !== undefined && access["gm-screen"] === undefined) {
    // An early draft's flat flag: "players may open the GM Screen".
    access = {...access, "gm-screen": src.playersMayOpen ? ALL_ROLES : [ROLES.GAMEMASTER]};
  }
  out.access = {};
  for (const key of new Set([...Object.keys(base.access), ...Object.keys(access)])) {
    out.access[key] = normalizeRoles(access[key] ?? base.access[key]);
  }
  const g = src.general && typeof src.general === "object" ? src.general : {};
  out.general = {
    developer: !!g.developer,
    apiBase: typeof g.apiBase === "string" && /^https?:\/\//i.test(g.apiBase.trim()) ? g.apiBase.trim() : DEFAULT_API_BASE,
    hotbarMacro: g.hotbarMacro === undefined ? true : !!g.hotbarMacro,
  };
  for (const id of Object.keys(TOOL_DEFAULTS)) {
    const have = src[id] && typeof src[id] === "object" ? src[id] : {};
    const merged = {...base[id]};
    for (const k of Object.keys(merged)) if (have[k] !== undefined && typeof have[k] === typeof merged[k]) merged[k] = have[k];
    out[id] = TOOL_NORMALIZERS[id] ? TOOL_NORMALIZERS[id](merged) : merged;
  }
  const gs = out["gm-screen"];
  if (!["whisper", "public"].includes(gs.postMode)) gs.postMode = "whisper";
  return out;
}

/** May a user of `role` open `key` ("config" or a tool id)? The Game Master always may. */
export function canAccess(config, key, role) {
  if (Number(role) >= ROLES.GAMEMASTER) return true;
  const list = config?.access?.[key] ?? [ROLES.GAMEMASTER];
  return list.includes(Number(role));
}

/** The API base the data client should use: the developer address only while developer mode is on. */
export function effectiveApiBase(config) {
  return config?.general?.developer ? config.general.apiBase || DEFAULT_API_BASE : DEFAULT_API_BASE;
}
