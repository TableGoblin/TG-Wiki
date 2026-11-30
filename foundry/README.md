# PF2e Table Goblin Tools

Table Goblin's free GM tools inside Foundry VTT. Table Goblin is a tabletop RPG Discord bot and a set of web tools at [tablegoblin.com](https://tablegoblin.com); this module
brings the web tools to your table.

## Tools

- **GM Screen** -- the rules a GM reaches for mid-session: conditions, DCs by level, DC adjustments, simple DCs and 50+ more
  sections in three groups. Tick the sections you want, untick parts of a section you don't need, fold, search the whole screen,
  post any part to chat, or save the shown sections as a journal entry. Ticks are remembered per user. The world's game system
  picks the screen.

- **Crit cards** -- critical hit and fumble cards in chat. On a Strike or spell attack roll that qualifies (a natural 20, a natural-1
  fumble, or every critical, chosen separately for player characters and for NPCs), a card is drawn for the attack's damage type,
  mode and traits and posted for everyone. Offer 2 or 3 cards and the player who rolled picks privately (the GM can pick for them,
  and picks for NPCs); no pick in 30 seconds and one is chosen at random. Off by default; a "Draw a card" button on critical and
  fumbled attack rolls works either way. The card's conditions apply to the target (critical cards) or the roller (fumble cards)
  through the GM's client, with an Undo button for GMs (or after a GM confirms, or never: a setting). Cards say what happens to the
  damage; the GM applies it (the module never changes a roll).
- **Towns & Shops** -- one "Roll a town" button (size, theme, biome, people and seed are optional picks). The town goes into the
  Journal (**Table Goblin > Towns**, one entry per town: an overview page and a page per shop with its vendor, personality, hook and
  services) and each shop becomes the system's own loot actor set to **Merchant** (**Actors > Table Goblin Towns > the town**),
  stocked from the system's equipment compendium. GMs only until you share a merchant (Observer lets players open it and buy). The
  same seed and picks give the same town again.

More tools follow (pocket trinkets, monster parts, a treasure planner, NPC import).

## Install

In Foundry's setup screen: **Add-on Modules -> Install Module**, paste this manifest URL and click Install:

```
https://github.com/TableGoblin/TG-Wiki/releases/latest/download/module.json
```

Foundry VTT v14 (v13 also works). Enable the module in a world whose game system is `pf2e` or `sf2e` (the module stays idle in any
other world).

## Use

- The GM Screen button sits at the bottom of the **Token controls** (left toolbar). A keybinding can be set under
  **Configure Controls**. Macros: `game.modules.get("pf2e-table-goblin-tools").api.open("gm-screen")`.
- **Game Settings -> Configure Settings -> PF2e Table Goblin Tools -> Open Table Goblin settings**: one window with a tab per tool.
  The **Permissions** tab chooses which roles (Player, Trusted Player, Assistant GM, Game Master) may open the settings window
  and each tool. Everything is Game Master only until you allow more roles.
- Crit cards: turn them on, and choose the rules, the number of cards, the card style and who sees the card, on the **Crit cards**
  tab. Macros: `api.critCards.draw(messageId)` draws for an attack-roll chat message.
- Towns & Shops: the Towns button in the Token controls, or `api.open("towns")`; the **Towns** tab sets the quick roll's default
  size and theme. Macros: `api.towns.roll({seed, size, theme, biome, people})` (all optional) rolls straight into the world.

## Data and privacy

The module downloads public data files from `https://tablegoblin.com/api/v1/` and saves them in your browser (IndexedDB) so the
tools work offline; a copy bundled with each release is the last fallback. It sends nothing about you, your world or your
players, needs no login and runs no code from the network (the tools' code ships inside the module).

## Credits

Rules text © Paizo Inc., used under the ORC License and the Open Game License 1.0a (see [ORC-NOTICE.md](ORC-NOTICE.md) and
[tablegoblin.com/legal.html](https://tablegoblin.com/legal.html)). Table Goblin is an independent product. It is not published,
endorsed, sponsored, or specifically approved by Paizo Inc. Pathfinder and Starfinder are trademarks of Paizo Inc.

## Development

No build step: plain ES modules, loaded by Foundry as they are. Tests run in a browser: serve this folder over http (the bot
repo's `tools/site_api_serve.py --directory <this folder> --port 8994` sends the right types and CORS) and open `test/index.html`;
`test/preview.html` renders the windows with the bundled data outside Foundry. Releases: push a tag `module-vX.Y.Z`; the workflow
runs `tools/build_release.py` and publishes `module.json` + `module.zip` on a GitHub Release.
