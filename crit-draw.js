/* Table Goblin -- the Critical cards draw (window.TGCritDraw), shared by the Critical cards page and the site data API
   (api/v1/lib/crit-draw.mjs). A port of the bot's own draw over the page's data (crit-cards-data.js, window.TG_CRIT_CARDS); several
   ticked damage types mean any of them. Pure functions: the data and an optional rng (default Math.random) are arguments. ES5.

   A card row: [id, deck, tier, genre, title, flavor, text, types, modes, traits, damage words, needsMap, gmRun]
   window.TGCritDraw = { tierOf, eligible, pools, shuffle, draw, selfCheck } */
(function (root) {
  "use strict";

  function tierOf(data, level) {
    var l = Math.max(1, Math.min(20, parseInt(level, 10) || 1));
    for (var i = 0; i < data.tierEdges.length; i++) if (data.tierEdges[i][0] === l) return data.tierEdges[i][1];
    return "minor";
  }

  function eligible(data, deck, tier, mode, genre, traits) {
    return data.cards.filter(function (c) {
      return c[1] === deck && c[2] === tier && (c[3] === genre || c[3] === "universal") && c[8].indexOf(mode) >= 0 &&
        c[9].every(function (t) { return traits.indexOf(t) >= 0; }) && !c[11];
    });
  }

  function pools(data, deck, tier, types, mode, genre, traits) {
    var all = eligible(data, deck, tier, mode, genre, traits);
    var primary = all.filter(function (c) { return types.some(function (t) { return c[7].indexOf(t) >= 0; }); });
    var fallback = all.filter(function (c) { return c[3] === "universal" && c[7].length === 1 && c[7][0] === "any"; });
    return {primary: primary, fallback: fallback};
  }

  function shuffle(a, rng) {
    var r = rng || Math.random;
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // opts: {deck, mode, genre, tier, types: [damage types], traits: [traits]}; shown: {id: true} of the cards already drawn this run
  // (skipped while others remain). Returns {cards: up to 3 rows, repeats: the pool ran out so cards repeat, fits: cards that fit}.
  function draw(data, opts, shown, rng) {
    var mode = opts.deck === "crit" && opts.mode === "save" ? "melee" : opts.mode;
    var p = pools(data, opts.deck, opts.tier, opts.types || [], mode, opts.genre, opts.traits || []), chosen = [], repeats = false;
    var seen = shown || {};
    function take(pool, skip) {
      shuffle(pool.filter(function (c) { return !skip[c[0]] && chosen.indexOf(c) < 0; }), rng).forEach(function (c) { if (chosen.length < 3) chosen.push(c); });
    }
    take(p.primary, seen);
    if (chosen.length < 3) take(p.fallback, seen);
    if (chosen.length < 3) { repeats = true; take(p.primary, {}); if (chosen.length < 3) take(p.fallback, {}); }
    return {cards: chosen, repeats: repeats, fits: p.primary.length + p.fallback.length};
  }

  // The bot's draw fixtures (data.selfTest) this port must reproduce: returns the fixtures that differ ([] when all match).
  function selfCheck(data) {
    return data.selfTest.filter(function (f) {
      var p = pools(data, f[0], f[1], f[2] ? [f[2]] : [], f[3], f[4], f[5]);
      var ids = p.primary.concat(p.fallback).map(function (c) { return c[0]; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort();
      return JSON.stringify(ids) !== JSON.stringify(f[7]) || f[6].some(function (id) { return ids.indexOf(id) < 0; });
    });
  }

  root.TGCritDraw = {tierOf: tierOf, eligible: eligible, pools: pools, shuffle: shuffle, draw: draw, selfCheck: selfCheck};
})(typeof window !== "undefined" ? window : this);
