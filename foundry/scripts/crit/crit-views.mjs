// Crit / fumble cards -- the chat markup: the posted card (everyone sees it by default) and the private picker. Pure string views.

import {MODULE_ID} from "../constants.mjs";
import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";
import {PICK_SECONDS, bodyText, damageKey} from "./crit-rules.mjs";

/**
 * The conditions a card's text names, linked the way the system's own chat cards do: "@UUID[<the condition's compendium entry>]{Clumsy 1}"
 * (Foundry enriches chat content, so these render as condition links with their tooltips). `uuidOf(slug)` gives the installed system's
 * entry (null: left as plain text). Works on already-escaped text. Attitudes and senses words (hidden, observed, friendly ...) are left
 * alone: on a card they are ordinary words.
 */
export const LINKED_CONDITIONS = Object.freeze(["blinded", "clumsy", "concealed", "confused", "controlled", "dazzled", "deafened",
  "doomed", "drained", "dying", "encumbered", "enfeebled", "fascinated", "fatigued", "fleeing", "frightened", "grabbed", "immobilized",
  "invisible", "off-guard", "paralyzed", "petrified", "prone", "quickened", "restrained", "sickened", "slowed", "stunned", "stupefied",
  "unconscious", "wounded"]);
const LINK_RE = new RegExp(String.raw`\b(${LINKED_CONDITIONS.join("|")})(\s+\d+)?\b`, "gi");

const VALUED = new Set(["clumsy", "doomed", "drained", "dying", "enfeebled", "frightened", "sickened", "slowed", "stunned", "stupefied",
  "wounded"]);

export function linkConditions(text, uuidOf) {
  if (!uuidOf) return text;
  return String(text).replace(LINK_RE, (whole, name, num) => {
    const uuid = uuidOf(name.toLowerCase());
    if (!uuid) return whole;
    const slug = name.toLowerCase();
    const valued = VALUED.has(slug) && num;
    const label = slug.replace(/(^|-)([a-z])/g, (m, a, b) => a + b.toUpperCase()) + (valued ? ` ${num.trim()}` : "");
    return `@UUID[${uuid}]{${label}}${num && !valued ? num : ""}`;
  });
}

/** "(picked by Mara)" / "(picked by the GM)" / "(chosen at random -- no pick in 30 s)" / "(drawn for Mara)". */
export function howWords(how, who) {
  const key = {picked: "Crit.How.Picked", gm: "Crit.How.Gm", random: "Crit.How.Random"}[how] ?? "Crit.How.Auto";
  return t(key, {name: who ?? "", seconds: PICK_SECONDS});
}

function head(title) {
  return `<header class="tgt-card-head"><img src="modules/${MODULE_ID}/assets/table-goblin.png" alt="" width="24" height="24">`
    + `<h3>${esc(title)}</h3></header>`;
}

/**
 * The chosen card. card = a dataset row; rule = effectiveRule(card, degree); who = the roller's name; attack = "Mara: Longsword".
 * The damage sentence tells the GM what to do with the damage: this version never changes a damage roll itself.
 */
export function cardHTML({card, rule, how, who, attack = "", gmNote = "Crit.GmNote", uuidOf = null, dragHTML = ""}) {
  const deckLabel = t(card[1] === "fumble" ? "Crit.FumbleCard" : "Crit.CritCard");
  return `<div class="tgt-card tgt-crit-card tgt-crit-${esc(card[1])}" data-tgt-kind="crit-card" data-card="${esc(card[0])}">`
    + head(`${deckLabel}: ${card[4]}`)
    + `<div class="tgt-card-body">`
    + `<p class="tgt-crit-how">${esc(howWords(how, who))}${attack ? ` &middot; ${esc(attack)}` : ""}</p>`
    + `<p class="tgt-crit-flavor"><em>${esc(card[5])}</em></p>`
    + `<p class="tgt-crit-damage"><strong>${esc(t(damageKey(rule)))}</strong></p>`
    + `<p class="tgt-crit-text">${linkConditions(esc(bodyText(card, rule)), uuidOf)}</p>`
    + dragHTML
    + `<p class="tgt-crit-gm">${esc(t(gmNote))}</p>`
    + `</div></div>`;
}

/** The private picker: each offered card with a Pick button; the countdown line; the status once resolved. */
export function pickerHTML({cards, rules, who, attack = "", status = "pending", chosen = null, how = null, uuidOf = null}) {
  const rows = cards.map((card, i) => {
    const picked = status === "done" && i === chosen;
    return `<li class="tgt-crit-option${picked ? " tgt-picked" : ""}">`
      + `<p><strong>${esc(card[4])}</strong> <span class="tgt-crit-words">(${esc(t(damageKey(rules[i])))})</span></p>`
      + `<p>${linkConditions(esc(bodyText(card, rules[i])), uuidOf)}</p>`
      + (status === "pending"
        ? `<button type="button" data-tgt-pick="${i}"><i class="fa-solid fa-hand-pointer" inert></i> ${esc(t("Crit.Pick"))}</button>`
        : "")
      + `</li>`;
  }).join("");
  const line = status === "pending"
    ? t("Crit.PickPrompt", {name: who ?? "", seconds: PICK_SECONDS})
    : t("Crit.PickDone", {title: cards[chosen]?.[4] ?? "?", how: howWords(how, who)});
  return `<div class="tgt-card tgt-crit-picker" data-tgt-kind="crit-pick">`
    + head(t(cards[0]?.[1] === "fumble" ? "Crit.PickFumbleTitle" : "Crit.PickTitle"))
    + `<div class="tgt-card-body"><p class="tgt-crit-how">${esc(line)}${attack ? ` &middot; ${esc(attack)}` : ""}</p>`
    + `<ol class="tgt-crit-options">${rows}</ol></div></div>`;
}

/** The manual "Draw a card" button added under a qualifying attack message (roles the Permissions tab allows). */
export function drawButtonHTML(deck) {
  return `<div class="tgt-crit-draw"><button type="button" data-tgt-crit-draw="${esc(deck)}">`
    + `<img src="modules/${MODULE_ID}/assets/table-goblin.png" alt="" width="16" height="16"> `
    + `${esc(t(deck === "fumble" ? "Crit.DrawFumble" : "Crit.DrawCrit"))}</button></div>`;
}
