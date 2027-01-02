# Command list audit (homepage preview, 2026-12-26)

Compared the handbook's command lists with the commands the bot really registers. The real list came from the bot's own start-up (`tests/real_tree.py` runs `PF2GMBot.setup_hook` against the test database), so it is exactly what Discord gets. The handbook side: `docs/commands.html` (built by `tools/commands_page.py`), `docs/class-commands.html` (`tools/class_commands_page.py`), and every `/tg...` mention and `<div class="cmd">` line in `docs/wiki.html` and the `docs/guide-*.html` pages. Nothing live was changed.

## Headline

- The bot registers **23 slash roots with 239 commands**, plus 2 right-click message commands (Edit post, Report a problem).
- The live Commands page lists **16 roots and 157 commands**. **82 real commands are missing**, including all of `/tgm`.
- Nothing on the live Commands page is stale: every command it lists still exists.
- The preview command page (`docs/preview/commands.html`) lists all of them, built from the real list.

## Missing from the live Commands page

Whole roots that aren't on it at all:

- `/tgcheck` (1 command)
- `/tglookup` (1 command)
- `/tgloot` (13 commands)
- `/tgm` (31 commands)
- `/tgroll` (1 command)
- `/tgshop` (21 commands)
- `/tgtown` (12 commands)

And inside a root that is listed:

- `/tgchar create build`
- `/tgchar levelup`
- The right-click commands Edit post and Report a problem.

**Why:** `tools/commands_page.py` loads the cogs into a bare bot and reads its tree, but `bot.py`'s `setup_hook` adds these roots by hand (`gm_group`, `town_group`, `shop_group`, `loot_group`, `lookup_command`, `check_command`, `roll_command`, and `/tgchar create build` + `/tgchar levelup` from BuilderCog). **Fix (not done here, live generator):** build the tree with `tests/real_tree.bot()` (as this audit did) instead of loading cogs into a bare `commands.Bot`, and `tests/test_docs_ops_stepW4_commands_page.py` should compare against that same tree so the gap can't come back.

## Stale or wrong in the handbook pages

- `docs/guide-building-a-character.html`: the `/tgchar sheet` line names an option `[print]` and the text says `print:True`. The real option is **`print_choices`**.
- `docs/guide-character-commands.html`: still shows `/tginnovation show · set item · pick modification` as a command. `/tginnovation` is a retired root (its actions are in the Combat menu).
- `docs/wiki.html`: says everything the per-class commands do (`/tgbeastmaster`, `/tgspiritwarrior`, `/tgsnipingduo` and the rest) is in the Combat list. True, but those roots no longer exist, so the sentence reads as if they still do.
- `docs/index.html` mentions `/tgchar build` and `/tgchar import` in an old "Recently added" entry (now `/tgchar create build` / `/tgchar create import`). Historical, fine to leave.
- `docs/class-commands.html` lists no slash commands now (every class root is retired) and only the Combat-menu abilities, which matches the bot.

## Renamed commands the bot's own messages still use

These are user-facing strings in the code that name a command that no longer exists (found by scanning backticked `/tg...` text):

- `/tgm player add` in cogs/gm.py:747, 749 (campaign set-up message): now `/tgm player action:Add players:...`.
- `/tgchar learn_formula` in craft_repo.py:428: now `/tgchar learn formula`.
- `/tge add_custom` in gm_dashboard_controls.py:1391: now `/tgnpc add_custom`.
- `/tge cast` in roll_harbinger_hedge_starstone.py:48: now `/tge cast_sustained`.
- `/tgm channels` in campaign_repo.py:50: now `/tgm channel_add`.
- `/tgm channels manual` in image_assets.py:73: now `/tgm channel_add` (or `/tgm setup_channels mode:Manual Selection`).

Comments and docstrings also mention old names (`/tgchar sync`, `/tgchar print`, `/tgm create_campaign`, `/tgm add_gm`, `/tgcast`, `/tgitem`, `/tgpathfinderagent`, `/tgmonk stance`, `/tgstarstone deific`); harmless, but worth a sweep.

## Commands no handbook page mentions

Not named anywhere in `wiki.html`, the guides or the Commands page text (the preview command page lists them):

- `/tgloot identify_free`
- `/tgloot plan_export`
- `/tgloot plan_given`
- `/tgloot plan_view`
- `/tgloot remove`
- `/tgloot reveal`
- `/tgloot unclaim`
- `/tgshop delete`
- `/tgshop edit`
- `/tgshop stock_set`
- `/tgshop vendor_add`
- `/tgshop vendor_attitude`
- `/tgshop vendor_edit`
- `/tgshop vendor_remove`
- `/tgtown delete`
- `/tgtown edit`
- `/tgtown export`

## Button or menu tags (owner rule: every action reachable by buttons and menus too)

- **108 of 239** commands are tagged *Button* on the preview page: 76 found by reading the hubs (GM dashboard, Towns & Shops menu, treasure plans, turn post, strike result, character sheet, create-a-character menu) (every command a button routes to by name is among them), and 32 because the handbook text for the command names its button or menu.
- **131 are untagged.** That means this pass found no button, not that none exists: many character actions run through the Combat tab's ability list and the sheet's selects, which don't call the slash command, so a scan can't link them. Please check the list below; any with a real button can be added to the preview's map (`WHERE` in `tools/preview_commands_page.py`, then re-run it) and any without one is a gap under the menus rule.

Untagged:

`/tg license`, `/tgchallenge points`, `/tgchar active`, `/tgchar ancestry_choice`, `/tgchar armor edit`, `/tgchar armor remove`, `/tgchar create new`, `/tgchar create society`, `/tgchar death_trigger`, `/tgchar deity`, `/tgchar delete`, `/tgchar export`, `/tgchar feats`, `/tgchar learn formula`, `/tgchar learn language`, `/tgchar learn spell`, `/tgchar leave_society`, `/tgchar list`, `/tgchar money show`, `/tgchar recheck`, `/tgchar resist`, `/tgchar shape`, `/tgchar sheet`, `/tgchar strike edit`, `/tgchar strike new`, `/tgchar strike remove`, `/tgchar update`, `/tgchar weapon edit`, `/tgchar weapon remove`, `/tgcompanion add`, `/tgcompanion set_construct`, `/tgcompanion set_eidolon`, `/tgcompanion set_familiar`, `/tgcompanion set_follower`, `/tgcompanion set_hireling`, `/tgcraft abandon`, `/tgcraft finish`, `/tgcraft formula_buy`, `/tgcraft formula_copy`, `/tgcraft formulas`, `/tgcraft projects`, `/tgcraft reverse`, `/tgcraft start`, `/tgcraft work`, `/tge affliction cure`, `/tge affliction expose`, `/tge affliction list`, `/tge start_combat`, `/tge cast_sustained`, `/tge dismiss`, `/tge environment`, `/tge heal`, `/tge init`, `/tge reload`, `/tge remove`, `/tge resist`, `/tge roll`, `/tge status`, `/tge sustain`, `/tge thralls`, `/tge tiebreak`, `/tghazard attack`, `/tghazard disable`, `/tghazard reset`, `/tghazard save`, `/tghazard trigger`, `/tgloot add`, `/tgloot claims`, `/tgloot identify`, `/tgloot identify_free`, `/tgloot list`, `/tgloot remove`, `/tgloot reveal`, `/tgloot unclaim`, `/tgm approve_rebuild`, `/tgm campaign_create`, `/tgm channel_add`, `/tgm hero_points`, `/tgm list_campaigns`, `/tgm loot_settings`, `/tgm persona`, `/tgm repair_campaign`, `/tgm setup_channels`, `/tgm starting_gear`, `/tgm treasure_catchup`, `/tgmap area`, `/tgmap calibrate`, `/tgmap delete`, `/tgmap distance`, `/tgmap export_terrain`, `/tgmap hazard`, `/tgmap hazard_clear`, `/tgmap place`, `/tgmap rename`, `/tgmap show`, `/tgmap squeeze`, `/tgmap status`, `/tgmap unplace`, `/tgmap upload_gridded`, `/tgmap upload_gridless`, `/tgmount set`, `/tgnpc clone`, `/tgnpc set_avatar`, `/tgnpc strike_add`, `/tgnpc suggest`, `/tgnpc tags`, `/tgnpc traits`, `/tgparty contribute`, `/tgparty money`, `/tgparty money_add`, `/tgparty money_set`, `/tgparty money_spend`, `/tgparty split`, `/tgparty withdraw`, `/tgroll`, `/tgshield set`, `/tgshop buy`, `/tgshop list`, `/tgshop pay service`, `/tgshop sell`, `/tgshop upgrade`, `/tgsiege create`, `/tgsiege list`, `/tgsiege remove`, `/tgsiege repair_manual`, `/tgsiege status`, `/tgvehicle create`, `/tgvehicle crew`, `/tgvehicle dismount`, `/tgvehicle passenger`, `/tgvehicle pilot`

