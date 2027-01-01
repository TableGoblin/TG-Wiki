# Table Goblin Creature Tokens

Table Goblin's creature token art for Pathfinder Second Edition and Starfinder Second Edition creatures in Foundry VTT (v13+, v14
verified). Free. Needs no other module.

Install: in Foundry's setup screen, **Add-on Modules** > **Install Module**, paste this manifest URL and click **Install**:

    https://tablegoblin.com/creature-tokens-module/module.json

## What it does

Only creatures that still show a **default icon** (Foundry's mystery man or the game system's plain NPC icon) ever get art. Art you
or an art module chose is never replaced.

- **The Creature tokens window** (the chess-pawn button at the bottom of the Token controls, or **Configure Settings** > **Table
  Goblin Creature Tokens** > **Open the window**): search the art by name, game and level, and use one on the tokens selected on the
  canvas (GMs).
- **Give placed creatures their token art** (off by default): when a GM places an NPC token whose image is a default icon, it gets
  its creature's token; with **Also update the creature's actor** (on by default) the actor's portrait and prototype token get it
  too, each only while still a default icon.
- **Apply Table Goblin tokens** (in the window's options): one pass over the world's NPC actors and the NPC tokens on its scenes
  that still show a default icon. Asks first.
- **Who may open the window** (a setting): Game Masters only by default. Only GMs change tokens and actors.

Matching: only by the compendium entry the creature came from (looked up on Table Goblin's lookup service, below), never by name.
Weak and Elite creatures use the base creature's token. Named, unique NPCs have no token.

## Images and data

The token list (names and file names) comes from tablegoblin.com's public data files, with a bundled copy for offline play. Each
image file is named by its Table Goblin id (`tg-t-271903.webp`), so a renamed creature never breaks a saved image; the window shows
and searches the token's name. Each image is downloaded from `https://tablegoblin.com/creature-tokens/` the first time it is used and saved in your user Data folder
(**TableGoblinTokens** by default, a setting with a folder picker), so scenes keep working offline. There is no login.

To find a creature's art, the module sends the compendium record id each creature came from (an id such as the one in its
compendium link, never its name, and no key) to Table Goblin's lookup service (`tablegoblin-translator`), once per creature per
world, and keeps the answers in the world. A creature you made yourself (no compendium record) gets no suggestion; you can still pick art for it in
the window. Nothing else about you, your world or your players is sent. If a file can't be saved (no upload permission), the image is used from the site instead.

## Coming from PF2e Table Goblin Tools 0.6.0

See MIGRATION.md.

## For macros

`game.modules.get("table-goblin-creature-tokens").api`:
`open()`, `find(actor)` (the matching token or null), and for GMs `applyToken(tokenDocument, {actor})`, `applyActor(actor)`,
`applyWorld({ask})` (resolves to `{actors, tokens, downloaded}`), `scanPaths()` and `fixPaths()` (the path fix).

## Licenses

Code: MIT (LICENSE). Creature names in the data: see ORC-NOTICE.md. The token art is Table Goblin's.
