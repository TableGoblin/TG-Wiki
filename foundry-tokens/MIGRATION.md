# Moving from PF2e Table Goblin Tools 0.6.0

Working notes; reword before anything public.

PF2e Table Goblin Tools 0.7.0 no longer carries the creature tokens. This module has the same features.

1. **Install this module** from https://tablegoblin.com/creature-tokens-module/module.json and enable it in the world.
2. **Your art stays.** The old module saved each image in your Data folder (`TableGoblinTokens/` unless you changed it), and an update
   doesn't touch that folder, so tokens and actors that already have the art keep it.
3. **Your options move over once.** The first time a GM loads the world with this module enabled, it copies the old module's
   creature-token options (automatic art, also update the actor, the image folder, who may open the window). It only reads the old
   module's saved setting; it never changes it. If a GM saved the old module's settings window after updating to 0.7.0, that saved
   copy no longer has the token options, and this module starts from its defaults (the same defaults as before).
4. **Optional path fix.** **Configure Settings** > **Table Goblin Creature Tokens** > **Fix old token image paths**. **Check** lists
   images that point at the old module's folder (`modules/pf2e-table-goblin-tools/...`) or at `https://tablegoblin.com/creature-tokens/...`
   (used when an upload failed). Nothing changes until you click **Fix these images**, which saves each image in your folder and
   points the actor, token or compendium entry at it. Covers world actors, tokens on the world's scenes, and actors and scenes in
   unlocked world compendiums. Most worlds have nothing to fix.
5. **Macros** that called `game.modules.get("pf2e-table-goblin-tools").api.tokens.*` should call
   `game.modules.get("table-goblin-creature-tokens").api.*` (same function names).
