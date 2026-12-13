// Creature tokens (0.6.0): the pure rules over the real bundled dataset (default icons, names, compendium keys, Weak/Elite, the
// gallery filter), the settings tab, and in the fake world through the real main.mjs: art on a placed token only while its image is
// a default icon (and the setting is on), the world actor's portrait / prototype token only while default, an art module's mapping
// left alone, images saved once in the chosen Data folder (made when missing) with the site URL as the fallback, and the one-click
// pass with its counts.

import {TOKENS_TOOL, _resetTokensTab} from "../scripts/apps/tokens-tab.mjs";
import {renderGallery} from "../scripts/apps/tokens-gallery.mjs";
import {_resetTokenArt, applyToToken, imageFor, worldCandidates} from "../scripts/tokens/token-art.mjs";
import * as R from "../scripts/tokens/token-rules.mjs";
import {packHash} from "../scripts/loot/loot-rules.mjs";
import {migrateConfig} from "../scripts/settings/config.mjs";
import {readForm} from "../scripts/settings/panel-views.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const DS = await (await fetch(new URL("../data/snapshot/creature-tokens.json", import.meta.url))).json();
const IDX = R.tokenIndex(DS);
const row = stem => DS.data.tokens.find(r => r[0] === stem);
const GOBLIN = row("goblin_commando");
const SF = DS.data.tokens.find(r => r[2].length && r[2].every(c => c[2] === "sf2e"));

const asGM = () => {
  W.user.role = 4;
  W.user.isGM = true;
  W.permissions.SETTINGS_MODIFY = true;
  game.user = W.user;
};

async function setTokens(patch) {
  asGM();
  const c = migrateConfig(game.settings.get(ID, "config"));
  c["creature-tokens"] = {...c["creature-tokens"], ...patch};
  await game.settings.set(ID, "config", c);
}

// ---------------------------------------------------------------------------------------------------- pure rules

test("tokens: defaults are free and off -- auto off, actor on, folder TableGoblinTokens; bad folders fall back", () => {
  eq(R.normalizeTokensConfig(undefined), {auto: false, actor: true, folder: "TableGoblinTokens"});
  eq(migrateConfig({})["creature-tokens"], {auto: false, actor: true, folder: "TableGoblinTokens"});
  eq(migrateConfig({})["access"]["creature-tokens"], [4]);
  eq(R.normalizeFolder(" /art\\tokens/ "), "art/tokens");
  eq(R.normalizeFolder("../outside"), "TableGoblinTokens");
  eq(R.normalizeFolder(""), "TableGoblinTokens");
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
  eq(R.sourceKey("Compendium.pf2e.pathfinder-monster-core.Actor.abc123"), `pf2e:${packHash("pathfinder-monster-core")}.abc123`);
  eq(R.sourceKey("Actor.abc"), null);
});

test("tokens: the bundled list -- tokens, a key per creature, and lookup by key, then name within the game", () => {
  assert(IDX.tokens.length > 500, `tokens: ${IDX.tokens.length}`);
  eq(DS.keys.creatures.length, DS.data.tokens.length);
  assert(GOBLIN, "a token for Goblin Commando");
  const stem = GOBLIN[0];
  eq(R.findToken(IDX, {name: "Goblin Commando", system: "pf2e"})?.stem, stem);
  eq(R.findToken(IDX, {name: "Elite Goblin Commando", system: "pf2e"})?.stem, stem);
  eq(R.findToken(IDX, {name: "weak goblin commando", system: "pf2e"})?.stem, stem);
  eq(R.findToken(IDX, {name: "Goblin Commando", system: "sf2e"}), null, "name matches stay within the game");
  eq(R.findToken(IDX, {name: "Lord Nobody the Unique", system: "pf2e"}), null);
  // By compendium document, even under another name (a renamed creature); another pack with the same id is another document
  const i = DS.data.tokens.indexOf(GOBLIN);
  const j = GOBLIN[2].findIndex(c => c[0] === "Goblin Commando");
  const [pkg, rest] = DS.keys.creatures[i][j].split(":");
  const [hash, docId] = rest.split(".");
  const pack = ["pathfinder-monster-core", "pathfinder-bestiary", "pathfinder-npc-core", "menace-under-otari-bestiary"].find(p => packHash(p) === hash);
  assert(pack, "the goblin's pack is one of the usual bestiaries");
  eq(R.findToken(IDX, {name: "Renamed Thing", sources: [`Compendium.${pkg}.${pack}.Actor.${docId}`], system: "pf2e"})?.stem, stem);
  eq(R.findToken(IDX, {name: "Renamed Thing", sources: [`Compendium.${pkg}.other-pack.Actor.${docId}`], system: "pf2e"}), null);
  eq(R.remoteUrl(IDX, stem, "https://tablegoblin.com/api/v1/"), `https://tablegoblin.com/creature-tokens/${stem}.webp`);
});

test("tokens: the gallery filter -- text, game and level", () => {
  const all = R.filterTokens(IDX, {system: "pf2e"});
  assert(all.length > 100 && all.every(x => x.creatures.some(c => c.system === "pf2e")));
  const gob = R.filterTokens(IDX, {system: "pf2e", text: "goblin commando"});
  assert(gob.some(x => x.stem === GOBLIN[0]));
  const low = R.filterTokens(IDX, {system: "pf2e", min: 20, max: 25});
  assert(low.length && low.every(x => x.creatures.some(c => c.level >= 20)));
  assert(R.filterTokens(IDX, {system: "sf2e"}).some(x => x.stem === SF[0]));
  const html = renderGallery({index: IDX, filter: {text: "", system: "pf2e", min: "", max: ""}, shown: 5, matches: all,
    apiBase: "https://tablegoblin.com/api/v1/", canApply: true});
  eq((html.match(/tgt-token-card/g) ?? []).length, 5);
  assert(html.includes('data-action="moreTokens"') && html.includes('data-action="applyToken"'));
});

test("tokens: the settings tab -- options, folder picker button, apply button; read back", async () => {
  _resetTokensTab();
  asGM();
  const ctx = {system: "pf2e", canSave: true};
  await TOKENS_TOOL.prepareTab(ctx);
  const html = TOKENS_TOOL.renderTab(migrateConfig({}), ctx);
  assert(html.includes('name="creature-tokens.auto"') && !/name="creature-tokens.auto" checked/.test(html), "auto off");
  assert(html.includes('value="TableGoblinTokens"'));
  assert(html.includes('data-tool-action="pickFolder"') && html.includes('data-tool-action="applyWorld"'));
  const form = document.createElement("form");
  form.innerHTML = html;
  form.querySelector('[name="creature-tokens.auto"]').checked = true;
  form.querySelector('[name="creature-tokens.folder"]').value = "art/tg";
  const c = migrateConfig({});
  TOKENS_TOOL.readTab(readForm(form), c);
  eq(c["creature-tokens"], {auto: true, actor: true, folder: "art/tg"});
});

// ---------------------------------------------------------------------------------------------------- in the fake world

let n = 0;
function npcActor({name, img = "systems/pf2e/icons/default-icons/npc.svg", tokenImg = img, source = null, type = "npc"} = {}) {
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

test("tokens: the api lists the tool; placing a default-icon goblin with auto on gives the token and actor the saved art", async () => {
  eq(W.api.tools(), ["gm-screen", "crit-cards", "trinkets", "monster-parts", "towns", "treasure", "creature-tokens"]);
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
    game.compendiumArt = {get: uuid => (uuid === "Compendium.pf2e.pathfinder-monster-core.Actor.mapped" ? {actor: "x"} : undefined)};
    const a2 = npcActor({name: "Goblin Commando", source: "Compendium.pf2e.pathfinder-monster-core.Actor.mapped"});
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
    const r = await W.api.tokens.applyWorld({ask: false});
    eq(r, {actors: 1, tokens: 1, downloaded: 1});
    eq(a2.img, "worlds/w/my-goblin.webp", "the GM's art stays");
    eq(placed.texture.src, `TableGoblinTokens/${GOBLIN[0]}.webp`);
    const again = await W.api.tokens.applyWorld({ask: false});
    eq(again, {actors: 0, tokens: 0, downloaded: 0});
    assert(W.notes.some(([, m]) => /1 actors and 1 placed tokens updated/.test(m)), "summary notice");
  } finally {
    files.restore();
    delete game.scenes;
  }
});
