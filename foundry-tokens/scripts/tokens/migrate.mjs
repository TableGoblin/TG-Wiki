// Moving over from PF2e Table Goblin Tools 0.6.0, which carried the creature tokens before this module did.
//
//   * importOldSettings(): once per world (a GM's client), copy the old module's creature-token options -- stored in its world
//     setting "pf2e-table-goblin-tools.config" under "creature-tokens" (auto, actor, folder) and its access list -- into this
//     module's own settings. Read straight from Foundry's stored world settings, so it works whether or not the old module is still
//     installed, and it never writes anything of the old module's.
//   * scanPaths() / fixPaths(): the one-time path fix a GM starts from this module's settings (dry run first). The old module saved
//     images in the Data folder (TableGoblinTokens/ by default), which an update doesn't touch, so most worlds need nothing. It
//     rewrites the two kinds of path that can break: a module-folder path (modules/pf2e-table-goblin-tools/.../<stem>.webp) and the
//     site URL the old module fell back to when an upload failed (https://tablegoblin.com/creature-tokens/<stem>.webp). Each becomes
//     the saved copy in this module's folder (downloaded first when missing). World actors (portrait, prototype token), tokens on
//     the world's scenes, and the actors and scenes in unlocked world compendiums.

import {MODULE_ID, ROLES} from "../constants.mjs";
import {services} from "../services.mjs";
import {imageFor, tokenData, tokensConfig} from "./token-art.mjs";
import {fileName, normalizeTokensConfig} from "./token-rules.mjs";

export const OLD_MODULE_ID = "pf2e-table-goblin-tools";
export const IMPORT_FLAG = "importedOldSettings";

// ---------------------------------------------------------------------------------------------------- old settings

/** The raw stored value of a world setting, parsed; null when there is none. Doesn't need the owning module to be installed. */
export function storedWorldSetting(key, storage = globalThis.game?.settings?.storage?.get?.("world")) {
  if (!storage) return null;
  let doc = null;
  try {
    doc = storage.getSetting?.(key) ?? [...(storage.contents ?? storage)].find(s => s?.key === key) ?? null;
  } catch {
    return null;
  }
  let v = doc?.value ?? doc?._source?.value ?? null;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return null; }
  }
  return v && typeof v === "object" ? v : null;
}

/** This module's options from the old module's stored config, or null when it had none. */
export function oldTokenOptions(oldConfig) {
  const c = oldConfig?.["creature-tokens"];
  const roles = oldConfig?.access?.["creature-tokens"];
  if ((!c || typeof c !== "object") && !Array.isArray(roles)) return null;
  const allowed = (Array.isArray(roles) ? roles : []).map(Number).filter(r => Object.values(ROLES).includes(r));
  return normalizeTokensConfig({...(c ?? {}), role: allowed.length ? Math.min(...allowed) : ROLES.GAMEMASTER});
}

/** Once per world: copy the old options over (the GM who runs it needs permission to change world settings). */
export async function importOldSettings({storage} = {}) {
  const game = globalThis.game;
  if (!game?.user?.isGM || game.settings.get(MODULE_ID, IMPORT_FLAG)) return null;
  const opts = oldTokenOptions(storedWorldSetting(`${OLD_MODULE_ID}.config`, storage));
  if (opts) {
    for (const [k, v] of Object.entries(opts)) await services.setConfig(k, v);
  }
  await game.settings.set(MODULE_ID, IMPORT_FLAG, true);
  return opts;
}

// ---------------------------------------------------------------------------------------------------- the path fix

const OLD_MODULE_PATH = /^\/?modules\/pf2e-table-goblin-tools\/(?:[^?#]*\/)?([^/?#]+)\.webp(?:[?#].*)?$/i;
const SITE_PATH = /^https?:\/\/(?:www\.)?tablegoblin\.com\/creature-tokens\/([^/?#]+)\.webp(?:[?#].*)?$/i;

/** The token stem an old path names, or null when the path isn't one this fix rewrites. */
export function oldStem(src) {
  const s = String(src ?? "").trim();
  const m = OLD_MODULE_PATH.exec(s) ?? SITE_PATH.exec(s);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

function packLabel(pack) {
  return pack?.metadata?.label ?? pack?.title ?? pack?.collection ?? "?";
}

/** World compendiums this GM may change: Actor or Scene packs, unlocked, belonging to the world. */
export function writablePacks(packs = globalThis.game?.packs ?? []) {
  return [...packs].filter(p => ["Actor", "Scene"].includes(p?.documentName ?? p?.metadata?.type)
    && !p.locked && (p.metadata?.packageType ?? "world") === "world");
}

/**
 * Every image this fix would change: [{doc, field, from, stem, where}] (`doc` is the document to update, `field` its update key).
 * Only stems the token list knows are included.
 */
export async function scanPaths({index = null, packs = null} = {}) {
  index ??= await tokenData();
  const out = [];
  if (!index) return out;
  const known = stem => index.byStem?.has(stem);
  const consider = (doc, field, from, where) => {
    const stem = oldStem(from);
    if (stem && known(stem)) out.push({doc, field, from, stem, where});
  };
  const actor = (a, where) => {
    consider(a, "img", a.img, `${where}${a.name}`);
    consider(a, "prototypeToken.texture.src", a.prototypeToken?.texture?.src, `${where}${a.name} (prototype token)`);
  };
  const scene = (s, where) => {
    for (const tok of s.tokens ?? []) consider(tok, "texture.src", tok.texture?.src, `${where}${s.name}: ${tok.name ?? "token"}`);
  };
  for (const a of globalThis.game?.actors ?? []) actor(a, "");
  for (const s of globalThis.game?.scenes ?? []) scene(s, "");
  for (const pack of packs ?? writablePacks()) {
    let docs = [];
    try { docs = await pack.getDocuments(); } catch { continue; }
    const where = `${packLabel(pack)} / `;
    for (const d of docs) (pack.documentName === "Scene" || d.documentName === "Scene" ? scene : actor)(d, where);
  }
  return out;
}

/** The path a found image would get (the saved copy in this module's folder). */
export function newPath(index, stem, folder = tokensConfig().folder) {
  return `${folder}/${fileName(index, stem)}`;
}

/**
 * Run the fix: each image is saved in the folder first (downloaded when missing), then the document is updated. An image that can't
 * be saved locally is left as it is (counted in `skipped`).
 * @returns {Promise<{changed: number, skipped: number, downloaded: number}>}
 */
export async function fixPaths({index = null, found = null} = {}) {
  index ??= await tokenData();
  const result = {changed: 0, skipped: 0, downloaded: 0};
  if (!index) return result;
  found ??= await scanPaths({index});
  const seen = new Set();
  for (const f of found) {
    const {src, downloaded} = await imageFor(index, f.stem);
    if (downloaded && !seen.has(f.stem)) result.downloaded++;
    seen.add(f.stem);
    if (/^https?:/i.test(src)) {
      result.skipped++;
      continue;
    }
    await f.doc.update({[f.field]: src});
    result.changed++;
  }
  return result;
}
