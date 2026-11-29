/* Table Goblin town generator (window.TGTownGen): rollTown, rollShop, rollVendor. A line-for-line port of the bot's town_gen_core.py,
   so the same seed, options and data revision give the same town on this page and in the bot. Depends only on TGRandom
   (tg-random.js); the tables come from town-tables.js (window.TG_TOWN_TABLES). Never Math.random, never localeCompare. ES5. */
(function (root) {
  "use strict";
  var SYSTEMS = ["pf2e", "sf2e"];
  var SIZE_LEVELS = [["village", 0, 1], ["town", 2, 4], ["city", 5, 9], ["metropolis", 10, 20]];
  var STYLE_ORDER = ["gritty", "plain", "punny", "ornate"];
  var WEALTH_ORDER = ["destitute", "modest", "prosperous", "opulent"];
  var NAME_RETRIES = 25;
  var R = root.TGRandom;

  function has(list, value) { return !!list && list.indexOf(value) !== -1; }
  function get(obj, key, dflt) { return obj && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined ? obj[key] : dflt; }
  function or(value, dflt) { return value ? value : dflt; }
  function words(text) { return String(text).split(/\s+/).filter(function (w) { return w.length > 0; }).join(" "); }
  function lowerSet(values) { var out = {}; (values || []).forEach(function (v) { out[String(v).toLowerCase()] = true; }); return out; }

  function sizeForLevel(level) {
    for (var i = 0; i < SIZE_LEVELS.length; i++) {
      if (SIZE_LEVELS[i][1] <= level && level <= SIZE_LEVELS[i][2]) return SIZE_LEVELS[i][0];
    }
    return level > 20 ? "metropolis" : "village";
  }

  function table(tables, dotted) {
    var node = tables, parts = dotted.split(".");
    for (var i = 0; i < parts.length; i++) node = node && typeof node === "object" && !Array.isArray(node) ? node[parts[i]] : undefined;
    return Array.isArray(node) ? node : [];
  }
  function sysOf(row) { return row.sys && row.sys.length ? row.sys : SYSTEMS; }
  function hasTag(row, tag, value) { var tags = row[tag]; return !tags || !tags.length || has(tags, value); }
  function vocabRow(tables, kind, key) {
    var rows = ((tables.vocab || {})[kind]) || [];
    for (var i = 0; i < rows.length; i++) if (rows[i].key === key) return rows[i];
    return {};
  }
  function capitalize(text) { return text.slice(0, 1).toUpperCase() + text.slice(1).toLowerCase(); }

  function wordSystem(systems, theme, tables) {
    if (!has(systems, "pf2e")) return "sf2e";
    var t = vocabRow(tables, "themes", theme);
    if (t.sys && t.sys.length === 1 && t.sys[0] === "sf2e") return "sf2e";
    return "pf2e";
  }

  function eligibleWeighted(rows, tables, rng, theme, biome) {
    var tuning = tables.tuning || {}, tw = tuning.tag_weight || {};
    var match = get(tw, "match", 6), neutral = get(tw, "neutral", 2);
    var wc = tuning.wildcard || [0, 1];
    var wild = rng.chance(wc[0], wc[1]);
    return rows.map(function (row) {
      var weight;
      if (wild) {
        weight = 1;
      } else {
        weight = neutral;
        if (row.themes && row.themes.length) weight = theme && has(row.themes, theme) ? match : 0;
        if (weight && biome && row.biomes && row.biomes.length) weight = has(row.biomes, biome) ? match : 0;
      }
      return [row, weight];
    });
  }

  function draw(pairs, rng, fallback) {
    var any = pairs.some(function (p) { return p[1]; });
    if (!any) return fallback === undefined ? null : fallback;
    return rng.weighted(pairs);
  }

  function rowsOf(tables, dotted, ws, want) {
    return table(tables, dotted).filter(function (row) {
      if (!has(sysOf(row), ws)) return false;
      for (var tag in want) {
        if (Object.prototype.hasOwnProperty.call(want, tag) && want[tag] && !hasTag(row, tag, want[tag])) return false;
      }
      return true;
    });
  }

  function fill(pattern, parts) {
    for (var key in parts) {
      if (Object.prototype.hasOwnProperty.call(parts, key)) pattern = pattern.split("{" + key + "}").join(parts[key]);
    }
    return pattern;
  }

  // ---- kinds, sub-categories, wealth
  function shopKinds(tables, size, rng, ws) {
    var ladder = (tables.ladders || {})[ws] || {};
    var rung = ladder[size] || ladder.village || {};
    var kinds = (rung.kinds && rung.kinds.length ? rung.kinds : ["general"]).slice(), cap = parseInt(rung.cap || 1, 10);
    var n = rng.between(Math.max(1, cap - 1), cap);
    var chosen = kinds.slice(0, n);
    (rung.extra || []).forEach(function (extra) {
      if (rng.chance(extra.chance[0], extra.chance[1])) chosen.push(rng.pick(extra.kinds));
    });
    return chosen;
  }

  function serviceSubs(tables, size, rng, ws) {
    var rung = ((tables.ladders || {})[ws] || {})[size] || {}, out = [];
    (rung.services || []).forEach(function (entry, i) {
      if (rng.fork("service/" + i).chance(entry.chance[0], entry.chance[1])) out.push(entry.sub);
    });
    return out;
  }

  function pickSubkind(tables, kind, ws, rng, first) {
    var subs = (tables.subcategories || []).filter(function (s) { return s.kind === kind && has(sysOf(s), ws); });
    if (!subs.length) return "";
    if (first) {
      var plain = subs.filter(function (s) { return s.plain; });
      return (plain.length ? plain : subs)[0].key;
    }
    var pairs = subs.map(function (s) { return [s.key, get(s, "w_" + ws, get(s, "w", 1))]; });
    return draw(pairs, rng, subs[0].key);
  }

  function pickWealth(tables, theme, rng) {
    var weights = ((tables.themes || {})[theme] || {}).wealth || {};
    var pairs = (((tables.vocab || {}).wealth) || []).map(function (w) { return [w.key, get(weights, w.key, get(w, "w", 1))]; });
    return draw(pairs, rng, "modest");
  }

  function pickStyle(tables, wealth, rng) {
    var style = vocabRow(tables, "wealth", wealth).style || "plain";
    var contrast = (tables.tuning || {}).contrast || [0, 1];
    if (rng.chance(contrast[0], contrast[1])) return STYLE_ORDER.indexOf(style) < 2 ? "ornate" : "gritty";
    return style;
  }

  function servicesFor(tables, sub, ws, wealth) {
    var rank = WEALTH_ORDER.indexOf(wealth) !== -1 ? WEALTH_ORDER.indexOf(wealth) : 1, out = [];
    (tables.services || []).forEach(function (s) {
      if (!sub || !has(s.sub || [], sub) || !has(sysOf(s), ws)) return;
      var need = s.min_wealth;
      if (need && WEALTH_ORDER.indexOf(need) !== -1 && WEALTH_ORDER.indexOf(need) > rank) return;
      out.push({key: s.key, label: s.label, price_cp: s.price_cp === undefined ? null : s.price_cp, unit: s.unit || ""});
    });
    return out;
  }

  // ---- names and people
  function oneTownName(tables, rng, ws, theme, biome, size) {
    var parts = rowsOf(tables, "town.parts", ws, {sizes: size});
    var pre = parts.filter(function (p) { return p.pos === "pre"; });
    var suf = parts.filter(function (p) { return p.pos === "suf"; });
    var themeWords = rowsOf(tables, "town.theme_words", ws, {sizes: size}).filter(function (w) { return theme && has(w.themes || [], theme); });
    var alone = rowsOf(tables, "town.standalone", ws, {sizes: size}).filter(function (a) {
      return (!a.themes || !a.themes.length || has(a.themes, theme)) && (!a.biomes || !a.biomes.length || has(a.biomes, biome));
    });
    var patterns = rowsOf(tables, "town.patterns", ws, {}).map(function (p) {
      var ok = (p.p.indexOf("{theme}") === -1 || themeWords.length) && (p.p.indexOf("{standalone}") === -1 || alone.length) &&
        (p.p.indexOf("{pre}") === -1 || pre.length) && (p.p.indexOf("{suf}") === -1 || suf.length);
      return [p, ok ? get(p, "w", 1) : 0];
    });
    var pattern = draw(patterns, rng.fork("pattern"));
    if (!pattern) return "";
    var f = {};
    if (pattern.p.indexOf("{pre}") !== -1) f.pre = draw(eligibleWeighted(pre, tables, rng.fork("pre"), theme, biome), rng.fork("pre/pick"), pre[0]).t;
    if (pattern.p.indexOf("{suf}") !== -1) f.suf = draw(eligibleWeighted(suf, tables, rng.fork("suf"), theme, biome), rng.fork("suf/pick"), suf[0]).t;
    if (pattern.p.indexOf("{theme}") !== -1) f.theme = rng.fork("theme").pick(themeWords).t;
    if (pattern.p.indexOf("{standalone}") !== -1) f.standalone = rng.fork("standalone").pick(alone).t;
    if (pattern.p.indexOf("{qual}") !== -1) {
      var quals = rowsOf(tables, "town.qualifiers", ws, {});
      f.qual = quals.length ? rng.fork("qual").pick(quals).t : "";
    }
    if (pattern.p.indexOf("{n}") !== -1) f.n = String(rng.fork("n").between(2, 99));
    return words(fill(pattern.p, f));
  }

  function townName(tables, rng, ws, theme, biome, size, taken) {
    var seen = lowerSet(taken), name = "";
    for (var attempt = 0; attempt <= NAME_RETRIES; attempt++) {
      var r = attempt === 0 ? rng : rng.fork("name#" + attempt);
      name = oneTownName(tables, r, ws, theme, biome, size);
      if (name && !seen[name.toLowerCase()]) return name;
    }
    return name + " " + rng.fork("name#n").between(2, 99);
  }

  function region(tables, rng, ws) {
    var rows = rowsOf(tables, "town.regions", ws, {});
    return rows.length ? rng.pick(rows).t : "";
  }

  function notesLines(tables, rng, ws, theme, acceptance) {
    var out = [];
    ["vibe", "law"].forEach(function (key) {
      var rows = rowsOf(tables, "lines." + key, ws, {});
      var row = draw(eligibleWeighted(rows, tables, rng.fork(key), theme, ""), rng.fork(key + "/pick"));
      if (row) out.push(row.t);
    });
    var acc = rowsOf(tables, "lines.acceptance", ws, {}).filter(function (r) { return hasTag(r, "acc", acceptance); });
    if (acc.length) out.push(rng.fork("acceptance").pick(acc).t);
    return out.join(" ");
  }

  function themePeople(tables, theme) {
    var weights = ((tables.themes || {})[theme] || {}).people || {}, out = [];
    for (var k in weights) if (Object.prototype.hasOwnProperty.call(weights, k) && weights[k] > 0) out.push([k, weights[k]]);
    return out;
  }

  function dominant(tables, theme, people) {
    if (people === "mixed") return [];
    if (people) return Object.prototype.hasOwnProperty.call(tables.buckets || {}, people) ? [[people, 1]] : [];
    var rest = themePeople(tables, theme), out = [];
    while (rest.length && out.length < 3) {
      var best = rest[0];
      for (var i = 1; i < rest.length; i++) if (rest[i][1] > best[1]) best = rest[i];
      out.push(best);
      rest.splice(rest.indexOf(best), 1);
    }
    return out;
  }

  function bucketAncestries(tables, bucket, systems) {
    var buckets = tables.buckets || {}, hops = 0;
    while (Object.prototype.hasOwnProperty.call(buckets, bucket) && hops < 5) {
      var row = buckets[bucket], out = [];
      SYSTEMS.forEach(function (s) {
        if (has(systems, s)) (row[s] || []).forEach(function (a) { if (out.indexOf(a) === -1) out.push(a); });
      });
      if (out.length) return out;
      bucket = row.fallback || "";
      hops += 1;
    }
    return [];
  }

  function mix(tables, systems) {
    var out = [], seen = {};
    SYSTEMS.forEach(function (s) {
      if (!has(systems, s)) return;
      (((tables.mix || {})[s]) || []).forEach(function (pair) {
        if (!seen[pair[0]]) { seen[pair[0]] = true; out.push([pair[0], pair[1]]); }
      });
    });
    return out;
  }

  function bankFor(tables, ancestry, ws) {
    var own = ((tables.ancestry_names || {})[ws] || {})[ancestry];
    if (own) return own;
    var buckets = tables.buckets || {};
    for (var key in buckets) {
      if (!Object.prototype.hasOwnProperty.call(buckets, key)) continue;
      var row = buckets[key];
      if (has(row[ws] || [], ancestry) || has(((row.labels || {})[ws]) || [], ancestry)) {
        if (ws === "sf2e") return row.names_sf2e || "sf-any";
        return row.names || "human";
      }
    }
    return ws === "sf2e" ? "sf-any" : "human";
  }

  function pickAncestry(tables, rng, town) {
    var systems = town.systems;
    var acc = get(vocabRow(tables, "acceptance", town.acceptance || "balanced"), "dominant", 60);
    var top = dominant(tables, town.theme || "", town.people || ""), names;
    if (top.length && rng.fork("dominant").chance(acc, 100)) {
      var bucket = rng.fork("bucket").weighted(top);
      names = bucketAncestries(tables, bucket, systems);
      if (names.length) return rng.fork("ancestry").pick(names);
    }
    if (town.acceptance === "niche") {
      var topKeys = top.map(function (t) { return t[0]; });
      var others = themePeople(tables, town.theme || "").filter(function (p) { return topKeys.indexOf(p[0]) === -1; });
      if (others.length) {
        names = bucketAncestries(tables, rng.fork("other").weighted(others), systems);
        if (names.length) return rng.fork("ancestry").pick(names);
      }
    }
    var pool = mix(tables, systems);
    return pool.length ? rng.fork("mix").weighted(pool) : "human";
  }

  function personName(tables, rng, ancestry, ws, usedFamily) {
    var banks = (tables.people || {}).banks || {};
    var bank = bankFor(tables, ancestry, ws);
    var givenAll = table(tables, "people.given");
    if (!banks[bank] || !givenAll.some(function (g) { return g.bank === bank; })) bank = ws === "sf2e" ? "sf-any" : "human";
    var given = givenAll.filter(function (g) { return g.bank === bank; });
    var patterns = ((banks[bank] || {}).patterns || []).map(function (p) { return [p.p, get(p, "w", 1)]; });
    if (!patterns.length) patterns = [["{given} {family}", 1]];
    var pattern = rng.fork("pattern").weighted(patterns);
    var f = {given: given.length ? rng.fork("given").pick(given).t : "Ash"};
    if (pattern.indexOf("{family}") !== -1) {
      var familyBank = (banks[bank] || {}).family || bank, used = lowerSet(usedFamily);
      var family = table(tables, "people.family").filter(function (r) { return r.bank === familyBank; });
      var fresh = family.filter(function (r) { return !used[r.t.toLowerCase()]; });
      if (!fresh.length) fresh = family;
      f.family = fresh.length ? rng.fork("family").pick(fresh).t : "";
    }
    if (pattern.indexOf("{n}") !== -1) f.n = String(rng.fork("n").between(2, 99));
    return words(fill(pattern, f));
  }

  function personality(tables, rng, ws, theme, usedHooks) {
    var manners = rowsOf(tables, "manners", ws, {});
    var manner = draw(eligibleWeighted(manners, tables, rng.fork("manner"), theme, ""), rng.fork("manner/pick"));
    var hooks = rowsOf(tables, "hooks", ws, {});
    var used = usedHooks || [];
    var fresh = hooks.filter(function (h) { return used.indexOf(h.id) === -1; });
    if (!fresh.length) fresh = hooks;
    var hook = draw(eligibleWeighted(fresh, tables, rng.fork("hook"), theme, ""), rng.fork("hook/pick"));
    if (!hook && fresh.length) hook = rng.fork("hook/any").pick(fresh);
    var mannerText = manner ? capitalize(manner.t) : "Quiet";
    return [hook ? mannerText + "; " + hook.t + "." : mannerText + ".", hook ? (hook.id || "") : ""];
  }

  function nouns(tables, ws, sub, kind) {
    var all = rowsOf(tables, "shop.words", ws, {}).filter(function (w) { return w.slot === "noun"; });
    var out = all.filter(function (w) { return sub && has(w.sub || [], sub); });
    if (!out.length) {
      var plain = (tables.subcategories || []).filter(function (s) { return s.kind === kind && s.plain; }).map(function (s) { return s.key; });
      out = all.filter(function (w) { return plain.length && has(w.sub || [], plain[0]); });
    }
    return out.length ? out : all;
  }

  function oneShopName(tables, rng, ws, sub, kind, style, owner, theme) {
    var ns = nouns(tables, ws, sub, kind);
    var adjs = rowsOf(tables, "shop.words", ws, {styles: style}).filter(function (w) { return w.slot === "adj"; });
    var templates = rowsOf(tables, "shop.templates", ws, {}).map(function (t) {
      var ok = hasTag(t, "styles", style) && (t.p.indexOf("{adj}") === -1 || adjs.length) && (t.p.indexOf("{noun2}") === -1 || ns.length > 1);
      return [t, ok ? get(t, "w", 1) : 0];
    });
    var template = draw(templates, rng.fork("template"), {p: "{owner}'s {noun}"});
    var noun = draw(eligibleWeighted(ns, tables, rng.fork("noun"), theme, ""), rng.fork("noun/pick"), ns.length ? ns[0] : {t: "Goods"});
    var f = {owner: owner ? owner.split(" ")[0] : "", noun: noun.t};
    if (template.p.indexOf("{adj}") !== -1) f.adj = draw(eligibleWeighted(adjs, tables, rng.fork("adj"), theme, ""), rng.fork("adj/pick"), adjs[0]).t;
    if (template.p.indexOf("{noun2}") !== -1) f.noun2 = rng.fork("noun2").pick(ns.filter(function (x) { return x.t !== noun.t; })).t;
    return words(fill(template.p, f));
  }

  function shopName(tables, rng, ws, sub, kind, style, owner, theme, taken) {
    var seen = lowerSet(taken), name = "";
    for (var attempt = 0; attempt <= NAME_RETRIES; attempt++) {
      var r = attempt === 0 ? rng : rng.fork("name#" + attempt);
      name = oneShopName(tables, r, ws, sub, kind, style, owner, theme);
      if (!seen[name.toLowerCase()]) return name;
    }
    return name + " " + rng.fork("name#n").between(2, 99);
  }

  // ---- the three rolls
  function townContext(tables, o) {
    var systems = SYSTEMS.filter(function (s) { return has(o.systems || ["pf2e"], s); });
    if (!systems.length) systems = ["pf2e"];
    var theme = Object.prototype.hasOwnProperty.call(tables.themes || {}, o.theme || "") ? o.theme : "";
    var level = parseInt(o.level === undefined ? 1 : o.level, 10);
    var size = o.size || sizeForLevel(level);
    var acceptance = o.acceptance || ((tables.themes || {})[theme] || {}).acceptance || "balanced";
    return {systems: systems, ws: wordSystem(systems, theme, tables), level: level, size: size, theme: theme,
            biome: o.biome || "", people: o.people || "", acceptance: acceptance};
  }

  function vendor(tables, rng, ctx, name, ancestry, usedFamily, usedHooks) {
    ancestry = String(ancestry || "").replace(/^\s+|\s+$/g, "").toLowerCase() || pickAncestry(tables, rng.fork("ancestry"), ctx);
    name = String(name || "").replace(/^\s+|\s+$/g, "") || personName(tables, rng.fork("name"), ancestry, ctx.ws, usedFamily);
    var p = personality(tables, rng.fork("personality"), ctx.ws, ctx.theme, usedHooks);
    return {name: name, ancestry: ancestry, personality: p[0], notes: "", hook: p[1]};
  }

  function shop(tables, rng, ctx, o) {
    var ws = ctx.ws, theme = ctx.theme, kind = o.kind;
    var sub = o.subkind || pickSubkind(tables, kind, ws, rng.fork("sub"), !!o.first);
    var wealth = pickWealth(tables, theme, rng.fork("wealth"));
    var bonus = kind === "general" || kind === "services" ? 0 : parseInt(get(vocabRow(tables, "wealth", wealth), "bonus", 0), 10);
    var chance = ((tables.themes || {})[theme] || {}).uncommon_shop;
    var uncommon = !!chance && kind !== "general" && kind !== "services" && rng.fork("uncommon").chance(chance[0], chance[1]);
    var style = pickStyle(tables, wealth, rng.fork("style"));
    var v = vendor(tables, rng.fork("vendor/0"), ctx, "", "", o.used_family || [], o.used_hooks || []);
    var label = String(o.name || "").replace(/^\s+|\s+$/g, "") ||
      shopName(tables, rng.fork("name"), ws, sub, kind, style, v.name, theme, o.taken || []);
    return {kind: kind, subkind: sub, name: label, wealth: wealth, level_bonus: bonus, stocks_uncommon: uncommon, style: style,
            services: servicesFor(tables, sub, ws, wealth), notes: "", vendor: v};
  }

  function rollVendor(tables, seed, town, o) {
    o = o || {};
    var ctx = townContext(tables, town);
    return vendor(tables, new R(R.canonicalSeed(seed)).fork("vendor/" + (o.n || 0)), ctx, o.name, o.ancestry, o.used_family || [],
                  o.used_hooks || []);
  }

  function rollShop(tables, seed, town, o) {
    o = o || {};
    var ctx = townContext(tables, town);
    var rng = new R(R.canonicalSeed(seed)).fork("add/" + (o.n || 0));
    var kind = o.kind || rng.fork("kind").pick(shopKinds(tables, ctx.size, rng.fork("kinds"), ctx.ws));
    return shop(tables, rng, ctx, {kind: kind, subkind: o.subkind || "", name: o.name || "", taken: o.taken_names || [],
                                   used_family: o.used_family || [], used_hooks: o.used_hooks || [], first: !!o.first});
  }

  function rollTown(tables, seed, o) {
    o = o || {};
    seed = R.canonicalSeed(seed);
    var rng = new R(seed);
    var ctx = townContext(tables, o), ws = ctx.ws;
    var townLabel = String(o.name || "").replace(/^\s+|\s+$/g, "") ||
      townName(tables, rng.fork("town/name"), ws, ctx.theme, ctx.biome, ctx.size, o.taken_names || []);
    var plan = shopKinds(tables, ctx.size, rng.fork("town/kinds"), ws).map(function (k) { return [k, ""]; });
    serviceSubs(tables, ctx.size, rng.fork("town/services"), ws).forEach(function (s) { plan.push(["services", s]); });
    var shops = [], usedFamily = [], usedHooks = [], shopNames = [], seenKinds = [];
    plan.forEach(function (entry, i) {
      var s = shop(tables, rng.fork("shop/" + i), ctx, {kind: entry[0], subkind: entry[1], name: "", taken: shopNames,
                                                        used_family: usedFamily, used_hooks: usedHooks,
                                                        first: seenKinds.indexOf(entry[0]) === -1});
      seenKinds.push(entry[0]);
      shopNames.push(s.name);
      var parts = s.vendor.name.split(" "), surname = parts[parts.length - 1];
      if (surname) usedFamily.push(surname);
      if (s.vendor.hook) usedHooks.push(s.vendor.hook);
      shops.push(s);
    });
    return {name: townLabel, region: String(o.region_name || "").replace(/^\s+|\s+$/g, "") || region(tables, rng.fork("town/region"), ws),
            notes: notesLines(tables, rng.fork("town/notes"), ws, ctx.theme, ctx.acceptance),
            theme: ctx.theme, biome: ctx.biome, people: ctx.people, acceptance: ctx.acceptance, size: ctx.size, level: ctx.level,
            systems: ctx.systems, word_system: ws, seed: seed, revision: parseInt(tables.revision || 0, 10), shops: shops};
  }

  // Master step 146 (TG 13): the Town builder page's per-field dice -- one piece of a town, shop or vendor from its own fork of a seed
  // (the page passes a fresh seed, so a re-rolled field is no longer what the town's seed gives). Not part of the seed's promise.
  function rollPiece(tables, seed, town, what, o) {
    o = o || {};
    var ctx = townContext(tables, town), rng = new R(R.canonicalSeed(seed)).fork("piece/" + what);
    if (what === "townName") return townName(tables, rng, ctx.ws, ctx.theme, ctx.biome, ctx.size, o.taken_names || []);
    if (what === "region") return region(tables, rng, ctx.ws);
    if (what === "notes") return notesLines(tables, rng, ctx.ws, ctx.theme, ctx.acceptance);
    if (what === "shopName") {
      var style = pickStyle(tables, o.wealth || "modest", rng.fork("style"));
      return shopName(tables, rng.fork("name"), ctx.ws, o.subkind || "", o.kind || "general", style, o.owner || "", ctx.theme,
                      o.taken_names || []);
    }
    if (what === "services") return servicesFor(tables, o.subkind || "", ctx.ws, o.wealth || "modest");
    throw new Error("unknown piece " + what);
  }

  root.TGTownGen = {rollTown: rollTown, rollShop: rollShop, rollVendor: rollVendor, rollPiece: rollPiece, shopKinds: shopKinds,
                    sizeForLevel: sizeForLevel};
})(typeof window !== "undefined" ? window : this);
