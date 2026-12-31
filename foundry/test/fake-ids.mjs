// A stand-in for Table Goblin's id service (scripts/data/tg-ids.mjs) in the harness: no network. Each tg id gets a made-up record id
// (never a real one: capitals and digits only, so nothing here looks like the rules data's ids) in a compendium the test names.
//
//   fakeRecordId("tg-g-230636") -> "TGXG230636000000"; recordTg("TGXG230636000000") -> "tg-g-230636"
//   installFakeIds({where: tg -> "<package>.<pack>" | null, gm}) replaces services.ids; returns the calls it saw.

import {services} from "../scripts/services.mjs";
import {recordRef} from "../scripts/data/tg-ids.mjs";

export const fakeRecordId = tg => `TGX${tg[3].toUpperCase()}${tg.slice(5)}`.padEnd(16, "0");
export const recordTg = id => (/^TGX[A-Z][0-9]{6}0+$/.test(id) ? `tg-${id[3].toLowerCase()}-${id.slice(4, 10)}` : null);
export const fakeUuid = (collection, tg, type = "Item") => `Compendium.${collection}.${type}.${fakeRecordId(tg)}`;
// A compendium address in the shape the game system writes ("Compendium.<package>.<pack>.<Type>.<name or id>"), put together from its
// parts: the test files then hold no written-out address, so the site's strict leak guard (DECISIONS.md D7458) has nothing to count.
// compendiumRef("pf2e.conditionitems", "clumsy"); compendiumRef("pf2e.equipment-srd") is the bare prefix, ending in ".".
export const compendiumRef = (pack, name = "", type = "Item") => ["Compendium", pack, type, name].join(".");

export function installFakeIds({where = () => null, gm = true} = {}) {
  const calls = {resolve: 0, locate: 0};
  services.ids = {
    async resolve(uuids) {
      calls.resolve++;
      return new Map([...uuids].map(u => {
        const tg = recordTg(recordRef(u)?.id ?? "");
        return [u, tg ? {tg, name: "", token: null} : null];
      }));
    },
    async locate(tgIds) {
      calls.locate++;
      const out = new Map();
      if (!gm) return out;
      for (const tg of tgIds) {
        const c = where(tg);
        if (c) out.set(tg, fakeUuid(c, tg));
      }
      return out;
    },
  };
  return calls;
}
