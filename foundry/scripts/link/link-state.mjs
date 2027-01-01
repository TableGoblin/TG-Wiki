// The campaign link (VTT plan step V4), Foundry part: the settings, the status check at world ready and on the General tab, and the
// state every gate reads. The pure rules are in link-core.mjs.
//
// Settings (all hidden):
//   linkKeys   CLIENT  {[worldId]: "TGK-..."}  the GM key, in this browser only (world settings and user flags are readable by every
//                      player, so the key is never in either). Keyed by world: client settings are shared by every world served from
//                      the same address, and one key belongs to one world (a second world would take the link from the first).
//   linkStatus CLIENT  {[worldId]: cache}       link-core's applyResult cache (the last answer and the last try)
//   tableLink  WORLD   {tableKey, linked, premium, checkedAt}  written by a GM's client with a key; players' clients read it
//                      (the table key will let them translate; it can't ask for status).

import {MODULE_ID, TRANSLATOR_SERVICE_URL} from "../constants.mjs";
import {applyResult, effectiveLink, effectiveWorldLink, isValidKey, normalizeKey, requestStatus, tableKeyFor,
  worldRecord} from "./link-core.mjs";

export const LINK_KEYS_SETTING = "linkKeys";
export const LINK_STATUS_SETTING = "linkStatus";
export const TABLE_LINK_SETTING = "tableLink";
/** An automatic check (world ready, panel open) is skipped when the last try is this recent; Check now always asks. */
export const AUTO_CHECK_GAP_MS = 60 * 1000;

/** Swappable for the harness: the fetch, the service address and the clock. */
export const linkDeps = {
  fetchFn: (...args) => globalThis.fetch(...args),
  baseUrl: TRANSLATOR_SERVICE_URL,
  now: () => Date.now(),
};

export function registerLinkSettings({onWorldChange = () => {}, onClientChange = () => {}} = {}) {
  const scopes = CONST.SETTING_SCOPES ?? {};
  const client = scopes.CLIENT ?? "client";
  game.settings.register(MODULE_ID, LINK_KEYS_SETTING, {scope: client, config: false, type: Object, default: {}, onChange: onClientChange});
  game.settings.register(MODULE_ID, LINK_STATUS_SETTING, {scope: client, config: false, type: Object, default: {}, onChange: onClientChange});
  game.settings.register(MODULE_ID, TABLE_LINK_SETTING, {scope: scopes.WORLD ?? "world", config: false, type: Object, default: {},
    onChange: onWorldChange});
}

const read = key => {
  try { return game.settings.get(MODULE_ID, key) ?? {}; } catch { return {}; }
};

export function worldId() {
  return game.world?.id ?? null;
}

/** This browser's key for this world, or "". */
export function clientKey() {
  const id = worldId();
  return id ? normalizeKey(read(LINK_KEYS_SETTING)[id]) : "";
}

export function clientCache() {
  const id = worldId();
  return id ? read(LINK_STATUS_SETTING)[id] ?? null : null;
}

export function worldLink() {
  return read(TABLE_LINK_SETTING);
}

const isGM = () => !!game.user?.isGM;
const canWriteWorld = () => isGM() && !!game.user?.can?.("SETTINGS_MODIFY");

async function writeClient(key, value) {
  const id = worldId();
  const all = {...read(key)};
  if (value === null) delete all[id];
  else all[id] = value;
  await game.settings.set(MODULE_ID, key, all);
}

async function writeWorld(record) {
  if (!canWriteWorld()) return false;
  if (JSON.stringify(worldLink()) === JSON.stringify(record)) return false;
  await game.settings.set(MODULE_ID, TABLE_LINK_SETTING, record);
  return true;
}

/** The link the gates use: this browser's own answer when it has a key, else the world's (written by a GM's client). */
export function currentLink(now = linkDeps.now()) {
  if (clientKey()) return effectiveLink(clientCache(), now);
  return effectiveWorldLink(worldLink(), now);
}

let inflight = null;

/**
 * Ask the service about this browser's key (GM clients only). force: false skips when the last try is under AUTO_CHECK_GAP_MS old.
 * Resolves to the link-core result, or null when nothing was asked. Writes the client cache and the world setting.
 */
export function checkLink({force = false} = {}) {
  if (inflight) return inflight;
  const key = clientKey();
  const id = worldId();
  if (!isGM() || !key || !id) return Promise.resolve(null);
  const last = clientCache()?.lastTry?.at;
  if (!force && Number.isFinite(last) && linkDeps.now() - last < AUTO_CHECK_GAP_MS) return Promise.resolve(null);
  inflight = (async () => {
    const tableKey = await tableKeyFor(key);
    const result = await requestStatus({key, worldId: id, fetchFn: linkDeps.fetchFn, baseUrl: linkDeps.baseUrl, now: linkDeps.now});
    if (clientKey() !== key) return null;                  // unlinked or replaced while asking: drop the answer
    const cache = applyResult(clientCache(), result, tableKey);
    await writeClient(LINK_STATUS_SETTING, cache);
    try { await writeWorld(worldRecord(tableKey, cache, linkDeps.now())); } catch (err) { console.warn(`${MODULE_ID} | link world setting`, err); }
    return result;
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Save a pasted key in this browser (GMs), write the table key to the world, then check. {ok, reason?, result?} */
export async function saveKey(raw) {
  if (!isGM()) return {ok: false, reason: "Link.GmOnly"};
  if (!worldId()) return {ok: false, reason: "Link.NoWorld"};
  if (!isValidKey(raw)) return {ok: false, reason: "Link.BadKey"};
  const key = normalizeKey(raw);
  if (key !== clientKey()) {
    await writeClient(LINK_KEYS_SETTING, key);
    await writeClient(LINK_STATUS_SETTING, null);           // a new key never borrows the old key's answer
    const tableKey = await tableKeyFor(key);
    try { await writeWorld(worldRecord(tableKey, null)); } catch (err) { console.warn(`${MODULE_ID} | link world setting`, err); }
  }
  const result = await checkLink({force: true});
  return {ok: true, result};
}

/** Forget this browser's key for this world, and clear the world's table key (another linked GM browser writes it again on load). */
export async function unlink() {
  if (!worldId()) return false;
  await writeClient(LINK_KEYS_SETTING, null);
  await writeClient(LINK_STATUS_SETTING, null);
  try { await writeWorld({}); } catch (err) { console.warn(`${MODULE_ID} | link world setting`, err); }
  return true;
}

/** The link key this client may send with id lookups (data/tg-ids.mjs), only for the higher limits: the GM key in a GM's browser
 *  ({gm: true}), else the world's table key while the world is linked, else null (an unlinked world: the same lookups, keyless). */
export function idCredentials() {
  const id = worldId();
  if (!id) return null;
  const key = clientKey();
  if (key && isGM()) return {key, worldId: id, gm: true};
  const w = worldLink();
  return w?.linked && typeof w.tableKey === "string" && w.tableKey ? {key: w.tableKey, worldId: id, gm: false} : null;
}

/** World ready, on a GM's client with a key: check, then say plainly if the link moved here or the key is no longer known. */
export async function linkOnReady(notify = () => {}) {
  if (!isGM() || !clientKey()) return null;
  const result = await checkLink();
  if (result?.kind === "linked" && result.worldChanged) notify("info", "Link.Moved");
  else if (result?.kind === "not_linked") notify("warn", "Link.NotLinkedNotice");
  return result;
}
