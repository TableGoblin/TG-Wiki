// Encounter files (format "tablegoblin-encounter"), shared by the Encounter builder and Map prep. Version 2 names a bestiary creature by its
// Table Goblin id (`id`). A creature in an older file or an older saved list still has the older `key` field instead; it is found by its
// name and level in the site's creature lists, and the older field is dropped.
(function () {
  "use strict";
  var VERSION = 2;
  function older(c) { return !!c && c.source === "bestiary" && "key" in c; }
  window.TGEncounterFile = {
    VERSION: VERSION,
    // True while any entry still carries the older field.
    needs: function (list) { return (list || []).some(older); },
    // Give each older entry the one creature row ([id, name, level, rarity, system, ...]) with its name and level, then drop its older
    // field. With `last` false an entry with no match keeps that field for a later pass with more rows (the legacy list); with `last` true
    // it keeps its name only, which the bot reads.
    upgrade: function (list, creatures, system, last) {
      (list || []).forEach(function (c) {
        if (!older(c)) return;
        if (!c.id) {
          var hits = (creatures || []).filter(function (r) {
            return r[1] === c.name && r[2] === +c.level && (system !== "pf2e" && system !== "sf2e" || r[4] === system); });
          if (hits.length === 1) c.id = hits[0][0];
        }
        if (c.id || last) delete c.key;
      });
    },
    // A copy of the file as it is downloaded: the current version, ids and names only.
    outgoing: function (data) {
      var out = JSON.parse(JSON.stringify(data));
      out.version = VERSION;
      (out.creatures || []).forEach(function (c) { if (c) delete c.key; });
      return out;
    }
  };
})();
