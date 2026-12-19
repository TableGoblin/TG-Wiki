// 0.7.0: the Creature tokens tab is a notice only -- the owner's text word for word, "the Table Goblin site" linked to
// https://tablegoblin.com (a new tab), and nothing else: no window, button, launcher entry, permissions row or token code.

import {TOKENS_TOOL, renderNotice} from "../scripts/apps/tokens-tab.mjs";
import {getTool} from "../scripts/settings/registry.mjs";
import {W} from "./main.test.mjs";
import {assert, eq, test} from "./runner.mjs";

const TEXT = "Looking for creature tokens? They've moved to a separate Table Goblin module so this module fits Foundry's listing guidelines. Grab it from the Table Goblin site!";

test("notice: the Creature tokens tab shows only the notice, with the site link", () => {
  eq(game.i18n.localize("TGT.Tokens.Moved"), TEXT);
  const div = document.createElement("div");
  div.innerHTML = renderNotice();
  eq(div.textContent, TEXT);
  const links = div.querySelectorAll("a");
  eq(links.length, 1);
  eq(links[0].textContent, "the Table Goblin site");
  eq(links[0].getAttribute("href"), "https://tablegoblin.com");
  eq(links[0].getAttribute("target"), "_blank");
  eq(div.querySelectorAll("img, button, input").length, 0);
  eq(TOKENS_TOOL.renderTab(), renderNotice());
});

test("notice: registered as a tab with no window; no button, launcher entry, api or hook", () => {
  const tool = getTool("creature-tokens");
  assert(tool && tool.notice && !tool.open, "a notice tab");
  assert(!("tgt-creature-tokens" in W.controls().tokens.tools), "no Token-controls button");
  assert(!W.api.tools().includes("creature-tokens"), "not in the api's tools");
  eq(W.api.tokens, undefined);
  eq(W.hooksFor("createToken").length, 0, "no token hook");
});
