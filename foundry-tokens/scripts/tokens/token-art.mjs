// Creature tokens in Foundry: Table Goblin's token art on creatures that still show a DEFAULT icon -- never
// over art a GM chose or an art module supplied. Free. The rules are token-rules.mjs.
//
//   * placing (setting "auto", off by default): when a GM places an NPC token whose image is a default icon, the token gets the
//     creature's art; with "actor" on, its world actor's portrait and prototype token too, each only while still default.
//   * applyWorld(): a GM's one-click pass over the world's NPC actors and the NPC tokens on its scenes (default icons only).
//   * images: fetched from tablegoblin.com once and saved in the user Data folder (the folder setting, "TableGoblinTokens" by default,
//     shared by every world) through Foundry's file upload, so scenes work offline. A file already there is never fetched again; if
//     the upload fails the image is used from the site instead.

import {MODULE_ID} from "../constants.mjs";
import {services} from "../services.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {DATASET, fileName, findToken, isDefaultArt, normalizeTokensConfig, remoteUrl, tokenIndex} from "./token-rules.mjs";

export function tokensConfig() {
  return normalizeTokensConfig(services.getConfig());
}

// ---------------------------------------------------------------------------------------------------- data

let unavailableAt = 0;

/** The token index for this session, or null (no data reachable; asked again after 10 minutes). */
export async function tokenData() {
  if (!services.data) return null;
  if (unavailableAt && Date.now() - unavailableAt < 600000) return null;
  try {
    const idx = tokenIndex(await services.data.get(DATASET));
    if (!idx?.tokens?.length) throw new Error("no tokens");
    return idx;
  } catch {
    unavailableAt = Date.now();
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------- default icons at runtime

/** Default images Foundry and the system report at runtime (beside token-rules' fixed list). */
export function runtimeDefaults(actor = null) {
  const out = [globalThis.CONST?.DEFAULT_TOKEN];
  const cls = actor?.constructor ?? globalThis.CONFIG?.Actor?.documentClass;
  out.push(cls?.DEFAULT_ICON);
  try {
    const art = cls?.getDefaultArtwork?.(actor?.toObject?.() ?? {type: "npc"});
    out.push(art?.img, art?.texture?.src);
  } catch { /* the system has none */ }
  return out.filter(x => typeof x === "string" && x);
}

const isDefault = (src, actor) => isDefaultArt(src, runtimeDefaults(actor));

/** The compendium documents an actor came from (newest field first). */
export function actorSources(actor) {
  return [actor?._stats?.compendiumSource, actor?.flags?.core?.sourceId, actor?.sourceId].filter(s => typeof s === "string" && s);
}

/** An art module (or the system's art mapping) has its own image for this compendium creature: leave it alone. */
function hasMappedArt(sources) {
  const art = globalThis.game?.compendiumArt;
  if (!art?.get) return false;
  return sources.some(s => { try { return !!art.get(s); } catch { return false; } });
}

function isCreature(actor) {
  return actor?.type === "npc";
}

const resolved = new Map();       // compendium source -> its creature's Table Goblin id, or null (this session; also the world setting)

/** Look up these compendium sources on Table Goblin's service, once each: record ids only, never names. */
async function resolveSources(sources) {
  const want = [...new Set(sources)].filter(s => !resolved.has(s));
  if (!want.length) return;
  let got;
  try { got = await services.ids.resolve(want); } catch { return; }
  for (const s of want) if (got.has(s)) resolved.set(s, got.get(s)?.tg ?? null);
}

/** Look up the compendium sources of these actors (and their world actors) on Table Goblin's service, once each: record ids only,
 *  never names. Call before tokenFor. */
export async function resolveActors(actors) {
  await resolveSources(actors.filter(Boolean).flatMap(a => actorSources(a)));
}

/** The art for the creature these actors came from, by the Table Goblin id of their compendium record (looked up first), or null.
 *  For an image that already links Table Goblin art under a file name from before the files were named by id (migrate.mjs). */
export async function tokenForActors(index, actors) {
  const sources = actors.filter(Boolean).flatMap(a => actorSources(a));
  if (!index || !sources.length) return null;
  await resolveSources(sources);
  return findToken(index, {tgIds: sources.map(s => resolved.get(s)).filter(Boolean)});
}

/** The art for an actor (token actor or world actor), or null: an NPC with a match and no art module mapping. Matches only by the
 *  Table Goblin id of the compendium record it came from (resolveActors first). */
export function tokenFor(index, actor, base = null) {
  if (!index || !isCreature(actor ?? base)) return null;
  const sources = [...actorSources(actor), ...actorSources(base)];
  if (hasMappedArt(sources)) return null;
  return findToken(index, {tgIds: sources.map(s => resolved.get(s)).filter(Boolean)});
}

// ---------------------------------------------------------------------------------------------------- saving images

const saved = new Map();          // "<folder>/<file>" -> Promise of the path to use (local or remote)
const listings = new Map();       // folder -> Promise of Set(file names there)

function filePicker() {
  return globalThis.foundry?.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation
    ?? globalThis.FilePicker ?? null;
}

function baseName(p) {
  const s = String(p ?? "").split("/").pop();
  try { return decodeURIComponent(s); } catch { return s; }
}

/** The file names already in the folder (made when missing). */
function listing(FP, folder) {
  if (!listings.has(folder)) {
    listings.set(folder, (async () => {
      try {
        const r = await FP.browse("data", folder);
        return new Set((r?.files ?? []).map(baseName));
      } catch {
        try { await FP.createDirectory("data", folder, {}); } catch { /* already there, or not allowed: the upload decides */ }
        return new Set();
      }
    })());
  }
  return listings.get(folder);
}

/** May this user upload files (Foundry's "Upload New Files" permission)? */
function canUpload() {
  const u = globalThis.game?.user;
  return !!(u?.isGM || u?.can?.("FILES_UPLOAD"));
}

/**
 * The path to use for a token's image: the saved copy in the folder, saving it first when missing. Falls back to the site's URL when
 * the file can't be saved (no upload permission, an upload error, no file API).
 * @returns {Promise<{src: string, downloaded: boolean}>}
 */
export function imageFor(index, stem, folder = tokensConfig().folder) {
  const file = fileName(index, stem);
  const key = `${folder}/${file}`;
  if (!saved.has(key)) {
    const remote = remoteUrl(index, stem, services.data?.apiBase);
    saved.set(key, (async () => {
      const FP = filePicker();
      if (!FP?.upload || !canUpload()) return {src: remote, downloaded: false};
      try {
        const have = await listing(FP, folder);
        if (have.has(file)) return {src: key, downloaded: false};
        const res = await fetch(remote, {credentials: "omit", mode: "cors"});
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const upload = new File([blob], file, {type: blob.type || "image/webp"});
        const r = await FP.upload("data", folder, upload, {}, {notify: false});
        if (!r || r.status === "error" || r === false) throw new Error(r?.message ?? "upload refused");
        have.add(file);
        return {src: typeof r.path === "string" && r.path ? r.path : key, downloaded: true};
      } catch (err) {
        console.warn(`${MODULE_ID} | token image ${file} not saved (${err?.message ?? err}); using the site's copy`);
        saved.delete(key);                     // try again next time
        return {src: remote, downloaded: false};
      }
    })());
  }
  return saved.get(key);
}

// ---------------------------------------------------------------------------------------------------- applying

/** The changes that give a world actor the art: its portrait and prototype token, each only while default. */
function actorChanges(actor, src) {
  const out = {};
  if (isDefault(actor?.img, actor)) out.img = src;
  if (isDefault(actor?.prototypeToken?.texture?.src, actor)) out["prototypeToken.texture.src"] = src;
  return out;
}

/** The world actor behind a token (only a world actor; a compendium or synthetic one is never written). */
function worldActor(token) {
  const id = token?.actorId ?? token?.actor?.id;
  const a = id ? globalThis.game?.actors?.get?.(id) : null;
  return a ?? null;
}

/**
 * Give one placed token (and, with `actor`, its world actor) the art when its image is default. Resolves to
 * {token: bool, actor: bool, downloaded: bool} or null when nothing matched.
 */
export async function applyToToken(token, {actor = tokensConfig().actor, index = null} = {}) {
  index ??= await tokenData();
  if (!index || !token) return null;
  const base = worldActor(token);
  const tokActor = token.actor ?? base;
  if (!isCreature(tokActor ?? base)) return null;
  const tokenDefault = isDefault(token.texture?.src, tokActor);
  const changes = actor && base ? actorChanges(base, "") : {};
  if (!tokenDefault && !Object.keys(changes).length) return null;
  await resolveActors([tokActor, base].filter(Boolean));
  const hit = tokenFor(index, tokActor, base);
  if (!hit) return null;
  const {src, downloaded} = await imageFor(index, hit.stem);
  const out = {token: false, actor: false, downloaded};
  if (tokenDefault && isDefault(token.texture?.src, tokActor)) {        // still default after the wait
    await token.update({"texture.src": src});
    out.token = true;
  }
  if (actor && base) {
    const now = actorChanges(base, src);
    if (Object.keys(now).length) {
      await base.update(now);
      out.actor = true;
    }
  }
  return out;
}

/** Give one world actor the art (portrait and prototype token, each only when default). True when it changed. */
export async function applyToActor(actor, {index = null} = {}) {
  index ??= await tokenData();
  if (!index || !isCreature(actor)) return false;
  if (!Object.keys(actorChanges(actor, "")).length) return false;
  await resolveActors([actor]);
  const hit = tokenFor(index, actor);
  if (!hit) return false;
  const {src} = await imageFor(index, hit.stem);
  const changes = actorChanges(actor, src);
  if (!Object.keys(changes).length) return false;
  await actor.update(changes);
  return true;
}

/** What applyWorld would change: {actors: [actor], tokens: [token]} -- NPCs with a default icon and a Table Goblin token. */
export async function worldCandidates(index = null) {
  index ??= await tokenData();
  const out = {actors: [], tokens: [], index};
  if (!index) return out;
  const tokens = [...(globalThis.game?.scenes ?? [])].flatMap(scene => [...(scene.tokens ?? [])]);
  await resolveActors([...(globalThis.game?.actors ?? []), ...tokens.flatMap(tk => [tk.actor, worldActor(tk)])].filter(Boolean));
  for (const actor of globalThis.game?.actors ?? []) {
    if (Object.keys(actorChanges(actor, "")).length && tokenFor(index, actor)) out.actors.push(actor);
  }
  for (const scene of globalThis.game?.scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      const tokActor = token.actor ?? worldActor(token);
      if (isDefault(token.texture?.src, tokActor) && tokenFor(index, tokActor, worldActor(token))) out.tokens.push(token);
    }
  }
  return out;
}

/** Ask a GM to confirm (Foundry's DialogV2); no dialog class (the harness) = yes. */
async function confirm(title, text) {
  const D = globalThis.foundry?.applications?.api?.DialogV2;
  if (!D?.confirm) return true;
  try {
    return !!(await D.confirm({window: {title}, content: `<p>${esc(text)}</p>`, rejectClose: false}));
  } catch {
    return false;
  }
}

/**
 * The one-click pass (GMs): every NPC actor in the world and every NPC token on its scenes whose image is still a default icon and
 * that has a Table Goblin token. Asks first (unless {confirm: false}); tells the GM what changed.
 * @returns {Promise<{actors: number, tokens: number, downloaded: number, cancelled?: boolean}|null>}
 */
export async function applyWorld({ask = true} = {}) {
  if (!globalThis.game?.user?.isGM) {
    services.notify("warn", "Tokens.GmOnly");
    return null;
  }
  const index = await tokenData();
  if (!index) {
    services.notify("warn", "Tokens.Unavailable");
    return null;
  }
  const c = await worldCandidates(index);
  if (!c.actors.length && !c.tokens.length) {
    services.notify("info", "Tokens.NothingToDo");
    return {actors: 0, tokens: 0, downloaded: 0};
  }
  if (ask && !(await confirm(t("Tokens.ApplyTitle"), t("Tokens.ApplyAsk", {actors: c.actors.length, tokens: c.tokens.length})))) {
    return {actors: 0, tokens: 0, downloaded: 0, cancelled: true};
  }
  const result = {actors: 0, tokens: 0, downloaded: 0};
  const seen = new Set();
  for (const actor of c.actors) {
    const hit = tokenFor(index, actor);
    const {src, downloaded} = await imageFor(index, hit.stem);
    if (downloaded && !seen.has(hit.stem)) result.downloaded++;
    seen.add(hit.stem);
    const changes = actorChanges(actor, src);
    if (Object.keys(changes).length) {
      await actor.update(changes);
      result.actors++;
    }
  }
  for (const token of c.tokens) {
    const tokActor = token.actor ?? worldActor(token);
    const hit = tokenFor(index, tokActor, worldActor(token));
    const {src, downloaded} = await imageFor(index, hit.stem);
    if (downloaded && !seen.has(hit.stem)) result.downloaded++;
    seen.add(hit.stem);
    if (isDefault(token.texture?.src, tokActor)) {
      await token.update({"texture.src": src});
      result.tokens++;
    }
  }
  services.notify("info", "Tokens.Applied", result);
  return result;
}

// ---------------------------------------------------------------------------------------------------- the placing hook

function onCreateToken(token, _options, userId) {
  if (userId !== globalThis.game?.user?.id || !globalThis.game?.user?.isGM) return;   // the GM who placed it acts, once
  const cfg = tokensConfig();
  if (!cfg.auto) return;
  applyToToken(token, {actor: cfg.actor}).catch(err => console.warn(`${MODULE_ID} | token art`, err));
}

export function installTokenHooks() {
  Hooks.on("createToken", onCreateToken);
}

/** Test helper: forget this session's saved-file answers and the data's availability. */
export function _resetTokenArt() {
  saved.clear();
  resolved.clear();
  listings.clear();
  unavailableAt = 0;
}
