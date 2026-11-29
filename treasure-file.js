/* Table Goblin -- the Treasure planner's file (master step 140): the plan as a "tablegoblin-treasure" file the bot imports (free), and a
   file read back (one this page made, or one the bot exported with its given marks). Pure functions; nothing is sent anywhere.

   window.TG_TREASURE_FILE = { FORMAT, VERSION, newId, ensure, toFile, fromFile, resplit, fileName }
*/
(function () {
  "use strict";
  var FORMAT = "tablegoblin-treasure", VERSION = 1, MAX_LISTS = 20, MAX_ITEMS = 40, LABEL_MAX = 60, NAME_MAX = 80;

  function clean(text, max) { return String(text == null ? "" : text).replace(/\s+/g, " ").trim().slice(0, max); }

  // A list's id: made once, kept through re-rolls and re-splits; the bot uses it only to pre-tick "already given" on an overwrite.
  function newId(taken) {
    for (;;) {
      var id = "s-" + Math.floor(Math.random() * 0x10000).toString(16);
      while (id.length < 6) id = id.replace("s-", "s-0");
      if (!taken || !taken[id]) { if (taken) taken[id] = true; return id; }
    }
  }

  // Old saved plans (before names and ids) get them here: a plan name, and an id and a label on every encounter.
  function ensure(plan) {
    if (!plan) return plan;
    if (!clean(plan.name, NAME_MAX)) plan.name = "Level " + plan.level + " treasure";
    var taken = {};
    (plan.encounters || []).forEach(function (e) { if (e.id && !taken[e.id]) taken[e.id] = true; else e.id = ""; });
    (plan.encounters || []).forEach(function (e, i) {
      if (!e.id) e.id = newId(taken);
      if (!clean(e.label, LABEL_MAX)) e.label = "Encounter " + (i + 1);
      e.given = !!e.given;
    });
    return plan;
  }

  // The file: items go by name with their kind and level -- no price (the bot's own); a rune or material result says choose_base.
  function toFile(plan, systems) {
    ensure(plan);
    return {
      format: FORMAT, version: VERSION, systems: (systems && systems.length ? systems : ["pf2e"]).slice(),
      plan: { name: clean(plan.name, NAME_MAX), level: plan.level, players: plan.players },
      lists: plan.encounters.slice(0, MAX_LISTS).map(function (e) {
        var out = { id: e.id, label: clean(e.label, LABEL_MAX), coin_cp: Math.max(0, Math.round(e.coin || 0)),
                    items: e.items.slice(0, MAX_ITEMS).map(function (it) {
                      var row = { name: it.name, kind: it.kind === "consumable" ? "consumable" : "permanent", level: it.level };
                      if (it.estimate) row.choose_base = true;
                      return row;
                    }) };
        if (e.given) out.given = true;
        return out;
      })
    };
  }

  // A file read back. `priceOf(name)` -> {price, rarity, sys} from the page's own item data, or null (then the value shows as 0).
  function fromFile(data, priceOf) {
    if (!data || data.format !== FORMAT) throw new Error("That isn't a treasure plan file.");
    if (typeof data.version !== "number" || data.version > VERSION) throw new Error("That file was made by a newer version than this page reads.");
    var head = data.plan || {}, lists = Array.isArray(data.lists) ? data.lists.slice(0, MAX_LISTS) : [];
    var level = Math.max(1, Math.min(20, Math.round(+head.level || 1))), players = Math.max(1, Math.min(20, Math.round(+head.players || 4)));
    var taken = {};
    var encounters = lists.map(function (l, i) {
      var items = (Array.isArray(l.items) ? l.items.slice(0, MAX_ITEMS) : []).map(function (it) {
        var known = priceOf ? priceOf(String(it.name || "")) : null, estimate = !!it.choose_base;
        return { name: String(it.name || ""), kind: it.kind === "consumable" ? "consumable" : "permanent", level: Math.round(+it.level || 0),
                 price: known ? known.price : 0, estimate: estimate || !known, rarity: known ? known.rarity || "" : "",
                 table: Math.round(+it.level || level), sys: known && known.sys ? known.sys : undefined };
      });
      var coin = Math.max(0, Math.round(+l.coin_cp || 0)), value = coin;
      items.forEach(function (it) { value += it.price; });
      var id = clean(l.id, 40);
      if (!id || taken[id]) id = newId(taken); else taken[id] = true;
      return { id: id, label: clean(l.label, LABEL_MAX) || "Encounter " + (i + 1), items: items, coin: coin, value: value, given: !!l.given };
    });
    var plan = { name: clean(head.name, NAME_MAX) || "Level " + level + " treasure", level: level, players: players, encounters: encounters,
                 coin: encounters.reduce(function (s, e) { return s + e.coin; }, 0), total: 0 };
    return { plan: plan, systems: Array.isArray(data.systems) && data.systems.length ? data.systems.slice() : ["pf2e"] };
  }

  // Split again into `n` encounters: a list given in Discord stays exactly as it is and out of the split; the others are split by
  // `split(items, coinCp, count)` and keep their ids and labels by position (new ones get new ids).
  function resplit(plan, n, split) {
    ensure(plan);
    var given = plan.encounters.filter(function (e) { return e.given; }), open = plan.encounters.filter(function (e) { return !e.given; });
    var items = [], coin = plan.coin;
    open.forEach(function (e) { items = items.concat(e.items); });
    given.forEach(function (e) { coin -= e.coin; });
    var count = Math.max(1, n - given.length), fresh = split(items, Math.max(0, coin), count), taken = {};
    plan.encounters.forEach(function (e) { taken[e.id] = true; });
    fresh.forEach(function (e, i) {
      var old = open[i];
      e.id = old ? old.id : newId(taken);
      e.label = old ? old.label : "Encounter " + (given.length + i + 1);
      e.given = false;
    });
    plan.encounters = given.concat(fresh);
    return plan;
  }

  function fileName(plan) { return "level-" + plan.level + "-treasure.tgtreasure.json"; }

  window.TG_TREASURE_FILE = { FORMAT: FORMAT, VERSION: VERSION, newId: newId, ensure: ensure, toFile: toFile, fromFile: fromFile,
                              resplit: resplit, fileName: fileName };
})();
