/* Table Goblin -- the Town builder's file (master step 144): the town on the page as a "tablegoblin-town" file the bot imports (free),
   and a file read back (one this page made, or one the bot exported). The page is never the master record: Table Goblin in Discord
   keeps the real town. What the page can't edit yet (vendors after the first, a vendor's attitude, GM notes and relationships, a shelf
   price the GM changed, an item the page's list doesn't know) is carried through untouched, so bot -> page -> bot loses nothing.
   Since master step 146 (TG 13) the page edits a shop's sub-category, wealth and services and the town's seed, theme, biome, people
   and acceptance itself; `fromRoll` turns a TGTownGen.rollTown result into the page's town. Pure functions; nothing is sent anywhere.

   window.TG_TOWN_FILE = { FORMAT, VERSION, toFile, fromFile, fromRoll, seedLine, joinPersonality, splitPersonality, carriedCount,
                           fileName }
*/
(function () {
  "use strict";
  var FORMAT = "tablegoblin-town", VERSION = 1, SIZES = ["village", "town", "city", "metropolis"];
  var TOWN_KEYS = ["theme", "biome", "people", "acceptance", "seed"];

  function clean(text, max) { return String(text == null ? "" : text).replace(/\s+/g, " ").trim().slice(0, max); }
  function cap1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // The page keeps a manner and a hook apart. Since D3246 the bot does too (vendors.hook, GM only) and a town file carries `hook`
  // beside `personality` (the manner); an older file's (or a rolled town's) one line "Manner; hook." is split here.
  function joinPersonality(manner, hook) {
    manner = clean(manner, 300); hook = clean(hook, 300);
    if (!hook) return manner;
    if (!manner) return cap1(hook);
    return (manner.replace(/[.\s]+$/, "") + "; " + hook.charAt(0).toLowerCase() + hook.slice(1)).slice(0, 300);
  }
  function splitPersonality(line) {
    line = clean(line, 300);
    var at = line.indexOf("; ");
    if (at < 0) return [line, ""];
    var manner = line.slice(0, at), hook = line.slice(at + 2);
    return [cap1(manner) + ".", cap1(hook.replace(/[.\s]*$/, "")) + "."];
  }

  // `items`: the page's item rows ([name, level, price, ...]); `size`: the size the page shows (resolved).
  function toFile(state, items, size) {
    var shops = (state.shops || []).map(function (s) {
      var carry = s.carry || {}, v0 = carry.v0 || {};
      var vendors = [];
      if (clean(s.merchant, 60)) {
        var first = { name: clean(s.merchant, 60), ancestry: clean(s.ancestry, 60), personality: clean(s.personality, 300),
                      notes: v0.notes || "", attitude: v0.attitude || "indifferent" };
        if (clean(s.notes, 300)) first.hook = clean(s.notes, 300);     // the GM's hook, apart: never shown to players in Discord
        if (v0.relations && v0.relations.length) first.relations = v0.relations;
        vendors.push(first);
      }
      vendors = vendors.concat(carry.vendors || []);
      var stock = [], seen = {};
      (carry.rows || []).forEach(function (r) { seen[String(r.name).toLowerCase()] = true; });
      (s.stock || []).forEach(function (st) {
        var it = items[st[0]]; if (!it) return;
        var key = String(it[0]).toLowerCase();
        if (seen[key]) return;                                 // a row carried from Discord (a changed price, GM-added) wins as it was
        seen[key] = true;
        stock.push({ name: it[0], qty: Math.max(1, +st[1] || 1) });
      });
      stock = stock.concat(carry.rows || []);
      var out = { name: clean(s.name, 60), kind: s.kind, level_bonus: Math.round(+s.bonus || 0),
                  stocks_uncommon: !!(state.uncommon || s.uncommon), notes: clean(s.desc, 1000), vendors: vendors, stock: stock };
      ["subkind", "wealth", "services"].forEach(function (k) {
        var v = s[k] !== undefined ? s[k] : carry[k];
        if (v && (k !== "services" || v.length)) out[k] = k === "services" ? cleanServices(v) : v;
      });
      return out;
    });
    var town = { name: clean(state.name, 60), region: clean(state.region, 60), level: Math.round(+state.level || 0), size: size,
                 notes: clean(state.notes, 1000) };
    var extra = state.carryTown || {};
    TOWN_KEYS.forEach(function (k) { var v = state[k] !== undefined ? state[k] : extra[k]; if (v) town[k] = v; });
    return { format: FORMAT, version: VERSION, systems: (state.systems && state.systems.length ? state.systems : ["pf2e"]).slice(), town: town, shops: shops };
  }

  // `findItem(name)` -> the page's item index, or -1 (then the row is carried through, shown "(from Discord)").
  function fromFile(data, findItem) {
    if (!data || data.format !== FORMAT) throw new Error("That isn't a town file.");
    if (typeof data.version !== "number" || data.version > VERSION) throw new Error("That file was made by a newer version than this page reads.");
    var t = data.town || {}, level = Math.max(0, Math.min(25, Math.round(+t.level || 0)));
    var state = { name: clean(t.name, 60), region: clean(t.region, 60), level: level, size: SIZES.indexOf(t.size) >= 0 ? t.size : "",
                  notes: clean(t.notes, 1000), systems: Array.isArray(data.systems) && data.systems.length ? data.systems.slice() : ["pf2e"],
                  uncommon: false, seedChanged: false, adds: 0, shops: [] };
    TOWN_KEYS.forEach(function (k) { state[k] = t[k] ? String(t[k]) : ""; });
    (Array.isArray(data.shops) ? data.shops : []).forEach(function (s) {
      var vendors = Array.isArray(s.vendors) ? s.vendors : [], v = vendors[0] || {};
      var split = clean(v.hook, 300) ? [clean(v.personality, 300), clean(v.hook, 300)] : splitPersonality(v.personality);
      var carry = { vendors: vendors.slice(1), v0: { notes: v.notes || "", attitude: v.attitude || "indifferent", relations: v.relations || [] },
                    rows: [] };
      var stock = [];
      (Array.isArray(s.stock) ? s.stock : []).forEach(function (r) {
        var idx = findItem ? findItem(String(r.name || "")) : -1;
        if (idx >= 0 && r.price_cp == null && !r.gm) stock.push([idx, Math.max(1, Math.round(+r.qty || 1))]);
        else carry.rows.push(r);
      });
      state.shops.push({ kind: s.kind || "general", name: clean(s.name, 60), bonus: Math.round(+s.level_bonus || 0), merchant: clean(v.name, 60),
                         ancestry: clean(v.ancestry, 60), personality: split[0], notes: split[1], desc: clean(s.notes, 1000), stock: stock, carry: carry,
                         uncommon: !!s.stocks_uncommon, subkind: s.subkind ? String(s.subkind) : "", wealth: s.wealth ? String(s.wealth) : "",
                         services: Array.isArray(s.services) ? s.services.map(function (r) { return copyRow(r); }) : [] });
    });
    return state;
  }

  // How many things from Discord a shop (or the town) keeps that the page can't change.
  function carriedCount(state) {
    var n = 0;
    (state.shops || []).forEach(function (s) {
      var c = s.carry || {}, v0 = c.v0 || {};
      n += (c.vendors || []).length + (c.rows || []).length + (v0.relations || []).length + (v0.notes ? 1 : 0)
        + (v0.attitude && v0.attitude !== "indifferent" ? 1 : 0);
    });
    return n;
  }

  // A services row as the bot's settlement_repo.clean_services keeps it (key, label, price_cp, unit, note).
  function copyRow(r) {
    r = r || {};
    var price = r.price_cp === null || r.price_cp === undefined || r.price_cp === "" ? null : Math.max(0, Math.round(+r.price_cp || 0));
    return { key: clean(r.key, 40), label: clean(r.label, 60), price_cp: price, unit: clean(r.unit, 30) || "each", note: clean(r.note, 100) };
  }
  function cleanServices(rows) {
    return rows.map(copyRow).filter(function (r) { return r.label; }).map(function (r, i) {
      if (!r.key) r.key = "custom-" + (i + 1);
      return r;
    }).slice(0, 25);
  }

  // A TGTownGen.rollTown result -> the page's town: the vendor's "Manner; hook." line split into the page's two boxes; the shop's
  // sub-category, wealth, its own uncommon roll and services kept. The shelves are the page's own (rolled after; not part of the seed).
  function fromRoll(rolled, level, size) {
    var state = { name: rolled.name, region: rolled.region, notes: rolled.notes || "", level: level, size: size || "",
                  systems: (rolled.systems || ["pf2e"]).slice(), seed: rolled.seed || "", theme: rolled.theme || "",
                  biome: rolled.biome || "", people: rolled.people || "", acceptance: rolled.acceptance || "", seedChanged: false,
                  adds: 0, shops: [] };
    (rolled.shops || []).forEach(function (s) {
      var v = s.vendor || {}, split = splitPersonality(v.personality);
      state.shops.push({ kind: s.kind, subkind: s.subkind || "", wealth: s.wealth || "", name: s.name, bonus: +s.level_bonus || 0,
                         uncommon: !!s.stocks_uncommon, merchant: v.name || "", ancestry: cap1(v.ancestry || ""), personality: split[0],
                         notes: split[1], desc: "", services: (s.services || []).map(copyRow), stock: [] });
    });
    return state;
  }

  // "Seed k7m2x9pq · Undead · Swamp · Insular" -- what a town was rolled from; `labels(kind, key)` names a key.
  function seedLine(state, labels) {
    if (!state.seed) return "";
    var bits = ["Seed " + state.seed, state.theme ? labels("themes", state.theme) : "No theme"];
    if (state.biome) bits.push(labels("biomes", state.biome));
    if (state.people) {
      bits.push(state.people === "mixed" ? "Mixed people"
        : state.people.split(",").map(function (p) { return labels("buckets", p); }).join(", "));
    }
    if (state.acceptance) bits.push(labels("acceptance", state.acceptance));
    return bits.join(" · ") + (state.seedChanged ? " (changed by hand)" : "");
  }

  function fileName(name) {
    var slug = String(name || "town").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return (slug || "town") + ".tgtown.json";
  }

  window.TG_TOWN_FILE = { FORMAT: FORMAT, VERSION: VERSION, toFile: toFile, fromFile: fromFile, fromRoll: fromRoll, seedLine: seedLine,
                          joinPersonality: joinPersonality, splitPersonality: splitPersonality, carriedCount: carriedCount, fileName: fileName };
})();
