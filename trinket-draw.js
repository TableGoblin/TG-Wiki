/* Table Goblin -- the Pocket trinkets draw (window.TGTrinketDraw), shared by the Pocket trinkets page and the site data API
   (api/v1/lib/trinket-draw.mjs): the bot's own filters and draw over the page's data (pocket-trinkets-data.js, window.TG_TRINKETS).
   A creature rolls the die (data.die); on data.on it carries one, half the time from its own ancestry's list when it has one.
   Pure functions: the data, the filters and an optional rng (default Math.random) are arguments. ES5.

   A trinket row: [text, silly 0/1, hook 0/1]; filters: {silly: keep silly ones, hooks: keep adventure hooks}
   window.TGTrinketDraw = { known, rows, rollCarry, draw } */
(function (root) {
  "use strict";

  function known(data, name) {
    for (var i = 0; i < data.ancestries.length; i++) if (data.ancestries[i][0] === name) return data.ancestries[i][1];
    return null;
  }

  function keep(row, filters) { return (filters.silly || !row[1]) && (filters.hooks || !row[2]); }

  // The rows of one list ("" = the general list) that the filters keep.
  function rows(data, name, filters) {
    return (name === "" ? data.general : (known(data, name) || [])).filter(function (row) { return keep(row, filters || {}); });
  }

  // The carry roll: {roll: 1..die, carries: roll === data.on}.
  function rollCarry(data, rng) {
    var roll = Math.floor((rng || Math.random)() * data.die) + 1;
    return {roll: roll, carries: roll === data.on};
  }

  // One trinket for a creature of ancestry `name` ("" = any): {text, list ("General" or the ancestry)}, or null when filtered out.
  function draw(data, name, filters, rng) {
    var r = rng || Math.random;
    var own = name ? rows(data, name, filters) : [], general = rows(data, "", filters);
    var useOwn = own.length > 0 && r() < 0.5, source = useOwn ? own : general;
    if (!source.length) { source = own; useOwn = own.length > 0; }
    if (!source.length) return null;
    return {text: source[Math.floor(r() * source.length)][0], list: useOwn ? name : "General"};
  }

  root.TGTrinketDraw = {known: known, rows: rows, rollCarry: rollCarry, draw: draw};
})(typeof window !== "undefined" ? window : this);
