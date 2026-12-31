# Changelog

## Unreleased (with the Table Goblin id switch)

- Creatures are matched to their art by the compendium record they came from, looked up on Table Goblin's lookup service (record ids
  only). Matching by name is gone: a creature with no compendium record gets no suggestion, but you can still pick art in the window.
- Reads the site's data files version 2 (`api/v2`).

## 1.2.0

- **General NPCs & animals.** The Creature tokens window now has the site's general art too: tokens that aren't tied to one creature
  (townsfolk, guards, animals, aliens and more). Pick **General NPCs & animals** in the creature type buttons, or search by name, and
  use one on selected tokens. They have no level, so a level filter hides them, and they are never placed automatically.
- The bundled token list is refreshed (more creatures).

## 1.1.0

- **Filter by creature type.** The Creature tokens window has the site catalog's creature type buttons (Aberration through Undead,
  each with its count in your game). Pick one or more to see tokens for any of them, combined with the name, game and level filters;
  **Clear filters** resets them all. Each card shows its token's creature types.
- The bundled token list is refreshed (more creatures).

## 1.0.0

- First release. The creature tokens from PF2e Table Goblin Tools 0.6.0, now a module of their own: the Creature tokens window
  (search, filter, use on selected tokens), automatic art on placing (off by default), the one-click pass over a world, the image
  folder setting, and a setting for who may open the window.
- Moves the old module's token options over once, and adds a path fix for worlds whose token images point at the old module or at
  tablegoblin.com (see MIGRATION.md).
