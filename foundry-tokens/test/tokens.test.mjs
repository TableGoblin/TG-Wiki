// Table Goblin Creature Tokens: the pure rules over the real bundled dataset (default icons, names, Table Goblin ids looked up through a
// fake id service -- never names --, the gallery filter), the window's markup, and in the fake world through the real main.mjs: art on a placed token only while its image
// is a default icon (and the setting is on), the world actor's portrait / prototype token only while default, an art module's mapping
// left alone, images saved once in the chosen Data folder with the site URL as the fallback, the one-click pass, the one-time import
// of the old module's options, and the path fix.

import {renderGallery, renderOptions} from "../scripts/apps/gallery.mjs";
import {renderPathFix} from "../scripts/apps/path-fix.mjs";
import {_resetTokenArt, applyToToken, imageFor, worldCandidates} from "../scripts/tokens/token-art.mjs";
import * as M from "../scripts/tokens/migrate.mjs";
import * as R from "../scripts/tokens/token-rules.mjs";
import {compendiumRef, fakeUuid, installFakeIds} from "./fake-ids.mjs";
import {createFakeWorld} from "./fake-world.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "table-goblin-creature-tokens";
const OLD = "pf2e-table-goblin-tools";
const stage = document.createElement("div");
stage.hidden = true;
document.body.append(stage);
const W = await createFakeWorld({stage, stored: [[`${OLD}.config`, {schema: 1, access: {config: [4], "creature-tokens": [2, 3, 4]},
  "creature-tokens": {auto: true, actor: false, folder: "old/art"}}]]});
const DS = await (await fetch(new URL("../data/snapshot/creature-tokens.json", import.meta.url))).json();
const IDS = installFakeIds();
/** The tg id of a listed PF2e creature (by its name in the list; Weak / Elite in front mean the same creature), or null. */
function tgOf(name) {
  const want = R.normName(name);
  for (const [i, r] of DS.data.tokens.entries()) {
    const j = r[2].findIndex(c => c[2] === "pf2e" && R.normName(c[0]) === want);
    if (j >= 0 && DS.keys.creatures[i][j]) return DS.keys.creatures[i][j];
  }
  return null;
}
/** The compendium source a world actor made from that creature carries (a made-up record id the fake service knows). */
const sourceFor = name => (tgOf(name) ? fakeUuid("pf2e.pathfinder-monster-core", tgOf(name), "Actor") : null);
const IDX = R.tokenIndex(DS);
const row = label => DS.data.tokens.find(r => r[1] === label);        // id switch: a row's file stem is its tg-t id; find it by its label
const GOBLIN = row("Goblin commando");
const SF = DS.data.tokens.find(r => r[2].length && r[2].every(c => c[2] === "sf2e"));

const asGM = () => {
  W.user.role = 4;
  W.user.isGM = true;
  W.permissions.SETTINGS_MODIFY = true;
  game.user = W.user;
};

async function setTokens(patch) {
  asGM();
  for (const [k, v] of Object.entries(patch)) await game.settings.set(ID, k, v);
}

// ---------------------------------------------------------------------------------------------------- moving over

test("tokens: the old module's options are imported once at ready (role = the lowest allowed), then the flag is set", async () => {
  eq(game.settings.get(ID, "auto"), true);
  eq(game.settings.get(ID, "actor"), false);
  eq(game.settings.get(ID, "folder"), "old/art");
  eq(game.settings.get(ID, "role"), 2);
  eq(game.settings.get(ID, M.IMPORT_FLAG), true);
  eq(await M.importOldSettings(), null, "only once");
  eq(M.oldTokenOptions({}), null, "nothing stored: nothing imported");
  eq(M.storedWorldSetting("nobody.config"), null);
  await setTokens({auto: false, actor: true, folder: "TableGoblinTokens", role: 4});
});

test("tokens: init registers four world options, the import flag, the lookup cache, two menus; the control button follows the role", () => {
  eq([...W.settings.keys()].sort(), [`${ID}.actor`, `${ID}.auto`, `${ID}.folder`, `${ID}.${M.IMPORT_FLAG}`, `${ID}.resolved`, `${ID}.role`]);
  eq(W.settings.get(`${ID}.resolved`).config, false, "the lookup cache is hidden");
  eq(W.settings.get(`${ID}.folder`).filePicker, "folder");
  eq([...W.menus.keys()], [`${ID}.window`, `${ID}.pathFix`]);
  asGM();
  eq(W.controls().tokens.tools["tgct-tokens"].visible, true);
  W.user.role = 1;
  W.user.isGM = false;
  eq(W.controls().tokens.tools["tgct-tokens"].visible, false, "a player: hidden while GM-only");
  asGM();
});

// ---------------------------------------------------------------------------------------------------- pure rules

test("tokens: defaults are free and off -- auto off, actor on, folder TableGoblinTokens, GMs only; bad folders fall back", () => {
  eq(R.normalizeTokensConfig(undefined), {auto: false, actor: true, folder: "TableGoblinTokens", role: 4});
  eq(R.normalizeFolder(" /art\\tokens/ "), "art/tokens");
  eq(R.normalizeFolder("../outside"), "TableGoblinTokens");
  eq(R.normalizeFolder(""), "TableGoblinTokens");
  assert(R.mayOpen({role: 4}, 4) && !R.mayOpen({role: 4}, 3) && R.mayOpen({role: 2}, 2));
});

test("tokens: only default icons count as default (mystery man, the systems' default-icons, empty); anything else is art", () => {
  for (const p of ["", null, "icons/svg/mystery-man.svg", "/icons/svg/mystery-man.svg", "systems/pf2e/icons/default-icons/npc.svg",
    "systems/sf2e/icons/default-icons/npc.svg", "https://my.host/systems/pf2e/icons/default-icons/hazard.svg"]) {
    assert(R.isDefaultArt(p), `default: ${p}`);
  }
  for (const p of ["modules/pf2e-tokens-bestiaries/portraits/goblin.webp", "worlds/w/goblin.png", "icons/svg/skull.svg",
    "systems/pf2e/icons/equipment/weapons/dagger.webp", "TableGoblinTokens/goblin_commando.webp"]) {
    assert(!R.isDefaultArt(p), `not default: ${p}`);
  }
  assert(R.isDefaultArt("my/default.svg", ["my/default.svg"]), "a runtime default counts");
});

test("tokens: names -- Weak/Elite match the base creature, punctuation and case don't matter", () => {
  eq(R.normName("Elite Red Dragon (Adult)"), "red dragon adult");
  eq(R.normName("Weak Will-o'-Wisp"), R.normName("Will-o'-Wisp"));
  eq([R.sourceKey, R.packHash], [undefined, undefined], "no record keys or pack hashes any more");
});

test("tokens: the bundled list -- tokens, a tg id per creature, lookup by tg id only (never by name)", () => {
  assert(IDX.tokens.length > 500, `tokens: ${IDX.tokens.length}`);
  eq(DS.keys.creatures.length, DS.data.tokens.length);
  assert(DS.keys.creatures.flat().every(k => k === null || /^tg-n-[1-9][0-9]{5}$/.test(k)), "data API v2: tg ids only");
  assert(GOBLIN, "a token for Goblin Commando");
  const stem = GOBLIN[0];
  const tg = tgOf("Goblin Commando");
  eq(R.findToken(IDX, {tgIds: [tg]})?.stem, stem);
  eq(R.findToken(IDX, {tgIds: ["tg-n-100000", tg]})?.stem, stem, "the first known id decides");
  eq(R.findToken(IDX, {name: "Goblin Commando", system: "pf2e"}), null, "a name alone finds nothing");
  eq(R.findToken(IDX, {tgIds: []}), null);
  eq(IDX.byName, undefined);
  eq(R.remoteUrl(IDX, stem, "https://tablegoblin.com/api/v2/"), `https://tablegoblin.com/creature-tokens/${stem}.webp`);
  assert(DS.data.tokens.every(r => /^tg-t-[1-9][0-9]{5}$/.test(r[0])), "every file is named by its Table Goblin id");
  assert(DS.data.tokens.every(r => !/_/.test(r[0]) && typeof r[1] === "string" && r[1]), "no file name spells a name; each has a label");
});

test("tokens: several drawings for one creature -- the one named after it, then the main drawing over an alternate (by label)", () => {
  const ds = {data: {tokens: [["tg-t-300001", "Goblin warrior (alt)", [["Goblin Warrior", -1, "pf2e"]], ["humanoid"]],
    ["tg-t-300002", "Goblin raider", [["Goblin Warrior", -1, "pf2e"]], ["humanoid"]],
    ["tg-t-300003", "Goblin warrior", [["Goblin Warrior", -1, "pf2e"]], ["humanoid"]],
    ["tg-t-300004", "Cave goblin", [["Elite Cave Goblin", 1, "pf2e"]], ["humanoid"]],
    ["tg-t-300005", "Cave goblin (alt)", [["Cave Goblin", 0, "pf2e"]], ["humanoid"]]]},
    keys: {creatures: [["tg-n-400001"], ["tg-n-400001"], ["tg-n-400001"], ["tg-n-400002"], ["tg-n-400002"]]}};
  const idx = R.tokenIndex(ds);
  eq(R.findToken(idx, {tgIds: ["tg-n-400001"]})?.stem, "tg-t-300003", "named after it, main drawing");
  eq(R.findToken(idx, {tgIds: ["tg-n-400002"]})?.stem, "tg-t-300004", "a main drawing beats an alternate; Elite is the same creature");
});

test("tokens: the gallery filter -- text, game and level", () => {
  const all = R.filterTokens(IDX, {system: "pf2e"});
  assert(all.length > 100 && all.every(x => x.general ? x.game === "pf2e" : x.creatures.some(c => c.system === "pf2e")));
  const gob = R.filterTokens(IDX, {system: "pf2e", text: "goblin commando"});
  assert(gob.some(x => x.stem === GOBLIN[0]));
  const low = R.filterTokens(IDX, {system: "pf2e", min: 20, max: 25});
  assert(low.length && low.every(x => x.creatures.some(c => c.level >= 20)));
  assert(R.filterTokens(IDX, {system: "sf2e"}).some(x => x.stem === SF[0]));
  const html = renderGallery({index: IDX, filter: {text: "", system: "pf2e", min: "", max: ""}, shown: 5, matches: all,
    apiBase: "https://tablegoblin.com/api/v2/", canApply: true});
  eq((html.match(/class="tgct-card"/g) ?? []).length, 5);
  assert(html.includes('data-action="moreTokens"') && html.includes('data-action="applyToken"'));
});

// ---------------------------------------------------------------------------------------------------- in the fake world

let n = 0;
function npcActor({name, img = "systems/pf2e/icons/default-icons/npc.svg", tokenImg = img, source = sourceFor(name), type = "npc"} = {}) {
  const id = `tka${++n}`;
  const a = {
    id, name, type, img, documentName: "Actor", prototypeToken: {texture: {src: tokenImg}}, _stats: {compendiumSource: source},
    updates: [],
    async update(data) {
      this.updates.push(data);
      if ("img" in data) this.img = data.img;
      if ("prototypeToken.texture.src" in data) this.prototypeToken.texture.src = data["prototypeToken.texture.src"];
      return this;
    },
  };
  W.actors.push(a);
  return a;
}

function tokenOf(actor, src = "icons/svg/mystery-man.svg") {
  return {
    id: `tkt${++n}`, actorId: actor.id, actor, texture: {src}, updates: [],
    async update(data) { this.updates.push(data); if ("texture.src" in data) this.texture.src = data["texture.src"]; return this; },
  };
}

/** A FilePicker and an image fetch that record what happened. */
function fakeFiles({uploadOk = true, existing = []} = {}) {
  const log = {browse: [], made: [], uploads: [], fetched: []};
  const dirs = new Map(existing.length ? [["TableGoblinTokens", new Set(existing)]] : []);
  globalThis.FilePicker = {
    async browse(source, folder) {
      log.browse.push([source, folder]);
      if (!dirs.has(folder)) throw new Error("no such folder");
      return {files: [...dirs.get(folder)].map(f => `${folder}/${encodeURIComponent(f)}`)};
    },
    async createDirectory(source, folder) { log.made.push([source, folder]); dirs.set(folder, new Set()); },
    async upload(source, folder, file) {
      log.uploads.push([source, folder, file.name]);
      if (!uploadOk) return false;
      dirs.get(folder)?.add(file.name);
      return {status: "success", path: `${folder}/${file.name}`};
    },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith(".webp")) {
      log.fetched.push(String(url));
      return new Response(new Blob(["RIFF"], {type: "image/webp"}), {status: 200});
    }
    return realFetch(url, opts);
  };
  log.restore = () => { globalThis.fetch = realFetch; delete globalThis.FilePicker; };
  return log;
}

test("tokens: placing a default-icon goblin with auto on gives the token and actor the saved art", async () => {
  _resetTokenArt();
  const files = fakeFiles();
  try {
    await setTokens({auto: true});
    const actor = npcActor({name: "Goblin Commando"});
    const token = tokenOf(actor);
    for (const fn of W.hooksFor("createToken")) fn(token, {}, W.user.id);
    const want = `TableGoblinTokens/${GOBLIN[0]}.webp`;
    for (let i = 0; i < 300 && token.texture.src !== want; i++) await new Promise(r => setTimeout(r, 10));
    eq(token.texture.src, want);
    eq(actor.img, want);
    eq(actor.prototypeToken.texture.src, want);
    eq(files.made, [["data", "TableGoblinTokens"]], "the folder is made when missing");
    eq(files.uploads.length, 1);
    // A second goblin: the file is already saved -- no new download
    const t2 = tokenOf(npcActor({name: "Elite Goblin Commando"}));
    await applyToToken(t2);
    eq(t2.texture.src, want);
    eq(files.uploads.length, 1, "not downloaded again");
    eq(files.fetched.length, 1);
  } finally {
    files.restore();
    await setTokens({auto: false});
  }
});

test("tokens: art a GM or an art module chose is never replaced; auto off does nothing; another user's placement is ignored", async () => {
  _resetTokenArt();
  const files = fakeFiles({existing: [`${GOBLIN[0]}.webp`]});
  try {
    const want = `TableGoblinTokens/${GOBLIN[0]}.webp`;
    // Custom token image, default portrait: only the portrait changes
    const a1 = npcActor({name: "Goblin Commando", tokenImg: "modules/some-art/goblin-token.webp"});
    const t1 = tokenOf(a1, "modules/some-art/goblin-token.webp");
    await applyToToken(t1);
    eq(t1.texture.src, "modules/some-art/goblin-token.webp");
    eq(a1.img, want);
    eq(a1.prototypeToken.texture.src, "modules/some-art/goblin-token.webp");
    eq(files.fetched.length, 0, "a file already in the folder isn't fetched");
    // An art module maps this compendium creature: leave it alone entirely
    const mapped = compendiumRef("pf2e.pathfinder-monster-core", "mapped", "Actor");
    game.compendiumArt = {get: uuid => (uuid === mapped ? {actor: "x"} : undefined)};
    const a2 = npcActor({name: "Goblin Commando", source: mapped});
    const t2 = tokenOf(a2);
    eq(await applyToToken(t2), null);
    eq(t2.texture.src, "icons/svg/mystery-man.svg");
    delete game.compendiumArt;
    // Not a creature (a hazard), or no match: nothing
    const t3 = tokenOf(npcActor({name: "Goblin Commando", type: "hazard"}));
    eq(await applyToToken(t3), null);
    eq(await applyToToken(tokenOf(npcActor({name: "Nobody In The List"}))), null);
    // auto off: placing does nothing
    await setTokens({auto: false});
    const t4 = tokenOf(npcActor({name: "Goblin Commando"}));
    for (const fn of W.hooksFor("createToken")) fn(t4, {}, W.user.id);
    await new Promise(r => setTimeout(r, 50));
    eq(t4.texture.src, "icons/svg/mystery-man.svg");
    // auto on, but another user placed it: this client doesn't act
    await setTokens({auto: true});
    const t5 = tokenOf(npcActor({name: "Goblin Commando"}));
    for (const fn of W.hooksFor("createToken")) fn(t5, {}, "someone-else");
    await new Promise(r => setTimeout(r, 50));
    eq(t5.texture.src, "icons/svg/mystery-man.svg");
  } finally {
    files.restore();
    await setTokens({auto: false});
  }
});

test("tokens: a failed upload falls back to the site's image; a new folder is used for new downloads", async () => {
  _resetTokenArt();
  let files = fakeFiles({uploadOk: false});
  try {
    const r = await imageFor(IDX, GOBLIN[0]);
    eq(r, {src: R.remoteUrl(IDX, GOBLIN[0], W.api.data.apiBase), downloaded: false});
  } finally {
    files.restore();
  }
  _resetTokenArt();
  files = fakeFiles();
  try {
    await setTokens({folder: "my/tokens"});
    const r = await imageFor(IDX, GOBLIN[0]);
    eq(r, {src: `my/tokens/${GOBLIN[0]}.webp`, downloaded: true});
    eq(files.made, [["data", "my/tokens"]]);
  } finally {
    files.restore();
    await setTokens({folder: "TableGoblinTokens"});
  }
});

test("tokens: the one-click pass -- only default-icon NPCs with a token, counted; the api runs it", async () => {
  _resetTokenArt();
  W.actors.splice(0, W.actors.length, ...W.actors.filter(a => !String(a.id).startsWith("tka")));
  const files = fakeFiles();
  try {
    const sfName = SF[2][0][0];
    const a1 = npcActor({name: "Goblin Commando"});
    const a2 = npcActor({name: "Goblin Commando", img: "worlds/w/my-goblin.webp", tokenImg: "worlds/w/my-goblin.webp"});
    npcActor({name: sfName});                                          // a Starfinder creature in a Pathfinder world: no name match
    const placed = tokenOf(a2, "icons/svg/mystery-man.svg");             // a placed token still default, though its actor has art
    game.scenes = [{tokens: [placed]}];
    const c = await worldCandidates();
    eq(c.actors.map(a => a.id), [a1.id]);
    eq(c.tokens.length, 1);
    const r = await W.api.applyWorld({ask: false});
    eq(r, {actors: 1, tokens: 1, downloaded: 1});
    eq(a2.img, "worlds/w/my-goblin.webp", "the GM's art stays");
    eq(placed.texture.src, `TableGoblinTokens/${GOBLIN[0]}.webp`);
    const again = await W.api.applyWorld({ask: false});
    eq(again, {actors: 0, tokens: 0, downloaded: 0});
    assert(W.notes.some(([, m]) => /1 actors and 1 placed tokens updated/.test(m)), "summary notice");
  } finally {
    files.restore();
    delete game.scenes;
  }
});

test("tokens: creature types -- read from the list, filter by any picked type, counted per game, shown as buttons and on cards", () => {
  eq(IDX.byStem.get(GOBLIN[0]).types, GOBLIN[3]);
  assert(GOBLIN[3].includes("humanoid"), GOBLIN[3]);
  const dragons = R.filterTokens(IDX, {system: "pf2e", types: ["dragon"]});
  assert(dragons.length > 20 && dragons.every(x => x.types.includes("dragon")));
  const either = R.filterTokens(IDX, {system: "pf2e", types: ["dragon", "undead"]});
  assert(either.length > dragons.length && either.every(x => x.types.includes("dragon") || x.types.includes("undead")));
  assert(R.filterTokens(IDX, {system: "pf2e", types: ["dragon"], text: "red"}).every(x => x.types.includes("dragon")));
  eq(R.filterTokens(IDX, {system: "pf2e", types: []}).length, R.filterTokens(IDX, {system: "pf2e"}).length, "none picked = all");
  const counts = R.typeCounts(IDX, "pf2e");
  eq(counts.dragon, R.filterTokens(IDX, {system: "pf2e", types: ["dragon"]}).length);
  assert(Object.keys(counts).every(ty => R.TOKEN_TYPES.includes(ty)), Object.keys(counts));
  const html = renderGallery({index: IDX, filter: {text: "", system: "pf2e", min: "", max: "", types: ["dragon"]}, shown: 3, matches: dragons,
    apiBase: "https://tablegoblin.com/api/v1/", canApply: true});
  assert(/data-type="dragon" aria-pressed="true">Dragon<span class="tgct-n">\d+<\/span>/.test(html), "the picked type is pressed, with a count");
  assert(/data-type="undead" aria-pressed="false">/.test(html) && html.includes('data-action="clearFilters"') && html.includes('role="group"'));
  assert(html.includes('class="tgct-kind"') && html.includes(">Creature type<"));
  // a row without types (an older list) still reads, with none
  eq(R.tokenIndex({data: {tokens: [["x", "X", [["X", 1, "pf2e"]]]]}}).tokens[0].types, []);
});

test("tokens: general art -- no creature, its own game, the General button, hidden by a level filter, never auto-matched", () => {
  const ds = {data: {tokens: [["goblin_warrior", "Goblin warrior", [["Goblin Warrior", -1, "pf2e"]], ["humanoid"]],
    ["acid_toad", "Acid toad", [], ["general"], "pf2e"], ["alien_trader", "Alien trader", [], ["general"], "sf2e"]]},
    keys: {creatures: [["pf2e:aaaa0000.Goblin00000000000"], [], []]}};
  const idx = R.tokenIndex(ds);
  const toad = idx.byStem.get("acid_toad");
  assert(toad.general && toad.game === "pf2e" && toad.creatures.length === 0 && toad.types.includes(R.GENERAL));
  eq(R.TOKEN_TYPES[R.TOKEN_TYPES.length - 1], R.GENERAL);
  eq(R.filterTokens(idx, {system: "pf2e"}).map(x => x.stem), ["goblin_warrior", "acid_toad"], "general art of the game shows with no filter");
  eq(R.filterTokens(idx, {system: "sf2e"}).map(x => x.stem), ["alien_trader"]);
  eq(R.filterTokens(idx, {system: null}).length, 3);
  eq(R.filterTokens(idx, {system: "pf2e", min: 0}).map(x => x.stem), [], "a level filter hides general art (it has no level)");
  eq(R.filterTokens(idx, {system: "pf2e", types: ["general"]}).map(x => x.stem), ["acid_toad"]);
  eq(R.filterTokens(idx, {system: "pf2e", types: ["humanoid"]}).map(x => x.stem), ["goblin_warrior"]);
  eq(R.filterTokens(idx, {system: "pf2e", text: "toad"}).map(x => x.stem), ["acid_toad"]);
  eq(R.typeCounts(idx, "pf2e").general, 1);
  eq(R.typeCounts(idx, "sf2e").general, 1);
  eq(R.findToken(idx, {name: "Acid toad", system: "pf2e"}), null, "general art is never placed automatically");
  const html = renderGallery({index: idx, filter: {text: "", system: "pf2e", min: "", max: "", types: []}, shown: 5,
    matches: R.filterTokens(idx, {system: "pf2e"}), apiBase: "https://tablegoblin.com/api/v1/", canApply: true});
  assert(/data-type="general" aria-pressed="false">General NPCs &amp; animals<span class="tgct-n">1<\/span>/.test(html), "the General button, last");
  assert(html.includes('data-stem="acid_toad"'), "a general card can be used on selected tokens");
  // the bundled list has general art
  assert(IDX.tokens.some(x => x.general), "bundled general art");
});

test("tokens: the window's options and gallery markup", () => {
  const html = renderOptions(R.normalizeTokensConfig({}));
  assert(html.includes('name="auto"') && !/name="auto" checked/.test(html) && /name="actor" checked/.test(html));
  assert(html.includes('value="TableGoblinTokens"') && html.includes('data-action="pickFolder"') && html.includes('data-action="applyWorld"'));
  const all = R.filterTokens(IDX, {system: "pf2e"});
  const g = renderGallery({index: IDX, filter: {text: "", system: "pf2e", min: "", max: ""}, shown: 5, matches: all,
    apiBase: "https://tablegoblin.com/api/v1/", canApply: false});
  eq((g.match(/class="tgct-card"/g) ?? []).length, 5);
  assert(!g.includes('data-action="applyToken"'), "browsing only for non-GMs");
});

test("tokens: the path fix -- old module paths and site URLs found (dry run changes nothing), then saved and rewritten", async () => {
  _resetTokenArt();
  eq(M.oldStem(`modules/${OLD}/tokens/goblin_commando.webp`), "goblin_commando");
  eq(M.oldStem("https://tablegoblin.com/creature-tokens/goblin_commando.webp?x=1"), "goblin_commando");
  eq(M.oldStem("TableGoblinTokens/goblin_commando.webp"), null);
  eq(M.oldStem("modules/other/goblin_commando.webp"), null);
  const files = fakeFiles();
  try {
    W.actors.splice(0, W.actors.length);
    const stem = GOBLIN[0];
    const a1 = npcActor({name: "Goblin Commando", img: `modules/${OLD}/assets/${stem}.webp`, tokenImg: `https://tablegoblin.com/creature-tokens/${stem}.webp`});
    const a2 = npcActor({name: "Goblin Commando", img: "worlds/w/mine.webp", tokenImg: "TableGoblinTokens/x.webp"});
    const placed = tokenOf(a2, `https://tablegoblin.com/creature-tokens/${stem}.webp`);
    placed.name = "Goblin";
    const packActor = npcActor({name: "Packed", img: `modules/${OLD}/x/${stem}.webp`});
    W.actors.splice(W.actors.indexOf(packActor), 1);
    const lockedActor = npcActor({name: "Locked", img: `modules/${OLD}/x/${stem}.webp`});
    W.actors.splice(W.actors.indexOf(lockedActor), 1);
    W.packs.push({documentName: "Actor", locked: false, metadata: {label: "My Pack", packageType: "world"}, getDocuments: async () => [packActor]},
      {documentName: "Actor", locked: true, metadata: {label: "Locked", packageType: "world"}, getDocuments: async () => [lockedActor]},
      {documentName: "Actor", locked: false, metadata: {label: "System", packageType: "system"}, getDocuments: async () => [lockedActor]});
    game.scenes = [{name: "Cave", tokens: [placed]}];
    const found = await M.scanPaths({index: IDX});
    eq(found.map(f => f.where), ["Goblin Commando", "Goblin Commando (prototype token)", "Cave: Goblin", "My Pack / Packed",
      "My Pack / Packed (prototype token)"]);
    eq(a1.updates.length, 0, "the dry run writes nothing");
    const html = renderPathFix({found: found.map(f => ({where: f.where, from: f.from, to: M.newPath(IDX, f.stem)})), result: null, busy: false});
    assert(html.includes(`TableGoblinTokens/${stem}.webp`) && html.includes('data-action="fix"') && !/data-action="fix" disabled/.test(html));
    const r = await M.fixPaths({index: IDX, found});
    eq(r, {changed: 5, skipped: 0, downloaded: 1});
    const want = `TableGoblinTokens/${stem}.webp`;
    eq([a1.img, a1.prototypeToken.texture.src, placed.texture.src, packActor.img], [want, want, want, want]);
    eq(lockedActor.updates.length, 0, "locked and system packs are left alone");
    eq((await M.scanPaths({index: IDX})).length, 0, "nothing left");
  } finally {
    files.restore();
    delete game.scenes;
    W.packs.splice(0);
  }
});

test("tokens, id switch: an image naming a site file from before the files had ids moves to the new file through its creature's record", async () => {
  _resetTokenArt();
  const files = fakeFiles();
  try {
    W.actors.splice(0, W.actors.length);
    const stem = GOBLIN[0];
    const oldUrl = "https://tablegoblin.com/creature-tokens/goblin_commando.webp";
    const a1 = npcActor({name: "Goblin Commando", img: oldUrl, tokenImg: `modules/${OLD}/assets/goblin_commando.webp`});
    const lost = npcActor({name: "Homebrew", img: oldUrl, source: null});                       // no compendium source: can't be matched
    const nobody = npcActor({name: "Goblin Commando", img: "https://tablegoblin.com/creature-tokens/tg-t-100000.webp"});   // a tg-t file
    const placed = tokenOf(a1, oldUrl);
    placed.name = "Goblin";
    game.scenes = [{name: "Cave", tokens: [placed]}];
    eq(M.siteStem(oldUrl), "goblin_commando");
    eq(M.siteStem(`modules/${OLD}/assets/goblin_commando.webp`), null);
    const before = IDS.resolve;
    const found = await M.scanPaths({index: IDX});
    eq(found.map(f => [f.where, f.stem, f.renamed]), [["Goblin Commando", stem, true], ["Goblin Commando (prototype token)", stem, true],
      ["Cave: Goblin", stem, true]], "matched by the record the actor came from, never by the old name");
    assert(IDS.resolve > before, "looked up on the service");
    eq(a1.updates.length, 0, "the dry run writes nothing");
    files.restore();
    const failing = fakeFiles({uploadOk: false});
    try {
      const r = await M.fixOldSiteLinks({index: IDX});                 // what a GM's world load runs: site links only
      eq(r, {changed: 2, skipped: 0, downloaded: 0}, "the two site links move (to the new site URL when the copy can't be saved)");
      assert([a1.img, placed.texture.src].every(s => /^https?:\/\//.test(s) && s.endsWith(`/creature-tokens/${stem}.webp`)), "the new site file");
      eq(a1.prototypeToken.texture.src, `modules/${OLD}/assets/goblin_commando.webp`, "an old module path waits for the path fix window");
    } finally {
      failing.restore();
    }
    eq([lost.img, nobody.img], [oldUrl, "https://tablegoblin.com/creature-tokens/tg-t-100000.webp"], "unmatched images are left alone");
    eq(await M.fixOldSiteLinks({index: IDX}), {changed: 0, skipped: 0, downloaded: 0}, "nothing is sent when no site link is old");
  } finally {
    files.restore();
    delete game.scenes;
    W.actors.splice(0, W.actors.length);
  }
});
