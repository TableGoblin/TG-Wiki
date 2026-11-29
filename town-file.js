/* Table Goblin -- the Town builder's file (master step 144): the town on the page as a "tablegoblin-town" file the bot imports (free),
   and a file read back (one this page made, or one the bot exported). The page is never the master record: Table Goblin in Discord
   keeps the real town. What the page can't edit yet (vendors after the first, a vendor's attitude, GM notes and relationships, a shelf
   price the GM changed, an item the page's list doesn't know, a shop's services) is carried through untouched, so bot -> page -> bot
   loses nothing. Pure functions; nothing is sent anywhere.

   window.TG_TOWN_FILE = { FORMAT, VERSION, toFile, fromFile, joinPersonality, splitPersonality, carriedCount, fileName }
*/
(function () {
  "use strict";
  var FORMAT = "tablegoblin-town", VERSION = 1, SIZES = ["village", "town", "city", "metropolis"];

  function clean(text, max) { return String(text == null ? "" : text).replace(/\s+/g, " ").trim().slice(0, max); }
  function cap1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // The page keeps a manner and a hook apart; the bot keeps one line, "Manner; hook." -- as a generated town's vendor reads.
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
        var first = { name: clean(s.merchant, 60), ancestry: clean(s.ancestry, 60), personality: joinPersonality(s.personality, s.notes),
                      notes: v0.notes || "", attitude: v0.attitude || "indifferent" };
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
      var out = { name: clean(s.name, 60), kind: s.kind, level_bonus: Math.round(+s.bonus || 0), stocks_uncommon: !!state.uncommon,
                  notes: clean(s.desc, 1000), vendors: vendors, stock: stock };
      ["subkind", "wealth", "services"].forEach(function (k) { if (carry[k] && (k !== "services" || carry[k].length)) out[k] = carry[k]; });
      return out;
    });
    var town = { name: clean(state.name, 60), region: clean(state.region, 60), level: Math.round(+state.level || 0), size: size,
                 notes: clean(state.notes, 1000) };
    var extra = state.carryTown || {};
    ["theme", "biome", "people", "acceptance", "seed"].forEach(function (k) { if (extra[k]) town[k] = extra[k]; });
    return { format: FORMAT, version: VERSION, systems: (state.systems && state.systems.length ? state.systems : ["pf2e"]).slice(), town: town, shops: shops };
  }

  // `findItem(name)` -> the page's item index, or -1 (then the row is carried through, shown "(from Discord)").
  function fromFile(data, findItem) {
    if (!data || data.format !== FORMAT) throw new Error("That isn't a town file.");
    if (typeof data.version !== "number" || data.version > VERSION) throw new Error("That file was made by a newer version than this page reads.");
    var t = data.town || {}, level = Math.max(0, Math.min(25, Math.round(+t.level || 0)));
    var state = { name: clean(t.name, 60), region: clean(t.region, 60), level: level, size: SIZES.indexOf(t.size) >= 0 ? t.size : "",
                  notes: clean(t.notes, 1000), systems: Array.isArray(data.systems) && data.systems.length ? data.systems.slice() : ["pf2e"],
                  uncommon: false, carryTown: {}, shops: [] };
    ["theme", "biome", "people", "acceptance", "seed"].forEach(function (k) { if (t[k]) state.carryTown[k] = t[k]; });
    (Array.isArray(data.shops) ? data.shops : []).forEach(function (s) {
      var vendors = Array.isArray(s.vendors) ? s.vendors : [], v = vendors[0] || {}, split = splitPersonality(v.personality);
      var carry = { vendors: vendors.slice(1), v0: { notes: v.notes || "", attitude: v.attitude || "indifferent", relations: v.relations || [] },
                    rows: [] };
      ["subkind", "wealth", "services"].forEach(function (k) { if (s[k]) carry[k] = s[k]; });
      var stock = [];
      (Array.isArray(s.stock) ? s.stock : []).forEach(function (r) {
        var idx = findItem ? findItem(String(r.name || "")) : -1;
        if (idx >= 0 && r.price_cp == null && !r.gm) stock.push([idx, Math.max(1, Math.round(+r.qty || 1))]);
        else carry.rows.push(r);
      });
      if (s.stocks_uncommon) state.uncommon = true;
      state.shops.push({ kind: s.kind || "general", name: clean(s.name, 60), bonus: Math.round(+s.level_bonus || 0), merchant: clean(v.name, 60),
                         ancestry: clean(v.ancestry, 60), personality: split[0], notes: split[1], desc: clean(s.notes, 1000), stock: stock, carry: carry });
    });
    return state;
  }

  // How many things from Discord a shop (or the town) keeps that the page can't change.
  function carriedCount(state) {
    var n = 0;
    (state.shops || []).forEach(function (s) {
      var c = s.carry || {}, v0 = c.v0 || {};
      n += (c.vendors || []).length + (c.rows || []).length + (v0.relations || []).length + (v0.notes ? 1 : 0)
        + (v0.attitude && v0.attitude !== "indifferent" ? 1 : 0) + ((c.services || []).length ? 1 : 0);
    });
    return n;
  }

  function fileName(name) {
    var slug = String(name || "town").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return (slug || "town") + ".tgtown.json";
  }

  window.TG_TOWN_FILE = { FORMAT: FORMAT, VERSION: VERSION, toFile: toFile, fromFile: fromFile, joinPersonality: joinPersonality,
                          splitPersonality: splitPersonality, carriedCount: carriedCount, fileName: fileName };
})();
