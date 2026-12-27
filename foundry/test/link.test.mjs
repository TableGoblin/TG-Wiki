// The campaign link (0.8.0, VTT plan step V4): key checks, the table key's hash (same as the bot's and the service's hash1), the
// status call against a fake translator service, the cache and its 3-day trust, `needs:` gating, and the General tab end to end in
// the fake world (client key per world, world table key, Check now, Unlink, the player's view).

import {quickEntries, renderLauncher} from "../scripts/apps/quick-access.mjs";
import {LINK_TRUST_MS, TRANSLATOR_SERVICE_URL} from "../scripts/constants.mjs";
import {applyResult, effectiveLink, effectiveWorldLink, gateFor, isValidKey, maskKey, normalizeKey, requestStatus, sha256Hex,
  sha256HexSync, statusLines, tableKeyFor, worldRecord} from "../scripts/link/link-core.mjs";
import {AUTO_CHECK_GAP_MS, LINK_KEYS_SETTING, LINK_STATUS_SETTING, TABLE_LINK_SETTING, checkLink, clientKey, currentLink, linkDeps,
  linkOnReady, saveKey, unlink} from "../scripts/link/link-state.mjs";
import {panelTabs, renderPanel} from "../scripts/settings/panel-views.mjs";
import {_resetRegistry, orderedTools, registerTool, toolGate} from "../scripts/settings/registry.mjs";
import {services} from "../scripts/services.mjs";
import {t} from "../scripts/util/i18n.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const ID = "pf2e-table-goblin-tools";
const KEY = "TGK-ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// Python: hashlib.sha256("TGK-ABCDEFGHIJKLMNOPQRSTUVWXYZ".strip().upper().encode()).hexdigest() (vtt_links_repo.hash1 / module_api.hash1)
const KEY_HASH1 = "4417db924426ba897efd2813bce4150844360cec0ee75b3a600362da29272c03";
const KEY2_RAW = "  tgk-abcdefghijklmnopqrstuvwx27 ";
const KEY2_HASH1 = "31e3b3e2702d4fb184c4389727bdc87985cd683fd278c1bc093d5be34c7e14d1";
const DAY = 24 * 60 * 60 * 1000;
const ALL_OFF = {character_builder: false, item_builder: false, npc_builder: false};
const wait = ms => new Promise(r => setTimeout(r, ms));

/** A fake translator service: answers from a queue of [status, body] (or "down" = a network error), records every request. */
function fakeService(...answers) {
  const calls = [];
  const queue = [...answers];
  const fetchFn = async (url, init) => {
    calls.push({url, method: init.method, headers: init.headers, body: JSON.parse(init.body)});
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next === "down") throw new TypeError("Failed to fetch");
    const [status, body] = next;
    return new Response(body === undefined ? "" : JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});
  };
  return {calls, fetchFn};
}
const LINKED = (premium = {character_builder: true, item_builder: false, npc_builder: false}, world_changed = false) =>
  [200, {linked: true, world_changed, premium}];

test("link key: TGK- + 26 base32 characters; pasted lower case or with spaces at the ends is fine; masked for display", () => {
  assert(isValidKey(KEY));
  assert(isValidKey(KEY2_RAW), "trimmed and upper-cased like the bot");
  eq(normalizeKey(KEY2_RAW), "TGK-ABCDEFGHIJKLMNOPQRSTUVWX27");
  for (const bad of ["", "TGK-", "TGK-ABCDEFGHIJKLMNOPQRSTUVWXY", "TGK-ABCDEFGHIJKLMNOPQRSTUVWXYZA", "TGK-ABCDEFGHIJKLMNOPQRSTUVWXY1",
    "TGK-ABCDEFGHIJKLMNOPQRSTUVWXY8", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "TGX-ABCDEFGHIJKLMNOPQRSTUVWXYZ", "TGK-ABCDEFGHIJKLM OPQRSTUVWXYZ",
    KEY_HASH1, null, undefined]) {
    assert(!isValidKey(bad), `refused: ${bad}`);
  }
  eq(maskKey(KEY), "TGK-\u2022\u2022\u2022\u2022WXYZ");
  assert(!maskKey(KEY).includes("ABCD"), "the key never shows");
});

test("table key = the service's hash1 (sha256 hex of the trimmed, upper-cased key), with and without crypto.subtle", async () => {
  eq(await tableKeyFor(KEY), KEY_HASH1, "crypto.subtle");
  eq(await tableKeyFor(KEY2_RAW), KEY2_HASH1, "normalized first, as in Python");
  eq(await tableKeyFor(KEY, null), KEY_HASH1, "the pure fallback (worlds served over plain http)");
  eq(await tableKeyFor(KEY2_RAW, null), KEY2_HASH1);
  eq(sha256HexSync(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  for (const text of ["abc", "x".repeat(55), "x".repeat(56), "x".repeat(64), "x".repeat(200), "Goblin \u00e9\u4e2d\ud83d\ude00"]) {
    eq(sha256HexSync(text), await sha256Hex(text), `fallback == subtle for ${text.length} chars`);
  }
});

test("status call: POST <service>/module/status {key, world_id}; each answer mapped", async () => {
  const at = () => 1000;
  const svc = fakeService(LINKED());
  const r = await requestStatus({key: KEY2_RAW, worldId: "my-world", fetchFn: svc.fetchFn, now: at});
  eq(svc.calls[0].url, `${TRANSLATOR_SERVICE_URL}/module/status`);
  eq(svc.calls[0].method, "POST");
  eq(svc.calls[0].body, {key: "TGK-ABCDEFGHIJKLMNOPQRSTUVWX27", world_id: "my-world"}, "the GM key, normalized, and the world id; nothing else");
  eq(r, {kind: "linked", premium: {character_builder: true, item_builder: false, npc_builder: false}, worldChanged: false, at: 1000});
  const ask = async answer => requestStatus({key: KEY, worldId: "w", fetchFn: fakeService(answer).fetchFn, now: at, baseUrl: "http://svc/"});
  eq((await ask(LINKED({}, true))).worldChanged, true);
  eq((await ask(LINKED({}, true))).premium, ALL_OFF, "missing flags are off");
  eq(await ask([404, {linked: false}]), {kind: "not_linked", reason: null, at: 1000});
  eq(await ask([200, {linked: false, reason: "linked to another world"}]), {kind: "not_linked", reason: "linked to another world", at: 1000});
  eq(await ask([429, {error: "too many failed keys; wait ten minutes"}]), {kind: "busy", status: 429, at: 1000});
  eq(await ask([503, {error: "the VTT link can't be checked right now"}]), {kind: "unreachable", status: 503, at: 1000});
  eq(await ask([500]), {kind: "unreachable", status: 500, at: 1000});
  eq(await ask("down"), {kind: "unreachable", status: null, at: 1000});
  const svc2 = fakeService(LINKED());
  await requestStatus({key: KEY, worldId: "w", fetchFn: svc2.fetchFn, baseUrl: "http://svc//"});
  eq(svc2.calls[0].url, "http://svc/module/status");
});

test("cache: an answer replaces the last one; a failed try keeps it; trusted for 3 days, then linked features turn off", () => {
  const t0 = 1_000_000;
  let c = applyResult(null, {kind: "linked", premium: {npc_builder: true}, worldChanged: true, at: t0}, KEY_HASH1);
  eq(c.answer, {linked: true, premium: {npc_builder: true, character_builder: false, item_builder: false}, worldChanged: true, reason: null});
  eq(c.checkedAt, t0);
  eq(effectiveLink(c, t0).linked, true);
  c = applyResult(c, {kind: "unreachable", status: null, at: t0 + DAY}, KEY_HASH1);
  eq(c.checkedAt, t0, "a failed try doesn't refresh the answer");
  eq(c.lastTry, {kind: "unreachable", status: null, at: t0 + DAY});
  eq(effectiveLink(c, t0 + 2 * DAY).linked, true, "2 days without an answer: still linked");
  eq(effectiveLink(c, t0 + LINK_TRUST_MS).linked, true, "exactly 3 days: still linked");
  const old = effectiveLink(c, t0 + LINK_TRUST_MS + 1);
  eq([old.linked, old.expired], [false, true], "past 3 days: not linked");
  eq(old.premium, ALL_OFF);
  c = applyResult(c, {kind: "linked", premium: {}, worldChanged: false, at: t0 + 4 * DAY}, KEY_HASH1);
  eq(effectiveLink(c, t0 + 4 * DAY).linked, true, "the service answers again: linked again");
  c = applyResult(c, {kind: "not_linked", reason: null, at: t0 + 5 * DAY}, KEY_HASH1);
  eq(effectiveLink(c, t0 + 5 * DAY).linked, false, "a 'not linked' answer counts at once");
  const other = applyResult(c, {kind: "unreachable", status: 503, at: t0 + 6 * DAY}, KEY2_HASH1);
  eq([other.tableKey, other.answer, other.checkedAt], [KEY2_HASH1, null, null], "another key never borrows this key's answer");
  eq(effectiveLink(null).linked, false);
});

test("the world record and the player's view: table key + last answer, the same 3-day rule, never the GM key", () => {
  const t0 = 5_000_000;
  const c = applyResult(null, {kind: "linked", premium: {item_builder: true}, worldChanged: false, at: t0}, KEY_HASH1);
  const rec = worldRecord(KEY_HASH1, c, t0);
  eq(rec, {tableKey: KEY_HASH1, linked: true, premium: {item_builder: true, character_builder: false, npc_builder: false}, checkedAt: t0});
  assert(!JSON.stringify(rec).includes("TGK-"));
  eq(effectiveWorldLink(rec, t0 + DAY).linked, true);
  eq(effectiveWorldLink(rec, t0 + LINK_TRUST_MS + 1).linked, false);
  eq(effectiveWorldLink({}, t0).linked, false);
  eq(worldRecord(KEY_HASH1, null), {tableKey: KEY_HASH1, linked: false, premium: ALL_OFF, checkedAt: null});
});

test("status words: not linked / linked / premium / can't reach (last answer) / too old / busy / moved from another world", () => {
  const words = (cache, now) => statusLines(cache, now, ms => `D${ms}`, f => f).lines.map(l => t(l.key, l.data));
  const state = (cache, now) => statusLines(cache, now).state;
  const t0 = 10_000;
  eq(state(null, t0), "checking");
  let c = applyResult(null, {kind: "unreachable", status: null, at: t0}, KEY_HASH1);
  eq(state(c, t0), "unreachable");
  eq(words(c, t0), [t("Link.State.NoAnswer"), t("Link.UnreachableNoAnswer")]);
  c = applyResult(c, {kind: "linked", premium: {}, worldChanged: false, at: t0}, KEY_HASH1);
  eq(words(c, t0), ["Linked to your Table Goblin campaign. No premium features yet."]);
  c = applyResult(c, {kind: "linked", premium: {character_builder: true, npc_builder: true}, worldChanged: true, at: t0 + 1}, KEY_HASH1);
  eq(state(c, t0 + 1), "premium");
  eq(words(c, t0 + 1), ["Linked. Premium features available: character_builder, npc_builder.",
    "This link moved here from another world. The other world is no longer linked."]);
  c = applyResult(c, {kind: "unreachable", status: 503, at: t0 + 2}, KEY_HASH1);
  eq(words(c, t0 + 2)[1], `Can't reach the Table Goblin service. Using the last answer, from D${t0 + 1}.`);
  eq(state(c, t0 + 1 + LINK_TRUST_MS + 1), "expired");
  eq(words(c, t0 + 1 + LINK_TRUST_MS + 1).slice(0, 2), [t("Link.State.Expired"), t("Link.UnreachableNoAnswer")]);
  c = applyResult(c, {kind: "busy", status: 429, at: t0 + 3}, KEY_HASH1);
  eq(words(c, t0 + 3)[1], t("Link.Busy"));
  c = applyResult(c, {kind: "not_linked", reason: null, at: t0 + 4}, KEY_HASH1);
  eq(state(c, t0 + 4), "not_linked");
  eq(words(c, t0 + 4), [t("Link.State.NotLinked")], "a not-linked answer drops the moved notice");
  for (const key of ["Link.State.None", "Link.State.NotLinked", "Link.State.Linked", "Link.State.Premium", "Link.Unreachable", "Link.Moved",
    "Link.Needs.Link", "Link.Needs.Premium", "Link.Privacy", "Link.KeyHint", "Link.Where", "Link.Intro"]) {
    assert(!/foundry/i.test(t(key)), `no "Foundry" in ${key}`);
    assert(t(key) !== `TGT.${key}`, `${key} has text`);
  }
});

test("needs: gating: linking is free, premium needs the flag, unknown needs are refused at registration", () => {
  const off = {linked: false, premium: ALL_OFF};
  const free = {linked: true, premium: ALL_OFF};
  const items = {linked: true, premium: {...ALL_OFF, item_builder: true}};
  eq(gateFor(null, off), null, "tools with no needs always work");
  eq(gateFor("link", off), {reason: "Link.Needs.Link"});
  eq(gateFor("link", free), null);
  eq(gateFor("item_builder", off), {reason: "Link.Needs.Link"}, "not linked: link first");
  eq(gateFor("item_builder", free), {reason: "Link.Needs.Premium"});
  eq(gateFor("item_builder", items), null);
  eq(gateFor("character_builder", items), {reason: "Link.Needs.Premium"});
  eq(t("Link.Needs.Premium"), "This is a premium feature and requires a subscription.", "the bot's PREMIUM_MESSAGE");
  let threw = false;
  try { registerTool({id: "x-bad", label: "x", icon: "x", needs: "everything"}); } catch { threw = true; }
  assert(threw, "unknown needs throws");
  eq(toolGate({id: "a"}, off), null);
  eq(toolGate({id: "b", needs: "npc_builder"}, items), {reason: "Link.Needs.Premium"});
});

test("needs: a locked tool's tab shows the reason, its button in the launcher is disabled with the reason", () => {
  const kept = orderedTools();
  const saved = {link: services.link, getConfig: services.getConfig, userRole: services.userRole, system: services.system};
  try {
    _resetRegistry();
    registerTool({id: "gm-screen", label: "GmScreen.Title", icon: "fa-solid fa-book", open: () => {}});
    registerTool({id: "x-items", label: "Link.Feature.item_builder", icon: "fa-solid fa-hammer", needs: "item_builder", open: () => {},
      renderTab: () => "<p class=\"x-real\">the builder</p>"});
    const tools = orderedTools("pf2e");
    let link = {linked: false, premium: ALL_OFF};
    let tabs = panelTabs(tools, t, link);
    eq(tabs.map(x => [x.id, x.locked ?? null]), [["general", null], ["access", null], ["gm-screen", null],
      ["x-items", "Link your Discord campaign to use this."]]);
    const vmOf = tbs => ({tabs: tbs, active: "x-items", config: services.getConfig(), tools, canSave: true, dataRows: [],
      siteIndex: null, system: "pf2e", systemTitle: "PF2e", storageKind: "memory", link: null,
      toolPanels: {"gm-screen": "", "x-items": tools[1].renderTab()}});
    const el = document.createElement("form");
    el.innerHTML = renderPanel(vmOf(tabs), t);
    const tab = el.querySelector('.tgt-tabs .item[data-tab="x-items"]');
    assert(tab.classList.contains("tgt-locked") && tab.getAttribute("aria-disabled") === "true");
    eq(tab.title, "Link your Discord campaign to use this.");
    const section = el.querySelector('section[data-tab="x-items"]');
    assert(!section.querySelector(".x-real"), "the tool's own tab is hidden while locked");
    assert(section.querySelector(".tgt-locked-reason").textContent.includes("Link your Discord campaign"));
    assert(section.querySelector('[data-action="tgTab"][data-tab="general"]'), "a way to the link");
    link = {linked: true, premium: ALL_OFF};
    eq(panelTabs(tools, t, link)[3].locked, "This is a premium feature and requires a subscription.");
    link = {linked: true, premium: {...ALL_OFF, item_builder: true}};
    tabs = panelTabs(tools, t, link);
    eq(tabs[3].locked, undefined);
    el.innerHTML = renderPanel(vmOf(tabs), t);
    assert(el.querySelector('section[data-tab="x-items"] .x-real'), "unlocked: the tool's tab");

    Object.assign(services, {system: "pf2e", userRole: () => 4, link: () => ({linked: false, premium: ALL_OFF})});
    const entries = quickEntries(4);
    eq(entries.find(e => e.id === "x-items").locked, "Link.Needs.Link");
    eq(entries.find(e => e.id === "gm-screen").locked, null);
    const box = document.createElement("div");
    box.innerHTML = renderLauncher(entries);
    const btn = box.querySelector('button[data-tool="x-items"]');
    assert(btn.disabled && !btn.dataset.action, "disabled, no action");
    assert(btn.textContent.includes("Link your Discord campaign to use this."));
  } finally {
    Object.assign(services, saved);
    _resetRegistry();
    for (const tool of kept) registerTool(tool);
  }
});

test("settings: the key and its answer are CLIENT settings, the table key a WORLD setting", () => {
  eq(W.settings.get(`${ID}.${LINK_KEYS_SETTING}`).scope, "client");
  eq(W.settings.get(`${ID}.${LINK_STATUS_SETTING}`).scope, "client");
  eq(W.settings.get(`${ID}.${TABLE_LINK_SETTING}`).scope, "world");
});

test("end to end: link, check at ready, 3-day fallback, moved notice, not linked, unlink; one key per world; players read the world", async () => {
  const savedDeps = {...linkDeps};
  const savedWorld = game.world;
  let clock = 50_000_000;
  const svc = fakeService(LINKED({character_builder: true, item_builder: true, npc_builder: true}));
  Object.assign(linkDeps, {fetchFn: svc.fetchFn, now: () => clock, baseUrl: "http://fake-service"});
  W.user.role = 4; W.user.isGM = true; W.permissions.SETTINGS_MODIFY = true;
  game.world = {id: "world-a"};
  try {
    eq(await linkOnReady(), null, "no key: nothing is sent");
    eq(svc.calls.length, 0);
    eq(currentLink().linked, false);

    eq(await saveKey("not a key"), {ok: false, reason: "Link.BadKey"});
    eq(svc.calls.length, 0);
    const out = await saveKey(KEY2_RAW);
    eq(out.ok, true);
    eq(game.settings.get(ID, LINK_KEYS_SETTING), {"world-a": "TGK-ABCDEFGHIJKLMNOPQRSTUVWX27"}, "the key, in this browser, for this world");
    const world = game.settings.get(ID, TABLE_LINK_SETTING);
    eq(world.tableKey, KEY2_HASH1, "the world gets the table key");
    eq([world.linked, world.checkedAt], [true, clock]);
    assert(!JSON.stringify(world).includes("TGK-"), "never the GM key in the world");
    eq(svc.calls.map(c => [c.url, c.body]), [["http://fake-service/module/status", {key: "TGK-ABCDEFGHIJKLMNOPQRSTUVWX27", world_id: "world-a"}]]);
    eq(currentLink().linked, true);
    eq(currentLink().premium.item_builder, true);

    eq(await checkLink(), null, `an automatic check under ${AUTO_CHECK_GAP_MS / 1000} s after the last is skipped`);
    eq(svc.calls.length, 1);
    const [a, b] = [checkLink({force: true}), checkLink({force: true})];
    eq(a, b, "one call at a time");
    await a;
    eq(svc.calls.length, 2);

    Object.assign(linkDeps, {fetchFn: fakeService("down").fetchFn});
    clock += 2 * DAY;
    eq((await checkLink()).kind, "unreachable");
    eq(currentLink().linked, true, "can't reach the service: the last answer (2 days old) still counts");
    clock += DAY + 1;
    eq((await checkLink()).kind, "unreachable");
    eq(currentLink().linked, false, "over 3 days: off");
    eq(game.settings.get(ID, TABLE_LINK_SETTING).premium.item_builder, false, "the world record follows");

    const moved = fakeService(LINKED({}, true));
    Object.assign(linkDeps, {fetchFn: moved.fetchFn});
    clock += AUTO_CHECK_GAP_MS;
    const notes = [];
    eq((await linkOnReady((lvl, key) => notes.push([lvl, key]))).worldChanged, true);
    eq(notes, [["info", "Link.Moved"]], "the GM is told plainly that the link moved here");
    eq(currentLink().linked, true);

    Object.assign(linkDeps, {fetchFn: fakeService([404, {linked: false}]).fetchFn});
    clock += AUTO_CHECK_GAP_MS;
    notes.length = 0;
    await linkOnReady((lvl, key) => notes.push([lvl, key]));
    eq(notes, [["warn", "Link.NotLinkedNotice"]]);
    eq(currentLink().linked, false);

    Object.assign(linkDeps, {fetchFn: fakeService(LINKED()).fetchFn});
    await saveKey(KEY);
    eq(currentLink().linked, true);
    game.world = {id: "world-b"};
    eq(clientKey(), "", "another world on the same server doesn't use world-a's key (it would take the link)");
    eq(await linkOnReady(), null);
    game.world = {id: "world-a"};

    W.user.role = 1; W.user.isGM = false; W.permissions.SETTINGS_MODIFY = false;
    eq((await saveKey(KEY)).reason, "Link.GmOnly");
    eq(await checkLink({force: true}), null, "players never ask for status");
    const keys = game.settings.get(ID, LINK_KEYS_SETTING);
    await game.settings.set(ID, LINK_KEYS_SETTING, {});               // a player's own browser has no key
    eq(currentLink().linked, true, "a player's browser reads the world record");
    await game.settings.set(ID, LINK_KEYS_SETTING, keys);

    W.user.role = 4; W.user.isGM = true; W.permissions.SETTINGS_MODIFY = true;
    await unlink();
    eq(game.settings.get(ID, LINK_KEYS_SETTING), {}, "the key is gone from this browser");
    eq(game.settings.get(ID, LINK_STATUS_SETTING), {});
    eq(game.settings.get(ID, TABLE_LINK_SETTING), {}, "the world's table key is cleared");
    eq(currentLink().linked, false);
  } finally {
    Object.assign(linkDeps, savedDeps);
    game.world = savedWorld;
    await game.settings.set(ID, LINK_KEYS_SETTING, {});
    await game.settings.set(ID, LINK_STATUS_SETTING, {});
    await game.settings.set(ID, TABLE_LINK_SETTING, {});
  }
});

test("the General tab: the link fieldset for a GM (paste, Link, Check now, Unlink) and the world's line for a player", async () => {
  const savedDeps = {...linkDeps};
  const savedWorld = game.world;
  const svc = fakeService(LINKED({character_builder: false, item_builder: true, npc_builder: false}));
  Object.assign(linkDeps, {fetchFn: svc.fetchFn, now: () => 90_000_000, baseUrl: "http://fake-service"});
  W.user.role = 4; W.user.isGM = true; W.permissions.SETTINGS_MODIFY = true;
  game.world = {id: "world-a"};
  W.notes.length = 0;
  try {
    const app = await W.api.open("settings");
    const fs = () => app.element.querySelector("fieldset.tgt-link");
    assert(fs(), "the link fieldset is on the General tab");
    eq(fs().closest("section").dataset.tab, "general");
    assert(fs().textContent.includes("Not linked. This browser has no link key."));
    assert(!fs().querySelector('[data-action="linkUnlink"]'), "no Unlink without a key");
    const input = fs().querySelector("[data-link-key]");
    eq([input.type, input.name], ["password", ""], "masked, and never part of the settings form");
    input.value = "bad";
    fs().querySelector('[data-action="linkSave"]').click();
    await wait(30);
    assert(W.notes.some(([lvl, m]) => lvl === "warn" && /isn't a link key/.test(m)), JSON.stringify(W.notes));
    fs().querySelector("[data-link-key]").value = KEY;
    fs().querySelector('[data-action="linkSave"]').click();
    await wait(60);
    eq(svc.calls.length, 1);
    assert(fs().textContent.includes("Linked. Premium features available: Item builder."), fs().textContent);
    assert(fs().textContent.includes("TGK-\u2022\u2022\u2022\u2022WXYZ"), "the masked key");
    assert(!app.element.innerHTML.includes(KEY), "the key itself is never rendered");
    assert(fs().querySelector('[data-action="linkUnlink"]'));
    fs().querySelector('[data-action="linkCheck"]').click();
    await wait(60);
    eq(svc.calls.length, 2, "Check now always asks");
    fs().querySelector('[data-action="linkUnlink"]').click();
    await wait(60);
    assert(fs().textContent.includes("Not linked. This browser has no link key."));
    eq(game.settings.get(ID, TABLE_LINK_SETTING), {});
    await app.close();

    await game.settings.set(ID, TABLE_LINK_SETTING, {tableKey: KEY_HASH1, linked: true, premium: ALL_OFF, checkedAt: 90_000_000});
    W.user.role = 1; W.user.isGM = false; W.permissions.SETTINGS_MODIFY = false;
    const values = W.values;
    values.set(`${ID}.config`, {schema: 1, access: {config: [1, 4]}});      // the GM let Players open the settings window
    const papp = await W.api.open("settings");
    const pfs = papp.element.querySelector("fieldset.tgt-link");
    assert(pfs.textContent.includes("This world is linked to a Table Goblin campaign."));
    assert(!pfs.querySelector("[data-link-key]"), "players get no key field");
    eq(svc.calls.length, 2, "a player's window sends nothing");
    await papp.close();
    values.set(`${ID}.config`, {});
  } finally {
    W.user.role = 4; W.user.isGM = true; W.permissions.SETTINGS_MODIFY = true;
    Object.assign(linkDeps, savedDeps);
    game.world = savedWorld;
    await game.settings.set(ID, LINK_KEYS_SETTING, {});
    await game.settings.set(ID, LINK_STATUS_SETTING, {});
    await game.settings.set(ID, TABLE_LINK_SETTING, {});
  }
});
