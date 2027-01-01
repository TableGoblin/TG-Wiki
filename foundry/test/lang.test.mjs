// Chat language tags (0.9.0, VTT plan step V5): tag parsing with the bot's forms and aliases, the language table from the
// translator's list, the speaker check, who gets the English, the service's answers -> one-line refusals, and the chat flow end to
// end in the fake world against a fake translator service (post + whisper, the missing-word preview and Post anyway, no link,
// can't reach).

import {MAX_ENGLISH, buildTable, chatBody, plainChat, displayName, edges, inService, knows, looksTagged, readerIds, requestTranslate,
  resolve, segments, splitTail, translateLine} from "../scripts/lang/lang-core.mjs";
import {_resetLang, handleTagged, langDeps, onChatMessage, onRenderMessage, postAnyway} from "../scripts/lang/lang-chat.mjs";
import {LINK_KEYS_SETTING, LINK_STATUS_SETTING, TABLE_LINK_SETTING, linkDeps} from "../scripts/link/link-state.mjs";
import {t} from "../scripts/util/i18n.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const KEY = "TGK-ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const KEY_HASH1 = "4417db924426ba897efd2813bce4150844360cec0ee75b3a600362da29272c03";
const NOW = 90_000_000;
const ALL_OFF = {character_builder: false, item_builder: false, npc_builder: false};
const wait = ms => new Promise(r => setTimeout(r, ms));

// The translator's GET /languages (a few rows, shaped exactly as engine.language_list()).
const SERVICE = [
  {id: "dwarven", name: "Dwarven", setting: "Fantasy"},
  {id: "elven", name: "Elven", setting: "Fantasy"},
  {id: "sylvan", name: "Sylvan / Fey", setting: "Fantasy"},
  {id: "sakvroth", name: "Sakvroth", setting: "Fantasy"},
  {id: "goblin", name: "Goblin", setting: "Fantasy"},
  {id: "jotun", name: "Jotun", setting: "Fantasy"},
];
// The game system's list (PF2e CONFIG.PF2E.languages: slug -> label); kelish isn't on the service.
const SYSTEM = {common: "Common", dwarven: "Dwarven", elven: "Elven", fey: "Fey", sakvroth: "Sakvroth", goblin: "Goblin", jotun: "Jotun",
  kelish: "Kelish"};
const TABLE = buildTable(SERVICE, SYSTEM);

/**
 * A fake translator service. translate(body) -> [status, body] | "down"; languages: [status, body] | "down". Records each call
 * (the translate bodies parsed).
 */
function fakeService({translate = () => [200, ok("Khazad!", "KHA-zad")], languages = [200, {languages: SERVICE}]} = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({path, method: init.method, body});
    const answer = path === "/languages" ? languages : translate(body);
    if (answer === "down") throw new TypeError("Failed to fetch");
    const [status, json] = answer;
    return new Response(json === undefined ? "" : JSON.stringify(json), {status, headers: {"Content-Type": "application/json"}});
  };
  return {calls, fetchFn, translations: () => calls.filter(c => c.path === "/module/translate")};
}
function ok(translation, pronunciation = "", missing = []) {
  return {target: "dwarven", translation, pronunciation, pronunciation_approximate: false, untranslated: missing, mode: "grammar",
    missing};
}

test("tag forms (the bot's): `| dwarven`, `| lang Elven`, `| language: elven`; the service's names; built-in aliases only on sheets", () => {
  eq(splitTail("Ready your axes! | dwarven", TABLE), {head: "Ready your axes!", tag: {language: "dwarven"}});
  eq(splitTail("Ready! | lang Elven", TABLE).tag, {language: "elven"});
  eq(splitTail("Ready! |language: elven", TABLE).tag, {language: "elven"});
  eq(splitTail("Ready! | lang Dwarvish", TABLE).tag, {unknown: "Dwarvish"}, "a built-in alias isn't typeable (owner: keep them off)");
  eq(splitTail("Ready! | Undercommon", TABLE).tag, null, "...nor a legacy name");
  eq(resolve(TABLE, "Undercommon"), null, "the module carries no legacy names at all (owner: delete the old names)");
  eq(splitTail("Ready! | sylvan", TABLE).tag, {language: "sylvan"});
  eq(splitTail("Ready! | Fey", TABLE).tag, {language: "sylvan"}, "\"Sylvan / Fey\" answers to both");
  eq(splitTail("Ready! | lang giant", TABLE).tag, {unknown: "giant"});
  eq(displayName(TABLE, "sylvan"), "Fey", "the current name shows");
  eq(splitTail("Hello | common", TABLE), {head: "Hello", tag: {common: true}});
  eq(splitTail("Hello | lang Taldane", TABLE).tag, {unknown: "Taldane"}, "only `| common` means Common");
  eq(splitTail("Hello | lang xyzzy", TABLE), {head: "Hello", tag: {unknown: "xyzzy"}}, "the long form with an unknown name is an error");
  eq(splitTail("I'll take the left | right", TABLE), {head: "I'll take the left | right", tag: null}, "a short form that names no language is just text");
  eq(splitTail("no tag here", TABLE).tag, null);
  eq(splitTail("Hail | kelish", TABLE).tag, {language: "kelish"}, "a system language is a tag...");
  assert(!inService(TABLE, "kelish"), "...but the translator doesn't list it (refused)");
  assert(inService(TABLE, "dwarven"));
  assert(looksTagged("x | y") && !looksTagged("x y"));
});

test("chat lines the hook takes: plain text and /ic; other commands (/ooc, /w, /r) are left alone", () => {
  eq(chatBody("Hi | elven"), {prefix: "", body: "Hi | elven"});
  eq(chatBody("/ic Hi | elven"), {prefix: "/ic ", body: "Hi | elven"});
  eq(chatBody("/ooc Hi | elven"), null);
  eq(chatBody("/w Bob Hi | elven"), null);
  eq(chatBody("/r 1d20"), null);
});

test("speaker check: the actor's language slugs (system.details.languages.value) through the same names and aliases", () => {
  const fey = {system: {details: {languages: {value: ["common", "fey"]}}}};
  const old = {system: {details: {languages: {value: ["undercommon"]}}}};
  assert(knows(TABLE, fey, "sylvan"), "fey on the sheet = the service's sylvan");
  assert(!knows(TABLE, fey, "dwarven"));
  assert(!knows(TABLE, old, "sakvroth"), "a legacy slug the system no longer lists needs a GM alias");
  assert(knows(buildTable(SERVICE, SYSTEM, {sakvroth: ["undercommon"]}), old, "sakvroth"), "...and with one it counts");
  const first = buildTable([{id: "firstone", name: "Umanumam", setting: "Sci-fi"}], {"first-one": "First One"});
  assert(knows(first, {system: {details: {languages: {value: ["first-one"]}}}}, "firstone"), "a dashed slug matches its id");
  assert(!knows(TABLE, null, "dwarven"));
  assert(!knows(TABLE, {system: {}}, "dwarven"), "no language list");
});

test("who reads the English: every GM, and each player who owns a character that knows it -- each user once", () => {
  const users = [{id: "gm1", isGM: true}, {id: "p1"}, {id: "p2"}, {id: "p3"}, {id: "gm2", isGM: true}];
  const pc = (owner, langs, type = "character") => ({type, ownership: {[owner]: 3}, system: {details: {languages: {value: langs}}}});
  const actors = [pc("p1", ["dwarven"]), pc("p1", ["dwarvish"]), pc("p2", ["elven"]), pc("p3", ["dwarven"], "npc"),
    {type: "character", ownership: {default: 2}, system: {details: {languages: {value: ["dwarven"]}}}},
    pc("gm1", ["dwarven"])];
  eq(readerIds({table: TABLE, users, actors, id: "dwarven"}), ["gm1", "p1", "gm2"],
    "p2 doesn't know it, p3's knower is an NPC, an observer isn't an owner; p1 once though two characters know it");
  const viaTest = [{type: "character", testUserPermission: (u, lvl) => u.id === "p2" && lvl === "OWNER", system: {details: {languages: {value: ["elven"]}}}}];
  eq(readerIds({table: TABLE, users, actors: viaTest, id: "elven"}), ["gm1", "p2", "gm2"], "Foundry's own ownership test when present");
});

test("segments: URLs, *stage directions*, `code`, @links, [[rolls]] and HTML stay as typed; the speech is what goes out", () => {
  const segs = segments("*grins* Hello friend, see https://x.example/a and [[/r 1d6]]");
  eq(segs.map(s => [s.speech, s.text]), [[false, "*grins*"], [true, " Hello friend, see "], [false, "https://x.example/a"],
    [true, " and "], [false, "[[/r 1d6]]"]]);
  eq(edges(" Hello friend, see "), [" ", "Hello friend, see", " "]);
});

test("the service's answers -> one kind each: ok, not linked, another world / not claimed yet, busy, unknown, too long, can't reach", async () => {
  const kinds = [];
  const answers = [[200, ok("Khazad!")], [404, {linked: false}], [403, {linked: false, reason: "linked to another world"}],
    [403, {linked: false, reason: "not linked to a world yet"}], [409, {linked: false, reason: "linked to another world"}],
    [429, {error: "too many requests; wait a minute"}], [400, {error: "unknown language"}], [413, {error: "text is limited"}],
    [503, {error: "the VTT link isn't available on this server"}], [500, {error: "the translator hit an error"}], "down"];
  for (const a of answers) {
    const svc = fakeService({translate: () => a});
    kinds.push((await requestTranslate({key: KEY_HASH1, worldId: "w", language: "dwarven", text: "Hi", fetchFn: svc.fetchFn,
      baseUrl: "http://fake-service"})).kind);
  }
  eq(kinds, ["ok", "not_linked", "other_world", "no_world", "other_world", "busy", "unknown_language", "too_long", "unreachable",
    "unreachable", "unreachable"]);
  const svc = fakeService();
  await requestTranslate({key: ` ${KEY_HASH1} `, worldId: "world-a", language: "dwarven", text: "Hi", anyway: true,
    fetchFn: svc.fetchFn, baseUrl: "http://fake-service/"});
  eq(svc.calls[0].path, "/module/translate");
  eq(svc.calls[0].body, {key: KEY_HASH1, world_id: "world-a", language: "dwarven", text: "Hi", anyway: true},
    "module_api's body exactly (language, not target)");
});

test("a line with stage directions: one call per speech part, the protected parts kept, the missing words gathered once", async () => {
  const svc = fakeService({translate: b => [200, b.text === "Run" ? ok("Kor", "kor", ["run"]) : b.text === "now" ? ok("Nu", "nu") : ok("Khaz [?]", "khaz", ["run", "axes"])]});
  const out = await translateLine({text: "*waves* Run <b>now</b> axes run", language: "dwarven", key: KEY_HASH1, worldId: "w",
    fetchFn: svc.fetchFn, baseUrl: "http://fake-service"});
  eq(svc.translations().map(c => c.body.text), ["Run", "now", "axes run"], "speech inside HTML tags is still speech");
  eq(out.kind, "ok");
  eq(out.html, "*waves* Kor <b>Nu</b> Khaz [?]");
  eq(out.missing, ["run", "axes"]);
  const esc = await translateLine({text: "Hi", language: "dwarven", key: "k", worldId: "w", baseUrl: "http://fake-service",
    fetchFn: fakeService({translate: () => [200, ok("<img src=x>")]}).fetchFn});
  eq(esc.html, "&lt;img src=x&gt;", "the service's text is escaped");
});

// ------------------------------------------------------------------------------------------------------------------------- the flow
/** The fake world set up for language lines: a linked world (table key in the world setting), players and their characters. */
async function withTable(fn, {gmKey = false, linked = true} = {}) {
  const savedLink = {...linkDeps};
  const savedLang = {...langDeps};
  const savedWorld = game.world;
  const savedSpeakerActor = ChatMessage.getSpeakerActor;
  const savedConfig = globalThis.CONFIG;
  const usersBefore = game.users.length;
  const actorsBefore = game.actors.length;
  const restored = [];
  const reposted = [];
  _resetLang();
  Object.assign(linkDeps, {now: () => NOW});
  Object.assign(langDeps, {restore: text => restored.push(text), repost: text => reposted.push(text), baseUrl: "http://fake-service"});
  game.world = {id: "world-a"};
  globalThis.CONFIG = {PF2E: {languages: SYSTEM}};
  W.chat.length = 0;
  W.notes.length = 0;
  const players = [{id: "p1", name: "Pat", role: 1, isGM: false}, {id: "p2", name: "Quinn", role: 1, isGM: false},
    {id: "gm2", name: "Assistant", role: 3, isGM: true}];
  game.users.push(...players);
  const mk = (id, name, owner, langs, type = "character") => {
    const a = {id, name, type, ownership: {[owner]: 3}, system: {details: {languages: {value: langs}}}};
    game.actors.push(a);
    return a;
  };
  const golin = mk("golin", "Golin", "p1", ["common", "dwarven"]);
  const vex = mk("vex", "Vex", "p2", ["common", "elven"]);
  const ogre = mk("ogre", "Ogre", "user1", ["jotun"], "npc");
  ChatMessage.getSpeakerActor = s => game.actors.get(s?.actor) ?? null;
  if (linked) {
    await game.settings.set(ID, TABLE_LINK_SETTING, {tableKey: KEY_HASH1, linked: true, premium: ALL_OFF, checkedAt: NOW});
  }
  if (gmKey) {
    await game.settings.set(ID, LINK_KEYS_SETTING, {"world-a": KEY});
    await game.settings.set(ID, LINK_STATUS_SETTING, {"world-a": {tableKey: KEY_HASH1, checkedAt: NOW,
      answer: {linked: true, premium: ALL_OFF, worldChanged: false, reason: null}, lastTry: {kind: "linked", status: null, at: NOW}}});
  }
  const asUser = id => {
    const u = game.users.get(id) ?? W.user;
    game.user = u;
    game.userId = u.id;
  };
  try {
    await fn({restored, reposted, golin, vex, ogre, asUser});
  } finally {
    game.user = W.user;
    game.userId = W.user.id;
    game.users.splice(usersBefore);
    game.actors.splice(actorsBefore);
    ChatMessage.getSpeakerActor = savedSpeakerActor;
    globalThis.CONFIG = savedConfig;
    game.world = savedWorld;
    Object.assign(linkDeps, savedLink);
    Object.assign(langDeps, savedLang);
    await game.settings.set(ID, TABLE_LINK_SETTING, {});
    await game.settings.set(ID, LINK_KEYS_SETTING, {});
    await game.settings.set(ID, LINK_STATUS_SETTING, {});
    _resetLang();
  }
}

const warned = () => W.notes.filter(([lvl]) => lvl === "warn").map(([, m]) => m);
const noSecrets = () => {
  for (const m of W.chat) {
    const s = JSON.stringify(m);
    assert(!s.includes(KEY) && !s.includes(KEY_HASH1), "no key in any message");
  }
};

test("a player's tagged line: posted in character in the language, the English whispered to the GMs and the knowers only", async () => {
  await withTable(async ({restored, golin, asUser}) => {
    const svc = fakeService({translate: () => [200, ok("Khazad tur!", "KHA-zad TOOR")]});
    langDeps.fetchFn = svc.fetchFn;
    asUser("p1");
    const speaker = {actor: golin.id, alias: "Golin"};
    eq(await handleTagged("Ready your axes! | dwarven", {speaker}), {kind: "posted"});
    eq(svc.calls[0].path, "/languages", "the list first (then cached)");
    eq(svc.translations()[0].body, {key: KEY_HASH1, world_id: "world-a", language: "dwarven", text: "Ready your axes!"},
      "a player's browser uses the world's table key");
    const [line, reveal] = W.chat;
    eq(W.chat.length, 2);
    assert(line.content.includes("Khazad tur!") && line.content.includes("Spoken in Dwarven"), line.content);
    assert(!JSON.stringify(line).includes("Ready your axes"), "the English is never in the public message, not even a flag");
    eq(line.speaker, speaker, "in character as the speaker");
    assert(!line.whisper?.length, "public");
    eq(reveal.whisper, ["user1", "p1", "gm2"], "the GMs and Golin's player (Vex's player doesn't speak Dwarven)");
    assert(reveal.content.includes("Ready your axes!") && reveal.content.includes("Said aloud: KHA-zad TOOR"), reveal.content);
    eq(restored, [], "nothing to restore");
    noSecrets();
    await handleTagged("Again | dwarven", {speaker});
    eq(svc.calls.filter(c => c.path === "/languages").length, 1, "the language list is cached for the session");
  });
});

test("the speaker must know the language (a player); a GM may speak any, as an NPC too; no speaker -> refused", async () => {
  await withTable(async ({restored, vex, ogre, asUser}) => {
    const svc = fakeService();
    langDeps.fetchFn = svc.fetchFn;
    asUser("p2");
    eq((await handleTagged("Ready your axes! | dwarven", {speaker: {actor: vex.id, alias: "Vex"}})).kind, "not_known");
    eq(warned(), ["Vex doesn't speak Dwarven. Nothing was posted. Change the tag (or drop it) and send it again."]);
    eq(restored, ["Ready your axes! | dwarven"], "the text goes back in the chat box");
    eq(W.chat.length, 0);
    eq(svc.translations().length, 0, "nothing sent for a line that's refused");
    eq((await handleTagged("Hi | dwarven", {speaker: {alias: "Quinn"}})).kind, "no_speaker");
    asUser("user1");
    eq((await handleTagged("Me smash | dwarven", {speaker: {actor: ogre.id, alias: "Ogre"}})).kind, "posted",
      "the GM speaks as an Ogre that doesn't know Dwarven");
    eq((await handleTagged("Me smash | elven", {speaker: {alias: "Gamemaster"}})).kind, "posted", "a GM with no token");
  });
});

test("a GM's browser with a link key translates with the GM key; neither key nor link -> 'Language tags need a linked campaign'", async () => {
  await withTable(async ({ogre}) => {
    const svc = fakeService();
    langDeps.fetchFn = svc.fetchFn;
    await handleTagged("Me smash | jotun", {speaker: {actor: ogre.id}});
    eq(svc.translations()[0].body.key, KEY, "this browser's own GM key");
    noSecrets();
  }, {gmKey: true});
  await withTable(async ({restored, golin, asUser}) => {
    const svc = fakeService();
    langDeps.fetchFn = svc.fetchFn;
    asUser("p1");
    eq((await handleTagged("Ready! | dwarven", {speaker: {actor: golin.id}})).kind, "needs_link");
    eq(warned(), ["Language tags need a linked campaign. Your line wasn't posted."]);
    eq(restored, ["Ready! | dwarven"]);
    eq(svc.calls.length, 0, "nothing is sent without a link");
    eq(onChatMessage(null, "I'll go left | right", {}), undefined, "an untagged line goes through untouched");
    eq(onChatMessage(null, "Ready! | dwarven", {speaker: {actor: golin.id}}), false, "a tag is stopped (and refused)");
    await wait(20);
    eq(W.chat.length, 0);
  }, {linked: false});
});

test("refusals: translator down, service errors, unknown and unlisted languages, too long -- each one line, the text kept", async () => {
  await withTable(async ({restored, golin, asUser}) => {
    asUser("p1");
    const speaker = {actor: golin.id};
    langDeps.fetchFn = fakeService({languages: "down"}).fetchFn;
    eq((await handleTagged("Ready! | dwarven", {speaker})).kind, "unreachable");
    eq(warned().at(-1), "The translator can't be reached; your line wasn't posted.");
    const cases = [[503, {error: "x"}, "unreachable"], [404, {linked: false}, "not_linked"], [403, {linked: false, reason: "linked to another world"}, "other_world"],
      [403, {linked: false, reason: "not linked to a world yet"}, "no_world"], [429, {error: "x"}, "busy"], ["down", null, "unreachable"]];
    for (const [status, body, kind] of cases) {
      langDeps.fetchFn = fakeService({translate: () => (status === "down" ? "down" : [status, body])}).fetchFn;
      eq((await handleTagged("Ready! | dwarven", {speaker})).kind, kind, `${status}`);
    }
    eq(warned().slice(-6), [t("Lang.Unreachable"), t("Lang.NeedsLink"), t("Lang.OtherWorld"), t("Lang.NoWorld"), t("Lang.Busy"),
      t("Lang.Unreachable")]);
    langDeps.fetchFn = fakeService().fetchFn;
    eq((await handleTagged("Ready! | lang xyzzy", {speaker})).kind, "unknown_language");
    eq(warned().at(-1), "xyzzy isn't a language the translator knows. Nothing was posted. Fix the tag and send it again.");
    eq((await handleTagged("Ready! | kelish", {speaker})).kind, "unknown_language", "a system language the translator doesn't list");
    eq(warned().at(-1), "Kelish isn't a language the translator knows. Nothing was posted. Fix the tag and send it again.");
    eq((await handleTagged(`${"a".repeat(MAX_ENGLISH + 1)} | dwarven`, {speaker})).kind, "too_long");
    eq(W.chat.length, 0, "nothing posted by any refusal");
    eq(restored.length, 10, "every refusal puts the text back");
    assert(warned().every(m => !/foundry/i.test(m)), "user text never says Foundry");
  });
});

test("`| common` posts plain English (hint once); a short form that isn't a language is sent on as typed", async () => {
  await withTable(async ({reposted, golin, asUser}) => {
    langDeps.fetchFn = fakeService().fetchFn;
    asUser("p1");
    eq((await handleTagged("Hello there | common", {speaker: {actor: golin.id}})).kind, "sent_on");
    eq((await handleTagged("/ic Hi | common", {speaker: {actor: golin.id}})).kind, "sent_on");
    eq(reposted, ["Hello there", "/ic Hi"]);
    eq(W.notes.filter(([l]) => l === "info").length, 1, "the hint shows once");
    eq(onChatMessage(null, "Hello there", {}), undefined, "the line sent on passes the hook");
    eq(onChatMessage(null, "left | right", {}), undefined, "list loaded: not a language -> untouched");
    eq(onChatMessage(null, "/ooc hi | dwarven", {}), undefined, "other commands are left alone");
  });
});

test("missing words: nothing posted, a private preview with [?] and Post anyway (anyway: true, once, by the typist)", async () => {
  await withTable(async ({restored, golin, asUser}) => {
    const svc = fakeService({translate: b => [200, b.anyway ? ok("Khazad \u16a0\u16a2!", "KHA-zad axes", ["axes"])
      : ok("Khazad [?]!", "KHA-zad", ["axes"])]});
    langDeps.fetchFn = svc.fetchFn;
    asUser("p1");
    const speaker = {actor: golin.id, alias: "Golin"};
    eq((await handleTagged("Ready your axes! | dwarven", {speaker})).kind, "preview");
    eq(W.chat.length, 1);
    const preview = W.chat[0];
    eq(preview.whisper, ["p1"], "whispered to the typist only");
    assert(preview.content.includes("Khazad [?]!") && preview.content.includes("<strong>axes</strong>"), preview.content);
    assert(!JSON.stringify(preview).includes("Ready your axes"), "the English isn't stored in the message");
    eq(restored, ["Ready your axes! | dwarven"], "the line is back in the chat box");
    const holder = document.createElement("div");
    holder.innerHTML = preview.content;
    onRenderMessage(preview, holder);
    const button = holder.querySelector("[data-tgt-lang-anyway]");
    assert(button && !button.disabled, "live for the typist");
    asUser("p2");
    const other = document.createElement("div");
    other.innerHTML = preview.content;
    onRenderMessage(preview, other);
    assert(other.querySelector("[data-tgt-lang-anyway]").disabled, "nobody else can press it");
    asUser("p1");
    button.click();
    await wait(40);
    const last = svc.translations().at(-1).body;
    eq(last.anyway, true);
    eq(last.text, "Ready your axes!");
    const [, line, reveal] = W.chat;
    assert(line.content.includes("Khazad \u16a0\u16a2!") && !line.whisper?.length, "posted with the stand-in letters");
    eq(reveal.whisper, ["user1", "p1", "gm2"]);
    assert(reveal.content.includes("Said aloud: KHA-zad axes"));
    eq(preview.flags[ID].status, "done");
    assert(preview.content.includes("Posted."));
    eq((await postAnyway(preview)).kind, "gone", "once");
    eq(W.chat.length, 3);
    noSecrets();
  });
});

test("the hook: a tagged line is stopped before it posts (returns false) and handled; the handled line posts", async () => {
  await withTable(async ({golin, asUser}) => {
    langDeps.fetchFn = fakeService().fetchFn;
    asUser("p1");
    eq(onChatMessage(null, "Ready! | dwarven", {speaker: {actor: golin.id}}), false);
    await wait(40);
    eq(W.chat.length, 2, "the line and its whisper");
    eq(onChatMessage(null, "/ic Ready! | lang dwarven", {speaker: {actor: golin.id}}), false);
    await wait(40);
    eq(W.chat.length, 4);
  });
});

test("v14's rich-text chat box: the hook gets HTML (<p>...</p>) and still finds the tag; a plain line is unchanged", async () => {
  eq(plainChat("<p>test | goblin</p>"), "test | goblin");
  eq(plainChat("<p>Well met, friend &amp; ally | lang goblin</p>"), "Well met, friend & ally | lang goblin");
  eq(plainChat("<p>one</p><p>two | dwarven</p>"), "one\ntwo | dwarven");
  eq(plainChat("<p>a<br>b&nbsp;c</p>"), "a\nb c");
  eq(plainChat("<p><strong>Halt!</strong> | dwarven</p>"), "<strong>Halt!</strong> | dwarven", "other markup kept as typed");
  eq(plainChat("plain | dwarven"), "plain | dwarven");
  eq(plainChat("/ic Ready! | dwarven"), "/ic Ready! | dwarven");
  await withTable(async ({reposted, golin, asUser}) => {
    langDeps.fetchFn = fakeService().fetchFn;
    asUser("p1");
    eq(onChatMessage(null, "<p>Ready! | dwarven</p>", {speaker: {actor: golin.id}}), false, "HTML with a tag is stopped");
    await wait(20);
    eq(W.chat.length, 2, "the tagged HTML line was translated and posted (line + the English whisper)");
    assert(!W.chat.some(m => /&lt;p&gt;|<p>Ready!/.test(String(m.content ?? ""))), "no editor markup leaks into the post");
    eq(onChatMessage(null, "<p>I'll go left | right</p>", {}), undefined, "list loaded: HTML, not a language -> untouched");
  });
});

// ------------------------------------------------------------------ our own language names and the GM's map (owner 2026-12-28)
const OURS = [
  {id: "elven", name: "Eliren", setting: "Fantasy", description: "graceful, long-lived forest folk"},
  {id: "goblin", name: "Sloggak", setting: "Fantasy", description: "scrappy, fire-loving scavengers"},
  {id: "tzebik", name: "Tzebik", setting: "Sci-fi", description: "frontier desert traders and scavengers"},
];

test("our names show on the cards; a generic name is typeable only as a GM alias; a sheet's own names still count", () => {
  const table = buildTable(OURS, {elven: "Elven", goblin: "Goblin", oldtongue: "Old Tongue"});
  eq(resolve(table, "Eliren", {typed: true}), "elven");
  eq(resolve(table, "Elven", {typed: true}), null, "no alias set: Elven isn't a tag");
  eq(resolve(table, "elven"), "elven", "an actor's elven slug still means Eliren");
  eq(displayName(table, "elven"), "Eliren");
  eq(displayName(table, "tzebik"), "Tzebik");
  eq(inService(table, "oldtongue"), false);                       // no match: refused as unlisted until the GM aliases it
  const sent = buildTable([{...OURS[0], typed_as: ["Elven"]}], {});
  eq(resolve(sent, "Elven", {typed: true}), null, "built-in names are gone: a stray typed_as field is ignored");
});

test("the GM's aliases: our name or any alias, case-insensitive, on a tag and on a sheet", () => {
  const aliases = {goblin: ["goblin", "Tengu"], tzebik: ["Old Tongue"], nope: ["x"]};
  const table = buildTable(OURS, {elven: "Elven", oldtongue: "Old Tongue"}, aliases);
  eq(splitTail("Hello | TENGU", table).tag, {language: "goblin"});
  eq(splitTail("Hello | goblin", table).tag, {language: "goblin"});
  eq(splitTail("Hello | sloggak", table).tag, {language: "goblin"});
  eq(splitTail("Hello | old tongue", table).tag, {language: "tzebik"});
  eq(resolve(table, "oldtongue"), "tzebik", "the system slug of an aliased label");
  eq(resolve(table, "x", {typed: true}), null, "an alias of a language the service doesn't offer is ignored");
  assert(knows(table, {system: {details: {languages: {value: ["oldtongue"]}}}}, "tzebik"), "a sheet's aliased language counts");
  assert(knows(table, {system: {details: {languages: {value: ["tengu"]}}}}, "goblin"));
});

test("the Languages tab: our languages with what they pair best with, an alias box each, the system's unaliased names, the disclaimer", async () => {
  const {renderLanguagesTab, readLanguagesTab, unaliased} = await import("../scripts/lang/lang-tab.mjs");
  const html = renderLanguagesTab({system: {common: "Common", elven: "Elven", oldtongue: "Old Tongue"}, service: OURS,
    aliases: {tzebik: ["Old Tongue"]}, disclaimer: "These are original Table Goblin languages.", canSave: true}, t);
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const boxes = [...doc.querySelectorAll("input[type=text]")];
  eq(boxes.map(b => b.name), ["languages.aliases.elven", "languages.aliases.goblin", "languages.aliases.tzebik"]);   // Fantasy, then Sci-fi
  eq(boxes[2].value, "Old Tongue");
  eq([...doc.querySelectorAll("tbody th")].map(th => th.textContent), ["Eliren", "Sloggak", "Tzebik"]);
  assert(doc.querySelector(".tgt-lang-map").textContent.includes("frontier desert traders"));
  assert(doc.querySelector(".tgt-lang-unaliased").textContent.includes("Elven") && !doc.querySelector(".tgt-lang-unaliased").textContent.includes("Old Tongue"));
  assert(doc.querySelector(".tgt-lang-disclaimer").textContent.includes("original Table Goblin languages"));
  eq(unaliased({common: "Common", elven: "Elven"}, OURS, {elven: ["elven"]}), []);
  const config = {languages: {aliases: {tzebik: ["Old Tongue"]}}};
  const dropped = readLanguagesTab({"languages.aliases.elven": "elf, Elves ; elf", "languages.aliases.goblin": "old tongue, tengu, Eliren, common",
    "languages.aliases.tzebik": "Old Tongue"}, config, OURS);
  eq(config.languages.aliases, {elven: ["elf", "Elves"], goblin: ["tengu"], tzebik: ["Old Tongue"]});
  eq(dropped.map(d => [d.alias, d.owner, d.language]), [["old tongue", "Tzebik", "Sloggak"], ["Eliren", "Eliren", "Sloggak"], ["common", "Common", "Sloggak"]]);
  readLanguagesTab({"languages.aliases.elven": ""}, config, OURS);
  eq(config.languages.aliases, {goblin: ["tengu"], tzebik: ["Old Tongue"]}, "an emptied box clears that language only");
  const down = renderLanguagesTab({system: {elven: "Elven"}, service: [], aliases: {}, disclaimer: "", canSave: true}, t);
  assert(new DOMParser().parseFromString(down, "text/html").body.textContent.includes(t("Lang.Map.Unreachable")));
});

test("quick links: a system language linked to one of ours from its menu becomes that language's alias in one step", async () => {
  const {quickLink, linkOptionText, readLanguagesTab, renderLanguagesTab, unaliased} = await import("../scripts/lang/lang-tab.mjs");
  const system = {common: "Common", elven: "Elven", oldtongue: "Old Tongue", sylvan: "Sylvan"};
  // Adding: the label goes on the end of that language's aliases; the input isn't changed.
  const before = {goblin: ["tengu"]};
  const out = quickLink(before, "elven", "Elven", OURS);
  eq(out, {aliases: {goblin: ["tengu"], elven: ["Elven"]}, clash: null});
  eq(before, {goblin: ["tengu"]}, "pure");
  eq(quickLink(out.aliases, "elven", "elven", OURS).aliases, out.aliases, "a name it already has changes nothing");
  // A clash: an alias belongs to one language (another's alias, another of our names, Common).
  eq(quickLink({goblin: ["Old Tongue"]}, "tzebik", "old tongue", OURS).clash, {alias: "old tongue", owner: "Sloggak"});
  eq(quickLink({}, "goblin", "Eliren", OURS).clash, {alias: "Eliren", owner: "Eliren"});
  eq(quickLink({}, "goblin", "Common", OURS).clash, {alias: "Common", owner: "Common"});
  eq(quickLink({tzebik: Array.from({length: 10}, (_v, i) => `n${i}`)}, "tzebik", "Sylvan", OURS).clash, {alias: "Sylvan", full: true});
  eq(quickLink({}, "nope", "Sylvan", OURS).aliases, {}, "only one of our languages");
  // Leaving the list: once linked, the language isn't "not linked" and shows in that language's alias box.
  eq(unaliased(system, OURS, {}), ["Elven", "Old Tongue", "Sylvan"]);
  eq(unaliased(system, OURS, quickLink({}, "tzebik", "Old Tongue", OURS).aliases), ["Elven", "Sylvan"]);
  // The menus on the tab: one per unlinked language, our languages with a short hint, disabled without the right to save.
  const html = renderLanguagesTab({system, service: OURS, aliases: {}, canSave: true}, t);
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const menus = [...doc.querySelectorAll(".tgt-lang-links select")];
  eq(menus.map(m => m.name), ["languages.link.Elven", "languages.link.Old Tongue", "languages.link.Sylvan"]);
  assert(menus.every(m => m.hasAttribute("data-tgt-submit")), "picking one saves at once");
  eq([...menus[0].options].map(o => o.value), ["", "elven", "goblin", "tzebik"]);
  eq(menus[0].options[0].textContent, t("Lang.Map.LinkTo"));
  eq(menus[0].options[1].textContent, "Eliren (Fantasy): graceful, long-lived forest folk");
  assert(linkOptionText({id: "x", name: "X", description: "a".repeat(200)}).endsWith("..."), "a long hint is cut short");
  const ro = new DOMParser().parseFromString(renderLanguagesTab({system, service: OURS, aliases: {}, canSave: false}, t), "text/html");
  assert([...ro.querySelectorAll(".tgt-lang-links select")].every(m => m.disabled), "GM-only, like the alias boxes");
  // Saving: the tab's form with a menu picked -> the alias, next to what the boxes keep; a clashing pick is dropped and reported.
  const config = {languages: {aliases: {goblin: ["tengu"]}}};
  const dropped = readLanguagesTab({"languages.aliases.elven": "", "languages.aliases.goblin": "tengu", "languages.aliases.tzebik": "",
    "languages.link.Elven": "", "languages.link.Old Tongue": "tzebik", "languages.link.Sylvan": "goblin"}, config, OURS);
  eq(config.languages.aliases, {goblin: ["tengu", "Sylvan"], tzebik: ["Old Tongue"]});
  eq(dropped, []);
  const clash = readLanguagesTab({"languages.aliases.goblin": "tengu, Sylvan", "languages.aliases.tzebik": "Old Tongue",
    "languages.link.Elven": "", "languages.link.Sylvan2": "", "languages.link.Old Tongue": "elven"}, config, OURS);
  eq(clash.map(d => [d.alias, d.owner, d.language]), [["Old Tongue", "Tzebik", "Eliren"]]);
  eq(config.languages.aliases, {goblin: ["tengu", "Sylvan"], tzebik: ["Old Tongue"]}, "the clashing link adds nothing");
  eq(unaliased(system, OURS, config.languages.aliases), ["Elven"], "linked languages leave the list");
});

test("the aliases' clean-up: strings only, trimmed, each once, up to 10 a language", async () => {
  const {cleanAliases, splitAliases, ALIAS_MAX} = await import("../scripts/lang/lang-core.mjs");
  eq(splitAliases(" goblin,  Tengu ;\nTENGU , "), ["goblin", "Tengu"]);
  eq(cleanAliases({goblin: ["a", " a ", 3, "", "b"], bad: "x", elven: ["A"]}), {goblin: ["a", "b"]});
  eq(cleanAliases({goblin: Array.from({length: 15}, (_v, i) => `n${i}`)}).goblin.length, ALIAS_MAX);
  eq(cleanAliases(null), {});
});

test("GET /languages: the disclaimer is read with the list", async () => {
  const {fetchLanguageInfo, fetchLanguages} = await import("../scripts/lang/lang-core.mjs");
  const svc = fakeService({languages: [200, {languages: OURS, disclaimer: "Not Paizo's."}]});
  eq((await fetchLanguageInfo({fetchFn: svc.fetchFn, baseUrl: "https://tr.example"})).disclaimer, "Not Paizo's.");
  eq((await fetchLanguages({fetchFn: svc.fetchFn, baseUrl: "https://tr.example"})).map(r => r.id), ["elven", "goblin", "tzebik"]);
});

test("the live /languages contract: tg-w ids, our name, setting, a one-sentence description and the disclaimer, end to end", async () => {
  // engine.language_list() + identity.disclaimer() on the translator (D7434, D7454, D7456): {languages: [{id, name, setting,
  // description}], disclaimer}. Made-up names here: the shapes are what matter.
  const {fetchLanguageInfo} = await import("../scripts/lang/lang-core.mjs");
  const {linkOptionText, readLanguagesTab, renderLanguagesTab, unaliased} = await import("../scripts/lang/lang-tab.mjs");
  const LIVE = [
    {id: "tg-w-482913", name: "Testmark", setting: "Fantasy", description: "Hill clans who trade songs for salt."},
    {id: "tg-w-730155", name: "Probevox", setting: "Sci-fi", description: "Station crews who speak in clipped, careful bursts."},
  ];
  const svc = fakeService({languages: [200, {languages: [...LIVE, {name: "no id"}], disclaimer: "Original Table Goblin languages."}]});
  const info = await fetchLanguageInfo({fetchFn: svc.fetchFn, baseUrl: "https://tr.example"});
  eq(info.languages.map(r => r.id), ["tg-w-482913", "tg-w-730155"], "a row without an id is dropped");
  eq(info.disclaimer, "Original Table Goblin languages.");
  // A tag takes our name and resolves to the tg-w id; the system's own language isn't matched until the GM links it.
  const system = {common: "Common", dwarven: "Dwarven"};
  eq(splitTail("Ready! | testmark", buildTable(LIVE, system)).tag, {language: "tg-w-482913"});
  eq(unaliased(system, LIVE, {}), ["Dwarven"]);
  // The tab: one row per language, the description shown whole, boxes and menus keyed by the tg-w id.
  const html = renderLanguagesTab({system, service: LIVE, aliases: {}, disclaimer: info.disclaimer, canSave: true}, t);
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  eq([...doc.querySelectorAll("input[type=text]")].map(b => b.name), ["languages.aliases.tg-w-482913", "languages.aliases.tg-w-730155"]);
  assert(doc.querySelector(".tgt-lang-map").textContent.includes("Hill clans who trade songs for salt."));
  eq([...doc.querySelector(".tgt-lang-links select").options].map(o => o.value), ["", "tg-w-482913", "tg-w-730155"]);
  eq(linkOptionText(LIVE[0]), "Testmark (Fantasy): Hill clans who trade songs for salt.");
  assert(doc.querySelector(".tgt-lang-disclaimer").textContent.includes("Original Table Goblin languages."));
  // A quick link saves the system's name as an alias of the tg-w id; the tag then resolves through it.
  const config = {languages: {aliases: {}}};
  eq(readLanguagesTab({"languages.link.Dwarven": "tg-w-482913"}, config, LIVE), []);
  eq(config.languages.aliases, {"tg-w-482913": ["Dwarven"]});
  eq(splitTail("Ready! | dwarven", buildTable(LIVE, system, config.languages.aliases)).tag, {language: "tg-w-482913"});
});

test("nothing the module ships carries an old language name: no legacy list, no built-in names, no protected name", async () => {
  // Read from the source files the release ships (tools/build_release.py SHIP: scripts, lang ...). The test itself isn't shipped.
  const files = ["../scripts/lang/lang-core.mjs", "../scripts/lang/lang-chat.mjs", "../scripts/lang/lang-tab.mjs", "../lang/en.json",
    "../CHANGELOG.md", "../README.md"];
  const OLD = ["akiton", "castrovel", "eoxian", "vercite", "verces", "triaxian", "triaxus", "aballon", "brethed", "diaspor", "rodnarth",
    "talphir", "xofirth", "androff", "undercommon", "taldane", "pact common", "aquan", "auran", "ignan", "terran", "abyssal", "infernal",
    "celestial", "dwarvish", "elvish", "kasathan", "draconian", "typed_as"];
  for (const f of files) {
    const text = (await (await fetch(new URL(f, import.meta.url))).text()).toLowerCase();
    const hits = OLD.filter(w => new RegExp(`\\b${w}`).test(text));
    eq(hits, [], f);
  }
});
