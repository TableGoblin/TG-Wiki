# Models used by the site tools

## u2netp.onnx (Token creator, "AI remove")

| | |
|---|---|
| Model | U2-Netp, the small version of U^2-Net (Qin et al., 2020), salient object detection |
| File | `u2netp.onnx`, 4,574,861 bytes |
| SHA-256 | `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8` |
| Downloaded from | https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx (the ONNX export distributed by the rembg project, MIT code) on 2026-11-20 |
| Original weights and code | https://github.com/xuebinqin/U-2-Net |
| License | Apache License 2.0 (the U-2-Net repository's LICENSE file, checked 2026-11-20); the weights carry no separate license |
| Input | 1 x 3 x 320 x 320, RGB divided by the picture's maximum, then ImageNet mean and standard deviation |
| Output | the first output (d0), 1 x 1 x 320 x 320, scaled to 0..1 |

The token creator downloads this file from this site only when someone presses "AI remove", keeps it in the browser's cache storage for the next time, and runs it in the browser with ONNX Runtime Web 1.31.1 (MIT), loaded from the pinned jsDelivr path `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/`. The picture never leaves the browser.

## parts.json and parts/ (Model assembler)

The parts the Model assembler (`model-assembler.html`) builds miniatures from: one GLB per part, in millimeters (a Medium base is 25 mm),
+Y up, facing +Z. A part's origin is its plug; its named empties (`socket_base`, `socket_head`, `socket_hat`, `socket_hand_r`,
`socket_hand_l`, `socket_back`) are where the next parts attach. `parts.json` lists every part with its slot, style (`lowpoly` or
`print`), triangle count, license, author and source.

Slots: base, body, head, hat, main hand, off hand, back, armor (`socket_armor` on the body: an overlay made for a standard torso,
the socket's scale fits it to this body's) and extras (pets, props and effects on the base's `socket_base`). A socket empty may carry a
scale: parts are made at a standard size and the socket fits them to the part below (a big-headed body's `socket_head` is scaled up).

The starter parts (`lp-*`, `pr-*`) are Table Goblin's own work, released under CC0 1.0 (public domain dedication): use, change, print
and share them freely, no credit needed. Parts from other makers are only ever added under CC0 or CC-BY, with their credit listed in
`parts.json` (`author`, `pack`, `license`, `license_url`, `source_url`) and on the page.

### Modesty review (D3274, 2026-12-05)

The tool must be fine for a child to use, so every body part is reviewed before it ships: look at its front, back and side renders, and
if it is bare or anatomically detailed, give it plain underwear first: briefs that cover the groin and the seat, and on a female figure a
full-coverage bra top. The underwear is made out of the body's own mesh: the anatomy under it (and the male chest) is smoothed to a
neutral form, and the cloth hugs that surface like a fitted garment (a recolorable `clothing` material only 0.15 mm proud, with crisp,
straight hems), so the figure still reads as a body, not padding. It is part of the solid body, so there is no thin wall to print and the
usual 0.8 mm minimum does not apply. It can't be removed or hidden, is always in the STL and PNG exports, and armor still fits over it. Only then does the body's row get `"modesty": true` (the list
is `MODESTY_REVIEWED` in `tools/model_parts_build.py`). `tools/model_parts.py` fails any body row without it, so every future pack gets
the same review. The two athletic figures (`qu-body-athletic-*`) got underwear this way; every other body already wore clothes or armor.

### Third-party parts (D3269, 2026-12-05)

Converted with Blender 5.1 by `tools/model_parts_blender.py` (posed, split into body and head, scaled to millimeters, flat colors sampled
from the pack texture, decimated, sockets added); the packs and jobs are listed in `tools/model_parts_sources.json`. The downloads
themselves are not in the repository.

| Parts | Pack | Author | License (checked 2026-12-05) |
|---|---|---|---|
| knight, rogue, scoundrel, adventurer, commoner and traveler (body + head), short sword, spear, bow, square shield, buckler | [Mini Characters 2.0](https://kenney.nl/assets/mini-characters) | Kenney (kenney.nl) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| barbarian, orc, potion, treasure chest | [Mini Dungeon](https://kenney.nl/assets/mini-dungeon) | Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| gladiator, broad sword, back banner | [Mini Arena](https://kenney.nl/assets/mini-arena) | Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| gravekeeper, skeleton, caped noble, zombie, shovel, lantern, pumpkin, candles | [Graveyard Kit](https://kenney.nl/assets/graveyard-kit) | Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| cat, dog, fox, parrot, rabbit | [Cube Pets 2.0](https://kenney.nl/assets/cube-pets) | Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `ph-*` estoc, wood axe, hatchet, saber, cleaver, war hammer, mace, kite shield | [Poly Haven](https://polyhaven.com/models) | Ulan Cabanilla, James Ray Cock | [CC0](https://polyhaven.com/license) |
| `ph-weapon-katana` | [Antique Katana 01](https://polyhaven.com/a/antique_katana_01) | Tal Swicegood | [CC0](https://polyhaven.com/license) |
| `ph-weapon-dagger` | [Ornate Medieval Dagger](https://polyhaven.com/a/ornate_medieval_dagger) | Sofia Pahaoja | [CC0](https://polyhaven.com/license) |
| `ph-offhand-lantern` | [Lantern 01](https://polyhaven.com/a/Lantern_01) | Rajil Jose Macatangay | [CC0](https://polyhaven.com/license) |
| `ph-hat-brimmed` | [Fishermans Hat](https://polyhaven.com/a/fishermans_hat) | PierreB3D | [CC0](https://polyhaven.com/license) |
| `ph-extra-lantern` | [Wooden Lantern 01](https://polyhaven.com/a/wooden_lantern_01) | James Ray Cock | [CC0](https://polyhaven.com/license) |
| `ph-extra-rat` | [Street Rat](https://polyhaven.com/a/street_rat) | Sean Buckley | [CC0](https://polyhaven.com/license) |
| `qu-*` athletic figures (male, female; body + head), six hair and beard pieces | [Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) | Quaternius (quaternius.com) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `qf-*` bronze sword and axe, pickaxe, wooden shield, potion, scroll, book, chalice, mug, key, sack, pouch, rope, barrel, chest, coins, cauldron, crate, books, candelabra, anvil | [Fantasy Props MegaKit](https://quaternius.com/packs/fantasypropsmegakit.html) | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `qm-*` deck plate bases, fuel canister, three alien critters | [Modular Sci-Fi MegaKit](https://quaternius.com/packs/modularscifimegakit.html) | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `qs-*` pistol, revolver, rifle, long rifle, grenade, medkit, injector, keycard, drone, crawler, trilobite bot, crate, ammo box | [Sci-Fi Essentials Kit](https://quaternius.com/packs/scifiessentialskit.html) | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `kk-*` swords, daggers, axes, hammers, maul, morningstar, halberd, spear, staffs, wand, bows, three shields | [Fantasy Weapons Bits](https://kaylousberg.itch.io/fantasy-weapons-bits) | Kay Lousberg, www.kaylousberg.com | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

All of these are CC0, so no credit is required; it is given anyway, with thanks. No CC-BY part is in use yet.

The Quaternius and KayKit packs were added in D3273 (2026-12-05) from downloads the owner supplied; each pack's own License.txt /
License_Standard.txt was re-read before converting.

Not allowed (checked and refused): QAL v1.0 (Quaternius) -- not allowed: no redistribution of assets (its section 3(a) forbids sharing
the assets as a standalone asset, asset pack, stock file or template, even modified; Quaternius now licenses some packs under QAL, so every
new Quaternius pack is checked on its own); craftpix.net licenses; custom per-author licenses; and any NC, ND, SA, "personal use" or
unclear license.
