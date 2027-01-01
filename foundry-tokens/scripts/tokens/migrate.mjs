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
//   * Token files named by id (the Table Goblin id switch): the site's images are now named by Table Goblin id (creature-tokens/tg-t-271903.webp) and the
//     old file names (creature-tokens/goblin_warrior.webp) are gone. An image that still names an old file is moved onto the new one
//     through the creature it belongs to: the compendium record the actor came from is looked up on Table Goblin's service (record ids
//     only, as for placing art), never by the old file name. fixOldSiteLinks() does this by itself at every world load (one GM; world
//     actors and scenes, site links only); the path fix window also covers old module paths and unlocked world compendiums. An image
//     whose actor has no compendium source can't be matched: it is left as it is (the GM picks new art in the window).

import {MODULE_ID, ROLES} from "../constants.mjs";
import {services} from "../services.mjs";
import {imageFor, tokenData, tokenForActors, tokensConfig} from "./token-art.mjs";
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

/** The stem a site URL names (https://tablegoblin.com/creature-tokens/<stem>.webp), or null. */
export function siteStem(src) {
  const m = SITE_PATH.exec(String(src ?? "").trim());
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

const TOKEN_ID = /^tg-t-[1-9][0-9]{5}$/;

function packLabel(pack) {
  return pack?.metadata?.label ?? pack?.title ?? pack?.collection ?? "?";
}

/** World compendiums this GM may change: Actor or Scene packs, unlocked, belonging to the world. */
export function writablePacks(packs = globalThis.game?.packs ?? []) {
  return [...packs].filter(p => ["Actor", "Scene"].includes(p?.documentName ?? p?.metadata?.type)
    && !p.locked && (p.metadata?.packageType ?? "world") === "world");
}

/** The world actor behind a placed token, if any. */
function tokenWorldActor(tok) {
  const id = tok?.actorId ?? tok?.actor?.id;
  return id ? globalThis.game?.actors?.get?.(id) ?? null : null;
}

/**
 * Every image this fix would change: [{doc, field, from, stem, where, renamed}] (`doc` is the document to update, `field` its update
 * key, `renamed`: the image names a file from before the files were named by id). A stem the token list has is kept; an older file
 * name is matched through the creature the image belongs to (its compendium record, on Table Goblin's service), never by the name.
 * `siteOnly`: only links to the site (not old module paths).
 */
export async function scanPaths({index = null, packs = null, siteOnly = false} = {}) {
  index ??= await tokenData();
  const out = [];
  if (!index) return out;
  const pending = [];
  let seq = 0;
  const consider = (doc, field, from, where, actors) => {
    const stem = siteOnly ? siteStem(from) : oldStem(from);
    if (!stem) return;
    const i = seq++;
    if (index.byStem?.has(stem)) {
      out.push({doc, field, from, stem, where, renamed: false, i});
    } else if (!TOKEN_ID.test(stem)) {
      pending.push(tokenForActors(index, actors).then(hit => {
        if (hit) out.push({doc, field, from, stem: hit.stem, where, renamed: true, i});
      }));
    }
  };
  const actor = (a, where) => {
    consider(a, "img", a.img, `${where}${a.name}`, [a]);
    consider(a, "prototypeToken.texture.src", a.prototypeToken?.texture?.src, `${where}${a.name} (prototype token)`, [a]);
  };
  const scene = (s, where) => {
    for (const tok of s.tokens ?? []) {
      consider(tok, "texture.src", tok.texture?.src, `${where}${s.name}: ${tok.name ?? "token"}`, [tok.actor, tokenWorldActor(tok)]);
    }
  };
  for (const a of globalThis.game?.actors ?? []) actor(a, "");
  for (const s of globalThis.game?.scenes ?? []) scene(s, "");
  for (const pack of packs ?? writablePacks()) {
    let docs = [];
    try { docs = await pack.getDocuments(); } catch { continue; }
    const where = `${packLabel(pack)} / `;
    for (const d of docs) (pack.documentName === "Scene" || d.documentName === "Scene" ? scene : actor)(d, where);
  }
  await Promise.all(pending);
  return out.sort((a, b) => a.i - b.i).map(({i, ...f}) => f);
}

/** The path a found image would get (the saved copy in this module's folder). */
export function newPath(index, stem, folder = tokensConfig().folder) {
  return `${folder}/${fileName(index, stem)}`;
}

/**
 * Run the fix: each image is saved in the folder first (downloaded when missing), then the document is updated. An image that can't
 * be saved locally is left as it is (counted in `skipped`) -- except one naming an old site file, which moves onto the new file's
 * site URL (the old one no longer exists).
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
    if (/^https?:/i.test(src) && !f.renamed) {
      result.skipped++;
      continue;
    }
    await f.doc.update({[f.field]: src});
    result.changed++;
  }
  return result;
}

/**
 * At world load (one GM): site-linked images that name a file from before the files were named by id move onto the new file (saved
 * locally first, as fixPaths does). World actors and scenes only; nothing is sent unless such an image is found.
 * @returns {Promise<{changed: number, skipped: number, downloaded: number}>}
 */
export async function fixOldSiteLinks({index = null} = {}) {
  const none = {changed: 0, skipped: 0, downloaded: 0};
  const hasOld = src => {
    const stem = siteStem(src);
    return !!stem && !TOKEN_ID.test(stem);
  };
  const srcs = [...(globalThis.game?.actors ?? [])].flatMap(a => [a.img, a.prototypeToken?.texture?.src])
    .concat([...(globalThis.game?.scenes ?? [])].flatMap(s => [...(s.tokens ?? [])].map(t => t.texture?.src)));
  if (!srcs.some(hasOld)) return none;
  index ??= await tokenData();
  if (!index) return none;
  const found = (await scanPaths({index, packs: [], siteOnly: true})).filter(f => f.renamed);
  return found.length ? fixPaths({index, found}) : none;
}
