// The GM Screen's model and markup against the real bundled data, and parity with the site page (docs/gm-screen.html: 56 section
// ticks, 138 subsection ticks, 183 subsection blocks, the four default sections).

import * as M from "../scripts/apps/gm-screen-model.mjs";
import {sanitizeHTML, plainText} from "../scripts/util/html.mjs";
import {t} from "../scripts/util/i18n.mjs";
import {installFoundry} from "./foundry-stub.mjs";
import {assert, eq, test} from "./runner.mjs";

const stage = document.createElement("div");
stage.hidden = true;
document.body.append(stage);
installFoundry({stage});
const {renderGmScreen, applyVisibility, journalPages} = await import("../scripts/apps/gm-screen.mjs");

const load = async name => (await fetch(new URL(`../data/snapshot/${name}.json`, import.meta.url))).json();
const pf2e = await load("gm-screen-pf2e");
const sf2e = await load("gm-screen-sf2e");

function dom(html) {
  const el = document.createElement("div");
  el.innerHTML = html;
  return el;
}

test("parity with the site page: 56 sections, 138 subsection ticks, 183 parts, the same four defaults", () => {
  const el = dom(renderGmScreen(pf2e, M.emptyState()));
  eq(el.querySelectorAll("input[data-section]").length, 56);
  eq(el.querySelectorAll("input[data-sub]").length, 138);
  eq(el.querySelectorAll("[data-sub-block]").length, 183);
  eq(el.querySelectorAll("details.tgt-gs-group").length, 3);
  eq([...el.querySelectorAll("input[data-section]:checked")].map(b => b.dataset.section).sort(),
    ["conditions", "dc-adjustments", "dcs-by-level", "simple-dcs"]);
  eq(el.querySelectorAll("input[data-sub]:not(:checked)").length, 0, "every subsection ticked at first");
});

test("first view shows exactly the four default sections", () => {
  const el = dom(renderGmScreen(pf2e, M.emptyState()));
  applyVisibility(el, pf2e, M.emptyState(), "", null, t);
  eq([...el.querySelectorAll("[data-section-block]:not(.tgt-hidden)")].map(s => s.dataset.sectionBlock).sort(),
    ["conditions", "dc-adjustments", "dcs-by-level", "simple-dcs"]);
  eq(el.querySelector('details[data-group="Running the Game"] .tgt-gs-count').textContent, "3 of 16 shown");
});

test("ticks: section on/off, a subsection off hides only that part", () => {
  const s = M.emptyState();
  M.setSection(s, "bonuses-and-penalties", true);
  M.setSub(s, "bonuses-and-penalties--item-bonuses", false);
  M.setSection(s, "conditions", false);
  const v = M.visibility(s, pf2e);
  assert(v.sections["bonuses-and-penalties"] && !v.sections.conditions);
  assert(!v.subs["bonuses-and-penalties--item-bonuses"] && v.subs["bonuses-and-penalties--bonuses"]);
});

test("an untitled part (no tick on the site) always shows", () => {
  const s = M.emptyState();
  M.setSub(s, "attitudes--overview", false);                    // no checkbox exists for it; a stray value must not hide it
  eq(M.visibility(s, pf2e).subs["attitudes--overview"], true);
});

test("Show all / Hide all / Defaults", () => {
  const s = M.emptyState();
  M.setAll(s, pf2e, true);
  eq(Object.values(M.visibility(s, pf2e).sections).filter(Boolean).length, 56);
  M.setAll(s, pf2e, false);
  eq(Object.values(M.visibility(s, pf2e).sections).filter(Boolean).length, 0);
  M.setSub(s, "falling--falling-objects", false);
  M.resetDefaults(s);
  eq(Object.values(M.visibility(s, pf2e).sections).filter(Boolean).length, 4);
  eq(s.subs, {});
});

test("search covers the whole screen, ticked or not; all terms must match", () => {
  const index = M.searchIndex(pf2e);
  const s = M.emptyState();                                      // only the defaults ticked
  const v = M.visibility(s, pf2e, "Falling objects", index);
  assert(v.sections.falling, "an unticked section is found");
  assert(v.subs["falling--falling-objects"]);
  assert(!v.sections.conditions);
  assert(v.matches >= 1);
  const none = M.visibility(s, pf2e, "frightened zzqqxx", index);
  eq(none.matches, 0);
  eq(Object.values(none.sections).filter(Boolean).length, 0);
  const cond = M.visibility(s, pf2e, "FRIGHTENED", index);
  assert(cond.sections.conditions, "case-insensitive");
});

test("search through the DOM: matches open, the count shows, clearing restores the ticks", () => {
  const s = M.emptyState();
  const el = dom(renderGmScreen(pf2e, s));
  const index = M.searchIndex(pf2e);
  applyVisibility(el, pf2e, s, "hexploration", index, t);
  assert(!el.querySelector('[data-section-block="hexploration"]').classList.contains("tgt-hidden"));
  assert(/matching parts/.test(el.querySelector(".tgt-gs-matches").textContent));
  applyVisibility(el, pf2e, s, "", index, t);
  assert(el.querySelector('[data-section-block="hexploration"]').classList.contains("tgt-hidden"));
  eq(el.querySelector(".tgt-gs-matches").textContent, "");
});

test("Starfinder world: the SF2e screen with its own sections", () => {
  const el = dom(renderGmScreen(sf2e, M.emptyState()));
  eq(el.querySelectorAll("input[data-section]").length, 53);
  assert(el.querySelector('input[data-section="hacking"]'), "Hacking is an SF2e section");
  assert(/ORC License/.test(sf2e.credit), "the dataset's own credit (D3189's neutral wording)");
  eq(el.querySelector(".tgt-footer .tgt-credit").textContent, sf2e.credit);
});

test("folds: groups and sections remember open/closed; the picker too", () => {
  const s = M.emptyState();
  s.open["section:conditions"] = false;
  s.open["group:running-the-game"] = false;
  s.open.picker = false;
  const el = dom(renderGmScreen(pf2e, s));
  assert(!el.querySelector('[data-section-block="conditions"]').open);
  assert(!el.querySelector('details[data-group="Running the Game"]').open);
  assert(!el.querySelector("details.tgt-gs-picker").open);
  assert(el.querySelector('[data-section-block="falling"]').open);
});

test("Post buttons per part; the Save as journal button only for GMs/Assistant GMs", () => {
  const gm = dom(renderGmScreen(pf2e, M.emptyState(), {canPost: true, canJournal: true}));
  eq(gm.querySelectorAll('[data-action="postSub"]').length, 183);
  assert(gm.querySelector('[data-action="saveJournal"]'));
  const player = dom(renderGmScreen(pf2e, M.emptyState(), {canPost: true, canJournal: false}));
  assert(!player.querySelector('[data-action="saveJournal"]'));
});

test("journal pages: one per ticked section, its ticked parts, the credit on each", () => {
  const s = M.emptyState();
  M.setSection(s, "bonuses-and-penalties", true);
  M.setSub(s, "bonuses-and-penalties--item-bonuses", false);
  const pages = journalPages(pf2e, s, sanitizeHTML);
  eq(pages.length, 5);
  const bp = pages.find(p => p.name === "Bonuses and Penalties");
  assert(bp.html.includes("Circumstance bonuses") && !bp.html.includes("<h3>Item bonuses</h3>"));
  assert(pages.every(p => p.html.includes("ORC License")));
});

test("a chat card for one part carries the section and part title", () => {
  const card = M.cardHTML(pf2e, "bonuses-and-penalties", "bonuses-and-penalties--proficiency-bonus", {sanitize: sanitizeHTML});
  eq(card.title, "Bonuses and Penalties: Proficiency bonus");
  assert(card.html.includes("<table>"));
  assert(card.source.includes("Player Core"));
});

test("the sanitizer strips scripts, handlers, styles and javascript: links; keeps tables", () => {
  const out = sanitizeHTML('<p onclick="x()" style="color:red">a<script>alert(1)</script></p><a href="javascript:alert(1)">b</a>'
    + '<a href="https://tablegoblin.com">c</a><iframe src="https://e.test"></iframe><table><tr><td>1</td></tr></table><svg><script>1</script></svg>');
  assert(!/script|onclick|style=|javascript:|iframe|svg/i.test(out), out);
  assert(out.includes('<a href="https://tablegoblin.com" target="_blank" rel="noopener noreferrer">c</a>'), out);
  assert(out.includes("<td>1</td>"));
});

test("the real data survives the sanitizer unchanged in text", () => {
  for (const s of pf2e.sections) {
    for (const x of s.subsections) {
      if (plainText(sanitizeHTML(x.html)) !== plainText(x.html)) throw new Error(`${s.key}--${x.key} lost text`);
    }
  }
});

test("no official-name leak is added by the module: titles come from the dataset only", () => {
  const el = dom(renderGmScreen(pf2e, M.emptyState()));
  const titles = [...el.querySelectorAll(".tgt-gs-section h2")].map(h => h.textContent);
  eq(titles, pf2e.sections.map(s => s.title));
});
