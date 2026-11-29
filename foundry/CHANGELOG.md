# Changelog

## 0.2.0 (unreleased)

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
