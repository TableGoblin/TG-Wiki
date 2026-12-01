// Towns & Shops, the pure part (plan F12-F13; owner 2026-11-29): roll a town with the site's own generator (vendored town-gen.mjs on
// town-tables.json -- the same seed and picks give the same town, shops, vendors and services as the site's Town builder and the bot),
// stock each shop's shelves from town-loot-<system>.json with a SEEDED draw (the site page shelves with Math.random; here the seed
// decides everything, so a seed always gives the same town and the same shelves), and build the journal / actor HTML. No Foundry
// globals: the browser harness runs all of it.

import TGRandom from "../vendor/tg-random.mjs";
import TGTownGen from "../vendor/town-gen.mjs";
import {OWNERSHIP} from "../constants.mjs";
import {esc} from "../util/html.mjs";

export const TOOL_ID = "towns";
export const SIZES = Object.freeze(["village", "town", "city", "metropolis"]);
/** The site's size -> level range (town-gen SIZE_LEVELS). */
export const SIZE_LEVELS = Object.freeze({village: [0, 1], town: [2, 4], city: [5, 9], metropolis: [10, 20]});
export const KINDS = Object.freeze(["general", "weaponsmith", "armorer", "alchemist", "jeweller", "magic", "services"]);
export const DEFAULTS = Object.freeze({size: "town", theme: ""});

/** Settings-tab defaults, cleaned: size one of SIZES or "" (any, from the seed); theme a string (checked against the tables later). */
export function normalizeTownConfig(c) {
  const out = {...DEFAULTS, ...(c && typeof c === "object" ? c : {})};
  if (out.size !== "" && !SIZES.includes(out.size)) out.size = DEFAULTS.size;
  out.theme = typeof out.theme === "string" ? out.theme : "";
  return {size: out.size, theme: out.theme};
}

/** FNV-1a 32-bit over UTF-8, 8 lowercase hex digits: the pack hash of a key (D3183; "" -> 811c9dc5, "a" -> e40c292c). */
export function fnv1a8(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(text ?? ""))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** "<system>:<pack hash>.<_id>" -> {system, hash, id}, or null for anything else (a null key: a bot-built item). */
export function parseKey(key) {
  const m = /^(pf2e|sf2e):([0-9a-f]{8})\.([A-Za-z0-9]{16})$/.exec(String(key ?? ""));
  return m ? {system: m[1], hash: m[2], id: m[3]} : null;
}

function forSystem(row, system) {
  return !row?.sys || !row.sys.length || row.sys.includes(system);
}

/** The pickers' choices for a system, from town-tables (themes, biomes, people buckets) -- the site's lists. */
export function pickerOptions(tables, system) {
  const vocab = tables.vocab ?? {};
  const rows = kind => (vocab[kind] ?? []).filter(r => forSystem(r, system)).map(r => ({key: r.key, label: r.label}));
  const people = Object.entries(tables.buckets ?? {})
    .filter(([, row]) => (row[system] ?? []).length)
    .map(([key, row]) => ({key, label: row.label ?? key}));
  return {sizes: SIZES.map(key => ({key})), themes: rows("themes"), biomes: rows("biomes"), people};
}

/** The level and size a roll uses: the picked size (or one from the seed), and a level in that size's range from the seed. */
export function resolveSizeLevel(seed, size) {
  const rng = new TGRandom(seed).fork("foundry/level");
  const s = SIZES.includes(size) ? size : rng.fork("size").pick(SIZES);
  const [lo, hi] = SIZE_LEVELS[s];
  return {size: s, level: rng.fork("level").between(lo, hi)};
}

/**
 * Roll a town. opts: {seed, size, theme, biome, people} -- all optional ("" = the site's "any"/"from the theme"). The seed is
 * canonicalized (or a fresh one is made); the town carries it, so the same seed and picks roll the same town again.
 */
export function rollTown(tables, loot, system, opts = {}) {
  const seed = TGRandom.canonicalSeed(opts.seed) || TGRandom.freshSeed();
  const picks = pickerOptions(tables, system);
  const valid = (list, v) => (v && list.some(r => r.key === v) ? v : "");
  const theme = valid(picks.themes, opts.theme);
  const biome = valid(picks.biomes, opts.biome);
  const people = opts.people === "mixed" ? "mixed" : valid(picks.people, opts.people);
  const {size, level} = resolveSizeLevel(seed, opts.size);
  const town = TGTownGen.rollTown(tables, seed, {systems: [system], level, size, theme, biome, people});
  town.shops.forEach((shop, i) => {
    shop.stock = stockShop(loot, shop, level, new TGRandom(seed).fork(`foundry/stock/${i}`), shelfPct(tables, shop));
  });
  town.picks = {size: SIZES.includes(opts.size) ? opts.size : "", theme, biome, people};
  const region = cleanRegion(opts.region);
  if (region) town.gmRegion = region;
  return town;
}

/** The wealth tier's shelf share (percent) for a shop. */
export function shelfPct(tables, shop) {
  return (tables.vocab?.wealth ?? []).find(w => w.key === shop.wealth)?.shelf_pct ?? 100;
}

/** The GM's own region name (the Options fold's Region field): trimmed, one line, at most 60 characters; "" when blank. */
export function cleanRegion(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
}

/** The owner's size words for titles (2026-12-01: "village, town, city, metro") -- the level stays hidden, the general range shows. */
export const SIZE_LABELS = Object.freeze({village: "Village", town: "Town", city: "City", metropolis: "Metro"});

/** The size a level falls in (SIZE_LEVELS, the generator's ladder); "" for no level. */
export function sizeForLevel(level) {
  if (level === undefined || level === null || level === "" || !Number.isFinite(Number(level))) return "";
  const n = Number(level);
  const hit = SIZES.find(s => SIZE_LEVELS[s][0] <= n && n <= SIZE_LEVELS[s][1]);
  return hit ?? (n > 20 ? "metropolis" : "village");
}

/** "Elderstead (Town)" -- the town's name with its size, as its Actors folder and journal entry are named (owner 2026-12-01; 0.3.1-0.5.3
 *  used the level, "Elderstead (Lv4)"). No known size or level: the name alone. */
export function townTitle(name, size, level) {
  const s = SIZE_LABELS[size] ? size : sizeForLevel(level);
  return s ? `${name} (${SIZE_LABELS[s]})` : String(name);
}

/** A title's 0.3.1-0.5.3 level suffix, and any title suffix the module writes. */
export const LEVEL_SUFFIX = /\s\(Lv\d+\)$/;
export const TITLE_SUFFIX = /\s\((?:Lv\d+|Village|Town|City|Metro)\)$/;
export const baseName = title => String(title ?? "").replace(TITLE_SUFFIX, "");

/** Region folders' colors: a fixed, readable palette (white sidebar text on each), picked by a stable hash of the region's name, so the
 *  same region has the same color in Journal and Actors and in every world (owner 2026-12-01). The root and town folders stay green. */
export const REGION_COLORS = Object.freeze(["#8e3b46", "#2f5d8a", "#8a6418", "#5b3f8c", "#1f6f68", "#9a4f1d", "#4f6b22", "#863b78",
  "#3d566e", "#6b4a2f"]);
export function regionColor(name) {
  return REGION_COLORS[parseInt(fnv1a8(String(name ?? "").trim().toLowerCase()), 16) % REGION_COLORS.length];
}

/** The law and vibe rows a town's notes use: their text found in the notes (or in an overview page's HTML). */
export function noteRows(tables, text) {
  const s = String(text ?? "");
  if (!s) return [];
  return ["vibe", "law"].flatMap(k => tables?.lines?.[k] ?? []).map(r => r.t).filter(t => t && (s.includes(t) || s.includes(esc(t))));
}

const REPEAT_TRIES = 8;

/**
 * Owner 2026-12-01: a new town avoids the law / vibe lines and the shop names other towns in the world already use, when the tables
 * have another. used: {lines: [row text], shops: [shop names]}. The notes are drawn again from a seed derived from the town's (the
 * generator's own per-piece roll), each clashing shop's name likewise; with no clash-free draw the town keeps what it rolled. Changes
 * only names and notes (shop kinds, vendors and shelves stay the seed's). Returns the town.
 */
export function avoidRepeats(tables, town, system, used = {}) {
  const lines = new Set(used.lines ?? []);
  const shops = new Set((used.shops ?? []).map(n => String(n).toLowerCase()));
  const ctx = {systems: [system], level: town.level, size: town.size, theme: town.theme, acceptance: town.acceptance};
  const clash = notes => noteRows(tables, notes).some(t => lines.has(t));
  if (lines.size && clash(town.notes)) {
    for (let k = 1; k <= REPEAT_TRIES; k++) {
      const notes = TGTownGen.rollPiece(tables, fnv1a8(`${town.seed}/notes/${k}`), ctx, "notes");
      if (!clash(notes)) {
        town.notes = notes;
        break;
      }
    }
  }
  if (!shops.size) return town;
  const mine = new Set(town.shops.map(s => String(s.name).toLowerCase()));
  town.shops.forEach((shop, i) => {
    if (!shops.has(String(shop.name).toLowerCase())) return;
    for (let k = 1; k <= REPEAT_TRIES; k++) {
      const name = TGTownGen.rollPiece(tables, fnv1a8(`${town.seed}/shop/${i}/${k}`), ctx, "shopName", {kind: shop.kind,
        subkind: shop.subkind ?? "", wealth: shop.wealth || "modest", owner: shop.vendor?.name ?? "", taken_names: [...shops, ...mine]});
      const low = String(name).toLowerCase();
      if (name && !shops.has(low) && !mine.has(low) && !/\s\d+$/.test(name)) {
        mine.delete(String(shop.name).toLowerCase());
        mine.add(low);
        shop.name = name;
        break;
      }
    }
  });
  return town;
}

/** What a shop's shelves are drawn from, kept on its merchant so a restock never needs the generator again. */
export function shopSpec(shop) {
  return {kind: shop.kind, subkind: shop.subkind ?? "", wealth: shop.wealth ?? "", level_bonus: Number(shop.level_bonus) || 0,
    stocks_uncommon: !!shop.stocks_uncommon};
}

/**
 * A restock: a fresh draw of a shop's shelves with the same rules as the roll (town level + wealth bonus, the kind's categories and
 * rarity, the wealth tier's share) -- from `seed` when given (tests), else a new random seed. The town's own seed still rolls the
 * town's first shelves; restocks are new draws.
 */
export function restockShelves(tables, loot, spec, level, seed = null) {
  const rng = new TGRandom(TGRandom.canonicalSeed(seed) || TGRandom.freshSeed()).fork("foundry/restock");
  return stockShop(loot, spec, level, rng, shelfPct(tables, spec));
}

/**
 * Who sees what (owner 2026-11-29, mirroring the bot's one active settlement per campaign). Default ownership levels only -- a GM's
 * per-user grants are left alone. Every town's journal entry is Observer, so players see its name in the Journal (Foundry lists a
 * journal entry only at Observer); the overview page inherits that; the shop pages and the merchants are hidden until the town is
 * active, then the pages inherit (Observer) and the merchants are Observer (the system's merchant sheet lets an Observer buy).
 */
export function townVisibility(active) {
  return {
    entry: OWNERSHIP.OBSERVER,
    overview: OWNERSHIP.INHERIT,
    shopPage: active ? OWNERSHIP.INHERIT : OWNERSHIP.NONE,
    actor: active ? OWNERSHIP.OBSERVER : OWNERSHIP.NONE,
  };
}

/** The compendium uuids a shop page's stock list links (@UUID[Compendium...]) -- how a 0.3.0 merchant's stock is recognized. */
export function stockUuids(html) {
  const out = new Set();
  for (const m of String(html ?? "").matchAll(/@UUID\[(Compendium\.[^\]]+)\]/g)) out.add(m[1]);
  return out;
}

/**
 * Is an embedded item the module's stock (a restock replaces it) or the GM's own (kept)? From 0.3.1 the module marks its items
 * (flags.<module>.stock) and the merchant (flags.<module>.marked). A 0.3.0 merchant has no marks: there an item is stock when its
 * compendium source is one the shop's journal page lists (`legacy` = those uuids), or -- when that page is gone -- when it came from
 * the system's compendium at all.
 */
export function isModuleStock(item, {moduleId, marked, legacy = null, system = null}) {
  if (item?.flags?.[moduleId]?.stock) return true;
  if (marked) return false;
  const src = item?._stats?.compendiumSource ?? item?.flags?.core?.sourceId ?? "";
  if (!src) return false;
  if (legacy) return legacy.has(src);
  return !!system && src.startsWith(`Compendium.${system}.`);
}

/**
 * A shop's shelves: settlement_repo.restock's rules as the site page applies them (level cap = town level + the shop's wealth bonus,
 * common items plus uncommon where the shop stocks them, the kind's categories narrowed to the sub-category when that pool is deep
 * enough, about 60% staples of level 0-1, the wealth tier's shelf share) -- drawn from `rng`. Returns [[itemIndex, quantity]], sorted.
 */
export function stockShop(loot, shop, level, rng, shelfPct = 100) {
  const data = loot.data ?? loot;
  const items = data.items ?? [];
  if (shop.kind === "services" || !KINDS.includes(shop.kind)) return [];
  const town = data.town ?? {};
  const cats = town.shopStock?.[shop.kind] ?? town.shopStock?.general ?? [];
  const bit = (data.subcategories ?? []).findIndex(row => row[0] === shop.subkind);
  const cap = level + (Number(shop.level_bonus) || 0);
  let wanted = Math.max(4, Math.min(24, 4 + cap * 2));
  const pct = Number(shelfPct) || 100;
  if (pct < 100) wanted = Math.max(4, Math.round(wanted * pct / 100));
  const rarityOk = r => r === "common" || (r === "uncommon" && shop.stocks_uncommon);
  const hasBit = (mask, i) => Math.floor((+mask || 0) / 2 ** i) % 2 === 1;
  const kindPool = [];
  const narrowed = [];
  items.forEach((it, i) => {
    if (it[1] > cap || !rarityOk(it[4])) return;
    if (cats.includes(it[3])) kindPool.push(i);
    if (bit >= 0 && hasBit(it[7], bit)) narrowed.push(i);
  });
  const pool = narrowed.length >= 2 * wanted ? narrowed : kindPool;
  const staples = pool.filter(j => items[j][1] <= 1);
  const stapleCount = staples.length ? Math.min(staples.length, Math.round(wanted * 0.6)) : 0;
  const picked = [];
  const seen = new Set();
  const take = (cands, weightOf, quota, r) => {
    if (!cands.length || quota <= 0) return;
    const total = cands.reduce((sum, j) => sum + weightOf(j), 0);
    for (let tries = 0; tries < quota * 6 && quota > 0; tries++) {
      let x = r.below(total);
      let k = 0;
      for (; k < cands.length; k++) {
        x -= weightOf(cands[k]);
        if (x < 0) break;
      }
      const idx = cands[Math.min(k, cands.length - 1)];
      if (seen.has(idx)) continue;
      seen.add(idx);
      picked.push(idx);
      quota--;
    }
  };
  take(staples, () => 1, stapleCount, rng.fork("staples"));
  take(pool, j => 1 + Math.max(0, items[j][1]), wanted - picked.length, rng.fork("pool"));
  const qty = rng.fork("qty");
  return picked.map(j => [j, items[j][1] >= 1 ? 1 : qty.between(1, 5)])
    .sort((a, b) => items[a[0]][1] - items[b[0]][1] || (items[a[0]][0] < items[b[0]][0] ? -1 : items[a[0]][0] > items[b[0]][0] ? 1 : 0));
}

// ---------- labels and text ----------

function cap1(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function vocabLabel(tables, kind, key) {
  if (!key) return "";
  if (kind === "people") return key === "mixed" ? "Mixed" : (tables.buckets?.[key]?.label ?? key);
  return (tables.vocab?.[kind] ?? []).find(r => r.key === key)?.label ?? key;
}

export function subkindLabel(tables, key) {
  return (tables.subcategories ?? []).find(r => r.key === key)?.label ?? "";
}

/** Copper to the system's money: "1.5 gp" / "3 sp" / "7 cp"; Starfinder prices in credits (1 credit = 1 sp, as the site shows). */
export function money(cp, system) {
  if (cp === null || cp === undefined || cp === "") return "";
  const n = Number(cp) || 0;
  if (system === "sf2e") return `${Math.round(n / 10).toLocaleString("en-US")} credits`;
  if (n >= 100) return `${(n / 100).toLocaleString("en-US", {maximumFractionDigits: 2})} gp`;
  if (n >= 10) return `${n / 10} sp`;
  return `${n} cp`;
}

/** The manner and the hook of a vendor's personality line ("Manner; hook."), as the site splits them. */
export function splitPersonality(line) {
  const text = String(line ?? "").replace(/\s+/g, " ").trim();
  const at = text.indexOf("; ");
  if (at < 0) return [text, ""];
  return [`${cap1(text.slice(0, at))}.`, `${cap1(text.slice(at + 2).replace(/[.\s]*$/, ""))}.`];
}

/** The town's stable identity: the seed and every pick (rolling them again finds the town already in the world). */
export function townKey(town, system) {
  const p = town.picks ?? {};
  return `town:${system}:${town.seed}:${p.size ?? ""}:${p.theme ?? ""}:${p.biome ?? ""}:${p.people ?? ""}`;
}

/** "Seed k7m2x9pq · Town (level 3) · Undead · Swamp" -- what the town was rolled from. */
export function seedLine(town, tables, L) {
  const parts = [`${L.seed} ${town.seed}`, `${cap1(town.size)} (${L.level} ${town.level})`];
  if (town.theme) parts.push(vocabLabel(tables, "themes", town.theme));
  if (town.biome) parts.push(vocabLabel(tables, "biomes", town.biome));
  if (town.people) parts.push(vocabLabel(tables, "people", town.people));
  if (town.acceptance) parts.push(vocabLabel(tables, "acceptance", town.acceptance));
  return parts.join(" · ");
}

/** A shop's vendor block (name, ancestry, personality, hook) and its services table -- shared by its journal page and its actor. */
export function vendorHTML(shop, tables, system, L) {
  const v = shop.vendor ?? {};
  const [manner, hook] = splitPersonality(v.personality);
  let html = `<h2>${esc(L.vendor)}</h2><p><strong>${esc(v.name)}</strong>${v.ancestry ? ` (${esc(cap1(v.ancestry))})` : ""}</p>`;
  if (manner) html += `<p><strong>${esc(L.personality)}:</strong> ${esc(manner)}</p>`;
  if (hook) html += `<p><strong>${esc(L.hook)}:</strong> ${esc(hook)}</p>`;
  const services = shop.services ?? [];
  if (services.length) {
    html += `<h2>${esc(L.services)}</h2><table><thead><tr><th>${esc(L.service)}</th><th>${esc(L.price)}</th></tr></thead><tbody>`
      + services.map(s => {
        const price = s.price_cp === null || s.price_cp === undefined ? L.gmPrice : `${money(s.price_cp, system)}${s.unit ? ` ${L.per} ${s.unit}` : ""}`;
        return `<tr><td>${esc(s.label)}</td><td>${esc(price)}</td></tr>`;
      }).join("")
      + `</tbody></table>`;
  }
  return html;
}

export function shopKindLine(shop, tables, L) {
  const kind = L.kinds[shop.kind] ?? shop.kind;
  const sub = subkindLabel(tables, shop.subkind);
  const wealth = vocabLabel(tables, "wealth", shop.wealth);
  return [kind, sub, wealth].filter(Boolean).join(" · ");
}

/**
 * The journal pages: an overview (the town, its notes, the seed line, a list of shops linking their pages and merchant actors), then a
 * page per shop. links: {actors: [uuid|null per shop], items: [[{name, uuid}|null ...] per shop], skipped: [[name ...] per shop]}.
 * Page uuids aren't known before the entry exists, so shop pages are linked by name (Foundry's @UUID needs the id; the overview
 * lists the names in page order instead).
 */
export function journalPages(town, tables, system, links, L) {
  const shopRows = town.shops.map((s, i) => {
    const actor = links.actors?.[i] ? ` &middot; @UUID[${links.actors[i]}]{${esc(L.openMerchant)}}` : "";
    return `<li><strong>${esc(s.name)}</strong> -- ${esc(shopKindLine(s, tables, L))}${actor}</li>`;
  }).join("");
  const overview = (town.gmRegion ? `<p><strong>${esc(L.region)}:</strong> ${esc(town.gmRegion)}</p>` : "")
    + `<p><em>${esc(town.region ?? "")}</em></p>`
    + (town.notes ? `<p>${esc(town.notes)}</p>` : "")
    + `<p class="tgt-seed">${esc(seedLine(town, tables, L))}</p>`
    + `<h2>${esc(L.shops)}</h2><ul>${shopRows}</ul>`
    + `<p class="tgt-credit">${esc(L.credit)}</p>`;
  const pages = [{name: L.overview, html: overview}];
  town.shops.forEach((s, i) => {
    let html = `<p><em>${esc(shopKindLine(s, tables, L))}</em></p>` + vendorHTML(s, tables, system, L);
    const items = links.items?.[i] ?? [];
    if (links.actors?.[i]) html += `<p>@UUID[${links.actors[i]}]{${esc(L.openMerchant)}}</p>`;
    html += stockSectionHTML(items, links.skipped?.[i] ?? [], L);
    pages.push({name: s.name, html});
  });
  return pages;
}

/** A merchant actor's description: the shop line, the vendor and services, and the town it belongs to. */
export function actorDescription(town, shop, tables, system, L, skipped = []) {
  return `<p><em>${esc(shopKindLine(shop, tables, L))}</em> -- ${esc(town.name)}</p>`
    + vendorHTML(shop, tables, system, L)
    + (skipped.length ? `<p>${esc(L.skipped)} ${esc(skipped.join(", "))}</p>` : "");
}

function reEsc(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A label as the module wrote it (escaped) or as an editor may have saved it back (an apostrophe as ' or &#39; / &#x27;). */
function either(label) {
  const forms = new Set([esc(label), String(label), esc(label).replace(/&#39;/g, "&#x27;"), String(label).replace(/'/g, "&#39;")]);
  return `(?:${[...forms].map(reEsc).join("|")})`;
}

/** A shop page's stock list and its skipped note (the part a restock rewrites), as journalPages writes them. */
export function stockSectionHTML(items, skipped, L) {
  let html = "";
  if (items.length) {
    html += `<h2>${esc(L.stock)}</h2><ul>`
      + items.map(it => `<li>${it.qty > 1 ? `${it.qty} &times; ` : ""}${it.uuid ? `@UUID[${it.uuid}]{${esc(it.name)}}` : esc(it.name)}</li>`).join("")
      + `</ul>`;
  }
  if (skipped.length) html += `<p class="tgt-hint">${esc(L.skipped)} ${esc(skipped.join(", "))}</p>`;
  return html;
}

/**
 * A shop page after a restock: the old stock list and skipped note are cut (wherever the GM's edits left them) and the new ones put
 * where the old list was -- at the end when it is gone. Everything else on the page (vendor, hook, services, the GM's notes) stays.
 */
export function replaceStockSection(html, items, skipped, L) {
  const src = String(html ?? "");
  const list = new RegExp(String.raw`<h2[^>]*>\s*${either(L.stock)}\s*</h2>\s*<ul[^>]*>[\s\S]*?</ul>`);
  const note = new RegExp(String.raw`<p[^>]*class="tgt-hint"[^>]*>\s*${either(L.skipped)}[\s\S]*?</p>`);
  const fresh = stockSectionHTML(items, skipped, L);
  const mark = "<!--tgt-stock-->";
  const at = src.search(list);
  let out = src.replace(list, mark).replace(note, "");
  out = at >= 0 ? out.replace(mark, () => fresh) : out + fresh;
  return out;
}

/** A merchant's description after a restock: its skipped-items note rewritten (or dropped). */
export function replaceSkippedNote(html, skipped, L) {
  const note = new RegExp(String.raw`<p>\s*${either(L.skipped)}[\s\S]*?</p>`);
  const fresh = skipped.length ? `<p>${esc(L.skipped)} ${esc(skipped.join(", "))}</p>` : "";
  const src = String(html ?? "");
  return note.test(src) ? src.replace(note, () => fresh) : src + fresh;
}
