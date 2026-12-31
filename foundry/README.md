# PF2e Table Goblin Tools

Table Goblin's free GM tools inside your VTT. Table Goblin is a tabletop RPG Discord bot and a set of web tools at [tablegoblin.com](https://tablegoblin.com); this module
brings the web tools to your table. Questions, ideas, bugs: [join the Table Goblin Discord](https://discord.gg/ppUXmVJdTV).

## Tools

- **GM Screen** -- the rules a GM reaches for mid-session: conditions, DCs by level, DC adjustments, simple DCs and 50+ more
  sections in three groups. Tick the sections you want, untick parts of a section you don't need, fold, search the whole screen,
  post any part to chat, or save the shown sections as a journal entry (**Table Goblin GM Screen**, at the top of the Journal).
  Ticks are remembered per user. The world's game system picks the screen.

- **Crit cards** -- critical hit and fumble cards in chat. On a Strike or spell attack roll that qualifies (a natural 20, a natural-1
  fumble, or every critical, chosen separately for player characters and for NPCs), a card is drawn for the attack's damage type,
  mode and traits and posted for everyone. Offer 2 or 3 cards and the player who rolled picks privately (the GM can pick for them,
  and picks for NPCs); no pick in 30 seconds and one is chosen at random. Off by default; a "Draw a card" button on critical and
  fumbled attack rolls works either way. The card's conditions apply to the target (critical cards) or the roller (fumble cards)
  through the GM's client, with an Undo button for GMs (or after a GM confirms, or never: a setting). Cards say what happens to the
  damage; the GM applies it (the module never changes a roll).
- **Towns & Shops** -- one "Roll a town" button (size, theme, biome, people, seed and your own region name are optional picks). The
  town goes into the Journal (**Table Goblin Towns > [region] > Elderstead (Town)**, one entry per town: an overview page and a page
  per shop with its vendor, personality, hook, services and stock) and each shop becomes the system's own loot actor set to
  **Merchant** (**Actors > Table Goblin Towns > [region] > Elderstead (Town)**), stocked from the system's equipment compendium. The
  same seed and picks give the same town again. Titles show the size (Village, Town, City, Metro), each region folder has its own
  color, and a new town avoids law and mood lines and shop names your other towns already use (so in a busy world those can
  differ from what the seed gives on the site).
  - **One active town per world**, like the Table Goblin bot's active settlement. Players see every town's name and overview page;
    only the active town's shop pages and merchants open for them (Observer, which the system's merchant sheet needs to buy; a GM
    must be online for purchases). Activating a town closes the shops of the one before. Only the default ownership changes:
    per-player ownership you set yourself stays.
  - **Restock**: a button on each merchant's sheet (GMs) and **Restock all shops** for a town give fresh random shelves with the same
    rules as the roll (town level, the shop's wealth, its kind of goods). Sold-out items can return and quantities reset; items you
    added by hand stay; the shop's journal page lists the new stock.

- **Monster parts** and **Pocket trinkets** -- flavor for the fight's aftermath, switched on **per encounter** by a GM (two toggles
  in the Combat Tracker header, 🦴 Monster parts and 🪙 Pocket trinkets; new encounters start with them off unless you change that
  on their settings tabs). When a creature on the enemy side is defeated (the tracker's defeated mark, the dead status, or 0 Hit
  Points) in an encounter with a toggle on, the module puts treasure items with **no Price** on it (its token's own copy for an
  unlinked token), so the party can loot them; they can't be sold. Each creature gets them once per encounter, and the GMs get a short
  whispered note with links (or everyone, or no note: a setting).
  - Monster parts: the parts Table Goblin's Monster Parts page and Discord bot give for that creature (Griffon Feathers, Griffon
    Talon ...), with its level and Light Bulk; every part it can give, or one random part. Each part names the skill and DC that
    salvage it, if you'd rather the party roll. **Any creature** works: one the site doesn't list (an older or homebrew creature) is
    worked out from its own traits, level, rarity, Strikes and abilities by the same Salvage rule, so it gets what the bot would give
    it. Parts carry the creature's name as your game system names it. Humanoids and giants give none; a creature with no traits gets
    a note saying so. Starfinder creature parts work as soon as tablegoblin.com publishes them; until then a Starfinder world gets a
    "not available for Starfinder yet" note.
  - Pocket trinkets: a creature with an ancestry trait or the humanoid trait (never a mindless one) may carry one worthless trinket
    from the site's lists: 25% of the time by default, like the bot (a percent on the tab; 100 = always), half the time from its
    ancestry's own list. The silly and story-hook entries can be left out.

- **Treasure Planner** -- a whole level's treasure for the party, like the planner on tablegoblin.com: set the party's level and size
  (they start from the world's party, or its player characters), how many encounters to split it into, and whether uncommon or rare
  items may turn up, then **Roll treasure**. GM Core's Party Treasure by Level is rolled on the per-level treasure tables (Pathfinder;
  Starfinder draws random Starfinder items of each slot's level and kind) and split so each encounter is worth about the same. 🎲
  rolls one item again; click a name to rename the plan or a list; changing the players or encounters splits it again.
  - The world keeps **one plan per party level**, like the Table Goblin bot's treasure plans. Each list can be **given**: its items
    (from the system's equipment compendium) and its coin go onto a character, the party actor or a new loot actor (**Actors > Table
    Goblin Treasure**), the list is marked given (who and when), and a short chat note lists what went where (whispered to the GMs
    by default). **Mark as given** only records it. A given list is never paid twice and stays as it is when the plan is split again.
  - **Copy as text**, **Download for Table Goblin** (the site's plan file, which the Discord bot imports) and **Load a plan** (a
    file from the site or one the bot exported).

More tools follow (NPC import).

## Campaign link

A GM can link the world to their Table Goblin campaign in Discord. Linking is free; premium tools (coming later) will need a
premium campaign, and a tool that needs the link shows locked with a short reason until then.

- Get the key in Discord: open your GM dashboard, then **Rules**, then **VTT link key**. The bot shows it once.
- Paste it on the **General** tab of the Table Goblin settings window and click **Link this browser**. The key stays in that browser
  only. It is never saved in the world, so players can't see it. To use another computer, paste the same key there too.
- The tab shows the link in plain words: not linked, linked, premium features available, or the service can't be reached (with the
  date of the last answer). **Check now** asks again; **Unlink this browser** forgets the key.
- The GM's browser checks the link when the world loads and when the settings window opens. If the service can't be reached, the
  last answer counts for 3 days.
- One campaign links to one world. Using the key in a second world moves the link there, and the tab says so.
- A shorter table key, made from the link key, goes into the world so players' browsers can use linked features (language tags). It
  can't check the link or change anything.

## Language tags

In a linked world (free), end a chat line with a language tag, the same way as in Discord: `Ready your axes! | kharmald`. The long
forms `| lang kharmald` and `| language: kharmald` work too. A tag takes Table Goblin's own name for the language, or an alias the GM
set on the Languages tab (for example dwarven). `/ic` lines count; other chat commands are left alone.

- The line posts in the language, in character as the speaker, with "Spoken in Kharmald" under it. `*Stage directions*`, links,
  inline rolls and HTML stay as typed.
- The English, and how it's said aloud, is whispered to the GMs and to each player who owns a character that speaks the language. It
  is never in the public message.
- The speaker is your selected token, else your assigned character. A player's speaker must know the language (its sheet's
  languages). A GM may speak any language, also as an NPC.
- Missing words: nothing is posted. Only you see a preview with [?] for each missing word and a **Post anyway** button, which posts
  it with each missing word in stand-in letters. The preview's button works once, in the browser that made it.
- `| common` posts the line in plain English. A short tag that isn't a language (`left | right`) is just text.
- No link, or the translator can't be reached: the line is refused with one short line, and your text goes back into the chat box.
  A language the translator doesn't list is refused the same way.
- The language list comes from the translator service, read once per session. The GM's browser translates with its link key; other
  browsers use the world's table key.

**Languages tab** (in the Table Goblin settings window): every one of Table Goblin's languages by its own name, with a short line about
its people and a box for aliases, the names your game uses for it (comma-separated). An alias belongs to one language. Below the table,
your game system's languages that a tag can't use yet each have a **Link to...** menu: pick one of our languages and that name becomes
its alias, saved at once. Saved for the world.

## Install

In the VTT's setup screen: **Add-on Modules -> Install Module**, paste this manifest URL and click Install:

```
https://tablegoblin.com/foundry-module/module.json
```

VTT version 14 (13 also works). Enable the module in a world whose game system is `pf2e` or `sf2e` (the module stays idle in any
other world).

## Use

- **Quick access for GMs**: a **Table Goblin** group in the scene controls (left toolbar) with a button for each tool (GM Screen,
  Crit cards, Pocket trinkets, Monster parts, Towns & Shops, Treasure Planner; the ones without a window open their settings tab) and the settings window. On each GM's first load the module also puts a **Table Goblin Tools** macro in
  that GM's first empty hotbar slot (never over a slot in use; made once, so a deleted macro stays deleted; turn it off on the
  **General** tab). The macro runs `game.modules.get("pf2e-table-goblin-tools").api.open()`, which opens a small launcher.
- The tool buttons also sit at the bottom of the **Token controls** for every role the Permissions tab allows. A keybinding for the
  GM Screen can be set under **Configure Controls**. Macros: `game.modules.get("pf2e-table-goblin-tools").api.open("gm-screen")`
  (also `"towns"`, `"treasure"`, `"crit-cards"`, `"trinkets"` and `"monster-parts"` for their settings tabs, `"settings"`).
- **Game Settings -> Configure Settings -> PF2e Table Goblin Tools -> Open Table Goblin settings**: one window with a tab per tool.
  The **Permissions** tab chooses which roles (Player, Trusted Player, Assistant GM, Game Master) may open the settings window
  and each tool. Everything is Game Master only until you allow more roles.
- Crit cards: turn them on, and choose the rules, the number of cards, the card style and who sees the card, on the **Crit cards**
  tab. Macros: `api.critCards.draw(messageId)` draws for an attack-roll chat message.
- Towns & Shops: the Towns button, or `api.open("towns")`; the **Towns** tab sets the quick roll's default size and theme. The
  window lists the world's towns with the active one marked, and Activate / Deactivate / Restock all shops for each; a town's
  journal sheet has the same buttons in its header menu. Macros (GM client): `api.towns.roll({seed, size, theme, biome, people,
  region})` (all optional) rolls straight into the world; `api.towns.activate(journalOrKey)`, `api.towns.deactivate()`,
  `api.towns.active()`, `api.towns.list()`, `api.towns.restock(actor)`, `api.towns.restockTown(journalOrKey)`.
- Treasure Planner: the Treasure button, or `api.open("treasure")`; the **Treasure** tab sets the encounters per level, the
  uncommon / rare boxes' defaults and who sees the chat note when a list is given. Only GMs roll and give (other roles the
  Permissions tab allows can look). Macros (GM client): `api.treasure.roll({level, players, encounters, uncommon, rare})` (all
  optional) rolls and stores that level's plan; `api.treasure.plan(level)`, `api.treasure.plans()`, `api.treasure.give(level, listId,
  actor)` (no actor: a new loot actor), `api.treasure.mark(level, listId, given)`, `api.treasure.remove(level)`,
  `api.treasure.party()`, `api.treasure.budget(level, players)`.
- Monster parts and Pocket trinkets: the toggles sit in the Combat Tracker header for GMs; each tool's tab turns its toggle on or off
  for the world, sets the default for new encounters and who sees the chat note (and the parts per creature, or the trinket chance
  and filters). Only the active GM's client adds items. Macros (GM client): `api.parts.forActor(actorOrToken, {mode})`,
  `api.trinkets.forActor(actorOrToken, {useChance})` (a macro draws a trinket without the chance roll unless `useChance: true`),
  `api.parts.setEncounter(combat, on)` / `api.parts.encounter(combat)` (the same for `api.trinkets`).
- Folders: each tool that writes several documents makes its own top-level folder named **Table Goblin <Tool>** the first time it
  is used (Towns: **Table Goblin Towns** in the Journal and in Actors; Treasure Planner: **Table Goblin Treasure** in Actors, only for a list given to a new loot actor); a single document (the GM Screen journal) sits at the top
  level; Monster parts and Pocket trinkets make no folders (their items live on the creatures). Updating from 0.3.0 moves the module's own town journals out of the old **Table Goblin > Towns** folders once, on a GM's
  load; nothing without the module's marks is moved, renamed or deleted.

## Data and privacy

The module downloads public data files from `https://tablegoblin.com/api/v2/` and saves them in your browser (IndexedDB) so the
tools work offline; a copy bundled with each release is the last fallback. It needs no login and runs no code from the network
(the tools' code ships inside the module).

Rules lookups need no link. Towns & Shops and the Treasure Planner send the Table Goblin ids of the items they need to Table
Goblin's lookup service (`tablegoblin-translator`) to find them in your system's compendium, and Monster parts sends the compendium
record id a defeated creature came from. These lookups send only record ids: no names, no key, nothing about your world. In a
linked world the link key goes along too, only so the service allows bigger batches. If the service can't be reached, shop and
treasure items are made without a compendium link and Monster parts goes by the creature's name.

The link is needed only for campaign features. When a GM links a campaign (see **Campaign link**), that GM's browser sends the link
key's check and the world's id to the same service, at world load, when the settings window opens and on **Check now**. In a linked
world, each browser also reads the translator's language list once per session, and a chat line with a language tag sends its text,
the language, the world's id and the table key (or the GM's link key) to the same service to be translated. Nothing else about you,
your world or your players is sent.

## Credits

Rules text © Paizo Inc., used under the ORC License and the Open Game License 1.0a (see [ORC-NOTICE.md](ORC-NOTICE.md) and
[tablegoblin.com/legal.html](https://tablegoblin.com/legal.html)). Table Goblin is an independent product. It is not published,
endorsed, sponsored, or specifically approved by Paizo Inc. Pathfinder and Starfinder are trademarks of Paizo Inc.

## Development

No build step: plain ES modules, loaded by Foundry as they are. Tests run in a browser: serve this folder over http (the bot
repo's `tools/site_api_serve.py --directory <this folder> --port 8994` sends the right types and CORS) and open `test/index.html`;
`test/preview.html` renders the windows with the bundled data outside Foundry. The General tab's Developer section (developer mode
and the site data address, for testing unpublished data) is hidden; to show it in one browser, run
`game.settings.set("pf2e-table-goblin-tools", "showDeveloper", true)` in the console (`false` hides it again). It also shows while
developer mode is already on. Releases: push a tag `module-vX.Y.Z`; the workflow
runs `tools/build_release.py` and publishes `module.json` + `module.zip` on a GitHub Release.
