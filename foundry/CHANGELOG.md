# Changelog

## 0.3.0 (unreleased)

- New tool: **Towns & Shops**. One "Roll a town" button that works with no input; size, theme, biome, people and seed are optional
  picks (the site's Town builder's lists, for your world's system). The town, its shops, vendors, personalities, hooks and services
  come from the same generator as the site and the Discord bot.
- Each town is one Journal entry in **Table Goblin > Towns**, named after the town: an overview page (region, notes, the seed and
  picks, the shops with links to their merchants) and a page per shop (vendor, personality, hook, services, stock with item links).
- Each shop is the system's own loot actor set to **Merchant**, in **Actors > Table Goblin Towns > <town>**, stocked from the
  installed system's equipment compendium (quantities included; ammunition in its batch), with the vendor details in its description.
  Starfinder worlds stock from Starfinder equipment; items with no compendium entry are left off and listed on the shop's page.
- The same seed and picks give the same town and the same shelves; rolling them again opens the town already in the world instead
  of making a copy. Only GMs can roll (it creates documents); journals and merchants start GM-only until you share them.
- A **Towns** tab in the settings window (the quick roll's default size and theme), a Towns button in the Token controls,
  `api.open("towns")` and `api.towns.roll(opts)` for macros.
- The bundled data snapshot is refreshed (shop items carry the compendium references the module resolves).

## 0.2.1 (unreleased)

- Fix: the released 0.2.0 was built before the conditions feature below, so crit cards stated their conditions but never applied
  them. 0.2.1 ships it.
- Conditions named on a card (and on its picker and the applied line) are condition links, like the system's own chat cards
  (Clumsy 1, Off-Guard, Prone ...), from the installed system's condition entries.
- Every card shows a "Drag onto a token or sheet" row, whatever the Apply setting (the manual fallback): each condition as the
  system's condition link with its value (Clumsy 1), persistent damage as the system's draggable persistent-damage roll, the card's
  save as a check link with its DC, and each timed or custom effect (a penalty, "until the end of its next turn", off-guard to one
  attacker) as a link that drops the effect item onto a token or sheet.
- Crit cards apply their conditions (on by default; or after a GM confirms; or never): critical cards act on the attack's target,
  fumble cards on the roller, through the active GM's client only. Conditions with a duration become an effect that grants the
  condition and expires on the right creature's turn; penalties (AC, attacks, saves, Perception, damage, Speed, further attacks this
  turn) become effects with modifiers; persistent damage, prone, "off-guard to you" (only against that attacker), a dropped weapon
  and the card's save (rolled by the creature against the DC, then that result's effects) apply too; "can't use reactions" is a
  reminder effect. A line in chat says what was applied and what the GM still handles (damage), with an Undo button for GMs. A card
  drawn on a player's client always waits for a GM's yes.
- The Crit cards tab: settings side by side in pairs (the two checkboxes, the two rules, cards offered and card style).

## 0.2.0 (2026-11-29)

- Crit cards: critical hit and fumble cards drawn in chat on a Strike or spell attack roll, read from the system's own roll data (the
  degree of success, the natural d20, the attack's damage types, mode and traits). Rules like the Table Goblin bot's: off, natural 20 /
  natural 1, or every critical, separately for player characters and NPCs; a natural 20 always draws, and one that still misses deals
  no damage while the card's other effects apply. 1 card posts at once; with 2 or 3 the player who rolled picks in a private chat
  message (the GM can pick for them and picks for NPCs), and after 30 seconds one is chosen at random. The chosen card posts for
  everyone (or the roller and GMs, or GMs only; a whispered or blind roll keeps its card private). No card repeats within a combat
  while others fit. Off by default; a "Draw a card" button on critical and fumbled attack rolls for the roles the Permissions tab
  allows. Damage changes are stated on the card for the GM, not applied.

## 0.1.0 (2026-11-29)

- First version: the GM Screen (Pathfinder and Starfinder, picked by the world's game system), the one Table Goblin settings
  window (General, Permissions and a tab per tool), per-role access to the settings and each tool, data from tablegoblin.com
  saved in the browser with a bundled snapshot for offline play.
