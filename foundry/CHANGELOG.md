# Changelog

## 0.10.0

- Reads the site's data files version 2 (`api/v2`), which name rules records by Table Goblin ids only.
- Towns & Shops, the Treasure Planner and Monster parts look those ids up on Table Goblin's service in every world, linked or not.
  The lookups send only record ids, with no key; a linked world also sends its key, only for bigger batches. If the service can't
  be reached, shop and treasure items are made without a compendium link and Monster parts goes by the creature's name.
- **Our own language names.** Each translator language now shows Table Goblin's own name for it (Eliren, Sloggak, Kharmald ...),
  and chat cards say "Spoken in Eliren". A tag takes our name, or an alias you set.
- **Languages tab.** In the Table Goblin settings window, every one of our languages is listed with a short line about its people and an
  alias box: type the names your game uses for it (for example goblin, tengu). A chat tag then takes our name or any of your
  aliases, and a character with an aliased language on their sheet can read it. An alias belongs to one language. The tab also
  names your game's languages that aren't an alias yet, and shows a short note that these are original Table Goblin languages.
  Saved for the world.
- **Quick links.** Each of your game's languages that isn't linked yet has a **Link to...** menu of our languages: pick one and that
  name becomes its alias, saved at once.
- **No built-in or old language names.** The module no longer carries its own list of language names (old names like the ones
  0.9.0 accepted, and the generic built-in names): a tag takes our name or a GM's alias, and a sheet's language matches by the
  game system's id or a GM's alias. `| common` still posts plain English.

## 0.9.0
- Language tags work with the VTT v14 rich-text chat box (the line arrives as HTML); a refused line goes back into the editor.

- **Language tags in chat.** In a linked world, end a chat line with a language tag, the same way as in Discord:
  `Ready your axes! | dwarven` (also the long forms `| lang ...` and `| language: ...`). The line posts in that language, in
  character, with "Spoken in Dwarven" under it. `| common` posts plain English. Free for any
  linked campaign.
- **Who reads the English.** The English (and how it's said aloud) is whispered to the GMs and to each player who owns a character
  that speaks the language. It is never in the public message.
- **The speaker must know it.** A player's token or assigned character must speak the language; if not, the line isn't posted. A GM
  may speak any language, also as an NPC.
- **Missing words.** If the word list lacks a word, nothing is posted. Only you see a preview, with [?] for each missing word, and a
  **Post anyway** button that posts it with each missing word in stand-in letters.
- **No link, no line.** Without a linked campaign, or when the translator can't be reached, a tagged line is refused with one short
  line and your text goes back into the chat box. The language list comes from the translator and is read once per session.

## 0.8.0

- **Campaign link.** A GM can link the world to their Table Goblin campaign in Discord. Get the key from your GM dashboard
  (**Rules**, then **VTT link key**) and paste it on the new **Campaign link** part of the **General** tab. Linking is free.
- **The key stays in your browser.** It is never saved in the world, so players can't see it. To use another computer, paste the
  same key there too. **Unlink this browser** forgets it.
- **Plain status.** The tab says whether you are linked, which premium features are available, or that the service can't be
  reached. The link is checked when the world loads and when the settings window opens; **Check now** asks again. If the service
  can't be reached, the last answer counts for 3 days.
- **One campaign, one world.** If the key was used in another world, the link moves here and the tab tells you.
- **Privacy.** Nothing is sent unless a campaign is linked. When one is, the GM's browser sends the link key's check and the
  world's id to Table Goblin's translator service.
- For later tools: a tool can need the link or a premium feature. Until it's met, the tool shows locked with a short reason.
- The **Developer** section of the **General** tab is hidden. It's only for testing unpublished data.

## 0.7.0

- **Creature tokens have moved** to their own free module, **Table Goblin Creature Tokens**, so this module fits the VTT's listing
  guidelines. The **Creature tokens** tab now shows where to get it. Install link: https://tablegoblin.com/creature-tokens.html#vtt-module
- **Your token art stays.** Images already saved in your Data folder keep working. The tokens module brings over your token options
  the first time a GM loads the world, and its **Fix old token image paths** setting repoints any image that still uses the old module.
- The token macros (`api.tokens.*`) now live in the tokens module: `game.modules.get("table-goblin-creature-tokens").api`.

## 0.6.0

- Added creature tokens; withdrawn, see 0.7.0.

## 0.5.5

- **New icon.** The **Table Goblin** button in the left-hand scene controls and the **Table Goblin Tools** hotbar macro now show the
  Table Goblin logo in color in place of the goblin face. A macro the module made earlier switches to it on the GM's next load, unless
  its image was changed by hand.

## 0.5.4

- **Region colors.** Each region folder under **Table Goblin Towns** (Journal and Actors) gets its own color from a fixed, readable
  palette, so regions stand apart at a glance. A region always gets the same color in both trees. Existing region folders are colored
  on the GM's next load.
- **Town titles show the size, not the level.** A town's journal entry and Actors folder are now named like "Elderstead (Town)":
  Village, Town, City or Metro. Towns named "(Lv4)" by earlier versions are renamed on the GM's next load; a town you renamed
  yourself keeps your name.
- **Fewer repeats.** The town tables now have many more law, mood and welcome lines and shop-name words. A new town also avoids a law
  or mood line and a shop name another town in your world already uses, when the tables have another.

## 0.5.3

- The **Table Goblin Tools** hotbar macro uses the goblin face too. A macro the module made earlier switches to it on the GM's next load, unless its image was changed by hand.

## 0.5.2

- The **Table Goblin** group in the left-hand scene controls now shows the Table Goblin goblin face instead of a d20.

## 0.5.1

- Monster parts work for **any creature**, not only the ones Table Goblin's Monster Parts page lists. A creature the site's data
  doesn't list (an older creature such as an Owlbear, or a homebrew one) is worked out from its own traits, level,
  rarity, Strikes, abilities and resistances by the same Salvage rule the Discord bot and the site use: the same parts, skills and DC
  the bot would give it (a construct's material and element too, e.g. Timber Limb of the Wood Golem). The rule's tables come with the
  site's monster parts data; an older saved copy without them borrows them from the copy bundled with the module.
- Part names use the creature's name as your game system names it (the actor's own name), never the site's display name, also for
  creatures the site lists.
- Starfinder: creatures the Starfinder data doesn't list are worked out the same way once tablegoblin.com publishes Starfinder
  creature parts.
- Humanoids and giants still give none. A creature with no traits gets none, and the GM's note says why (give it its creature
  traits, such as animal or beast); so does one the rule gives nothing.

## 0.5.0

- New tool: **Treasure Planner**, the planner from tablegoblin.com inside your VTT. Set the party's level and players (they start
  from the world's party actor, or its player characters; **Use the party** sets them again), the encounters to split the level's
  treasure into and whether uncommon or rare items may turn up, then **Roll treasure**. GM Core's Party Treasure by Level is rolled
  on the per-level treasure tables, as the Table Goblin bot does (a rune or material result says "choose base item"); Starfinder
  worlds get random Starfinder items of each slot's level and kind, with amounts in credits. The split balances the encounters by
  value. 🎲 rolls one item again; the plan and each list can be renamed; changing the players changes the coin (the items stay) and
  changing the encounters splits it again.
- The world keeps one plan per party level (a world setting; nothing in the Journal). Plans for other levels are listed and open
  with a click.
- **Give**: a list's items, from the system's equipment compendium, and its coin go onto a character, the party actor or a new loot
  actor (in **Actors > Table Goblin Treasure**, made the first time); the list is marked given (to whom and when) and greyed out, keeps
  out of later re-splits, and is never paid twice. Items with no compendium entry (and rune or material results) are named in the
  chat note to add by hand. **Mark as given** / **Mark as not given** only change the record.
- A chat note lists what was given, with item links: whispered to the GMs by default (or everyone, or no note: the Treasure tab).
- **Copy as text**, **Download for Table Goblin** (the site's plan file; the Discord bot imports it under Loot & Treasure > Treasure
  plans) and **Load a plan** (the site's file, or a plan the bot exported).
- A **Treasure** settings tab (encounters per level, the uncommon / rare defaults, the chat note) and a Permissions row; the tool is
  in the Table Goblin scene-control group, the launcher and the Token controls. Only GMs roll and give. Macros (GM client):
  `api.treasure.roll(opts)`, `api.treasure.give(level, listId, actor)`, `api.treasure.mark(level, listId, given)`,
  `api.treasure.remove(level)`, `api.treasure.plan(level)` / `plans()`, `api.treasure.party()`, `api.treasure.budget(level, players)`.
- The data it uses is the site's town loot data the module already downloads (no new download).

## 0.4.0

- New tools: **Monster parts** and **Pocket trinkets**, switched on **per encounter** by a GM: two toggles in the Combat Tracker
  header (🦴 Monster parts, 🪙 Pocket trinkets). New encounters start with both off; each tool's settings tab can make new
  encounters start with it on.
- When a creature on the enemy side (an NPC in the opposition, no player's) is defeated in an encounter with a toggle on -- the
  tracker's defeated mark, the dead status, or 0 Hit Points -- the module puts **treasure items with no Price** on it (its token's
  own copy for an unlinked token) for the party to loot. They are flavor, not loot: no Price, can't be sold, marked as Table
  Goblin's. Each creature gets them once per encounter; switching a toggle on mid-fight covers the creatures already down. Player
  characters, allies and neutral creatures are never touched. Only the active GM's client adds items.
- Monster parts: the parts Table Goblin's Monster Parts page and Discord bot give for the creature, named after it, with its level and
  Light Bulk; every part it can give (default) or one random part. Each part names the skill and DC that salvage it. Humanoids and
  giants give none; a creature Table Goblin doesn't list gets none (the GM's note says so). Starfinder worlds: parts work as soon as
  tablegoblin.com publishes Starfinder creature parts (no module update needed); until then the GM's note says they aren't
  available for Starfinder yet.
- Pocket trinkets: a creature with an ancestry trait or the humanoid trait (never a mindless one) carries one worthless trinket from
  the site's lists on a chance roll -- 25% by default, like the bot's d4-on-a-4, set as a percent on the tab -- half the time from its
  ancestry's own list. Silly and story-hook trinkets can be left out.
- A short chat note lists what was added, with links: whispered to the GMs by default (or everyone, or no note).
- Two new settings tabs (and rows on the Permissions tab); both tools are in the Table Goblin scene-control group and the launcher
  (they open their tab). Macros (GM client): `api.parts.forActor(actor)`, `api.trinkets.forActor(actor)`, and
  `api.parts.setEncounter(combat, on)` / `api.trinkets.setEncounter(combat, on)`.

## 0.3.2 (unreleased; in 0.4.0)

- Towns & Shops: the window's body now scrolls, so with many towns the Activate / Deactivate / Restock buttons and the
  footer links (the website and the Table Goblin Discord) stay reachable. The window is capped at 90% of the screen height.

## 0.3.1 (unreleased)

- Towns & Shops: **one active town per world**, like the Table Goblin bot's active settlement. Players see every town's name (its
  journal entry and overview page); only the active town's shop pages and merchants open for them (Observer: the system's merchant
  sheet lets them buy while a GM is online). Activating a town closes the shops of the one before. Only the default ownership
  changes; per-player ownership you set yourself stays. Activate / Deactivate in the Towns window (which now lists the world's towns
  and marks the active one) and in a town journal's header menu; `api.towns.activate(journalOrKey)`, `api.towns.deactivate()`,
  `api.towns.active()`, `api.towns.list()`.
- Towns & Shops: **Restock**. A GM-only button on each merchant's sheet and **Restock all shops** for a town (window and journal
  header) draw fresh random shelves with the roll's rules (town level, shop wealth, the shop's kinds of goods). The module's stock is
  replaced (sold-out items can return, quantities reset); items you added by hand stay; the shop's journal page lists the new stock.
  The town's seed still rolls the same town and first shelves. `api.towns.restock(actor)`, `api.towns.restockTown(journalOrKey)`.
  Merchants from 0.3.0 carry no stock marks: there, the items the shop's journal page lists count as the module's stock.
- Towns & Shops: town names carry the level (**Elderstead (Lv4)**) on the journal entry and the Actors folder, and an optional
  **Region** field (remembered for your next roll; `region` in `api.towns.roll`) files the town under a folder of that name and
  shows it on the overview page.
- Folders: each tool makes its own top-level folder, **Table Goblin <Tool>**, when first used (Towns: **Table Goblin Towns** in the
  Journal and in Actors); the GM Screen's one journal sits at the top level. On a GM's first load of 0.3.1, the module's own town
  journals move out of the old **Table Goblin > Towns** journal folders, 0.3.0 towns get their level in their names and the new
  visibility (inactive), and the GM Screen journal moves to the top level. Nothing without the module's marks is moved, renamed or
  deleted; 0.3.0's old folders weren't marked, so if they end up empty the GM is told they can be deleted.
- Quick access for GMs: a **Table Goblin** group in the scene controls with a button per tool and the settings window; a
  **Table Goblin Tools** macro in each GM's first empty hotbar slot on their first load (never over a slot in use, never made again
  once made; off on the General tab); `api.open()` with no tool opens a small launcher.
- The windows' footer links to the Table Goblin Discord server (join link) instead of the bot install; the website link stays.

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
