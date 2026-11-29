// Crit / fumble cards -- the pure rules (no Foundry globals, so the browser harness tests them on plain objects).
//
// What a PF2e / SF2e attack chat message carries (read from the installed system's own roll code, CheckPF2e.roll):
//   flags.<system>.context.type          "attack-roll" (a Strike) | "spell-attack-roll"
//   flags.<system>.context.outcome       "criticalSuccess" | "success" | "failure" | "criticalFailure" (null without a target DC)
//   flags.<system>.context.unadjustedOutcome  the degree before adjustments
//   flags.<system>.context.contextualOptions.postRoll  includes "check:total:natural:<n>" (the kept d20)
//   flags.<system>.context.options       the roll options: "item:damage:type:<type>" (weapon, NPC attack, attack spell),
//                                         "item:ranged" / "item:melee", "item:trait:<trait>"
//   flags.<system>.context.isReroll      a Hero Point / reroll message
//   flags.<system>.origin.uuid           the item that attacked
//   message.rolls[0].dice[0].results     the d20 (active, not discarded) -- a fallback for the natural number
// The bot's rules (crit_card_flow.py) are mirrored: should_draw, deck_for, effective_rule and the call-out wording.

export const TOOL_ID = "crit-cards";
export const PICK_SECONDS = 30;
export const RULES = Object.freeze(["off", "nat", "all"]);
export const GENRES = Object.freeze(["auto", "fantasy", "scifi"]);
export const POST_MODES = Object.freeze(["public", "roller", "gm"]);
export const APPLY_MODES = Object.freeze(["auto", "confirm", "off"]);

export const DEFAULTS = Object.freeze({
  enabled: false,          // owner 2026-11-29: optional automations are off by default, toggled on this tab
  players: "nat",          // a player character's attacks: off | nat (natural 20, natural-1 fumbles) | all (every crit / fumble)
  creatures: "off",        // everything else (NPCs, hazards' attacks)
  draws: 1,                // cards offered (1-3); with 2-3 the roller picks, 30 s, then random
  genre: "auto",           // auto = the world's system (pf2e fantasy, sf2e sci-fi); universal cards always count
  post: "public",          // the chosen card: public (owner) | roller (roller + GMs) | gm (GMs only)
  apply: "auto",           // owner 2026-11-29: apply the card's conditions (auto | confirm = after the GM's yes | off = stated only)
  manual: true,            // a "Draw a card" button on qualifying attack messages for roles the Permissions tab allows
});

/** A clean crit-cards config (unknown values back to the defaults). */
export function normalizeCritConfig(c) {
  const src = c && typeof c === "object" ? c : {};
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const draws = Math.round(Number(src.draws));
  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULTS.enabled,
    players: pick(src.players, RULES, DEFAULTS.players),
    creatures: pick(src.creatures, RULES, DEFAULTS.creatures),
    draws: draws >= 1 && draws <= 3 ? draws : DEFAULTS.draws,
    genre: pick(src.genre, GENRES, DEFAULTS.genre),
    post: pick(src.post, POST_MODES, DEFAULTS.post),
    apply: pick(src.apply, APPLY_MODES, DEFAULTS.apply),
    manual: typeof src.manual === "boolean" ? src.manual : DEFAULTS.manual,
  };
}

const DEGREES = {criticalSuccess: "critical success", success: "success", failure: "failure", criticalFailure: "critical failure"};

/** The system's flag scope on a message: the world's own system id first, then pf2e / sf2e. */
export function systemFlags(message, systemId) {
  const f = message?.flags ?? {};
  return f[systemId] ?? f.pf2e ?? f.sf2e ?? null;
}

function naturalOf(message, ctx) {
  for (const o of ctx?.contextualOptions?.postRoll ?? []) {
    const m = /^check:total:natural:(\d+)$/.exec(o);
    if (m) return Number(m[1]);
  }
  const die = message?.rolls?.[0]?.dice?.[0];
  const r = die?.results?.find(x => x.active !== false && !x.discarded);
  return r ? Number(r.result) : null;
}

/**
 * An attack roll message -> what the card draw needs, or null when it isn't a Strike / spell attack roll.
 * {kind: "strike"|"spell", degree: "critical success"|...|null, natural, types: [damage types], traits: [item traits], mode:
 *  "melee"|"ranged"|"spell", itemUuid, isReroll, title}
 */
export function readAttack(message, systemId = "pf2e") {
  const flags = systemFlags(message, systemId);
  const ctx = flags?.context;
  if (!ctx || !["attack-roll", "spell-attack-roll"].includes(ctx.type)) return null;
  const options = Array.isArray(ctx.options) ? ctx.options : [];
  const types = [];
  const traits = [];
  for (const o of options) {
    let m = /^item:damage:type:([a-z-]+)$/.exec(o);
    if (m && !types.includes(m[1])) types.push(m[1]);
    m = /^item:trait:([a-z0-9-]+)$/.exec(o);
    if (m && !traits.includes(m[1])) traits.push(m[1]);
  }
  const spell = ctx.type === "spell-attack-roll";
  const ranged = options.includes("item:ranged");
  return {
    kind: spell ? "spell" : "strike",
    degree: DEGREES[ctx.outcome] ?? null,
    natural: naturalOf(message, ctx),
    types,
    traits,
    mode: spell ? "spell" : ranged ? "ranged" : "melee",
    itemUuid: flags?.origin?.uuid ?? null,
    originUuid: ctx.origin?.actor ?? null,       // the roller (context.origin {actor, token} uuids)
    targetUuid: ctx.target?.actor ?? null,       // the attack's target (context.target {actor, token} uuids)
    isReroll: !!ctx.isReroll,
  };
}

/** Which deck a roll could draw from (the bot's deck_for): crit for a critical success or ANY natural 20, fumble for a critical failure. */
export function deckFor(natural, degree) {
  if (Number(natural) === 20 || degree === "critical success") return "crit";
  if (degree === "critical failure") return "fumble";
  if (degree === null && Number(natural) === 1) return "fumble";      // no target: a natural 1 is the only fumble sign
  return null;
}

/**
 * The bot's should_draw (owner Q66: a natural 20 always draws a crit card under nat and all, even when it only turns a miss into a
 * hit, and even when it is still a miss). A fumble needs a critical failure (nat: with a natural 1). No target (degree null): only the
 * natural 20 / natural 1 draws, under either rule.
 */
export function shouldDraw(rule, natural, degree, deck) {
  if (!["nat", "all"].includes(rule)) return false;
  const nat = Number(natural) || 0;
  if (deck === "crit") return nat === 20 || (rule === "all" && degree === "critical success");
  if (deck === "fumble") {
    if (degree === null) return nat === 1;
    return degree === "critical failure" && (rule === "all" || nat === 1);
  }
  return false;
}

/** The card's damage rule id from its damage words (card row index 10). */
const WORDS_RULE = {
  "Critical damage as rolled": "normal_crit",
  "Normal damage instead of double, for a stronger effect": "normal_hit",
  "Critical damage plus one more damage die": "bonus_die",
  "A miss as usual": "fumble_standard",
};

export function cardRule(card) {
  return WORDS_RULE[card?.[10]] ?? (card?.[1] === "fumble" ? "fumble_standard" : "normal_crit");
}

/**
 * The bot's effective_rule: a critical success uses the card's rule; a natural 20 that only hits never doubles ("as_rolled", but a
 * bonus_die card still adds its die); a natural 20 that is still a miss deals no damage ("no_damage", owner ruling: the card's other
 * effects apply). No target: "unknown" (the GM judges). A fumble is a miss as usual.
 */
export function effectiveRule(card, degree) {
  if (card?.[1] === "fumble") return "fumble_standard";
  if (degree === null || degree === undefined) return "unknown";
  if (degree === "critical success") return cardRule(card);
  if (degree === "success") return cardRule(card) === "bonus_die" ? "bonus_die" : "as_rolled";
  return "no_damage";
}

export const NH_PREFIX = "Normal damage instead of double. ";
export const BD_PREFIX = "One more damage die of the attack's type. ";

/** The damage sentence the GM applies by hand (this version never changes a damage roll). Keys under TGT.Crit.Damage. */
export function damageKey(rule) {
  return {
    normal_crit: "Crit.Damage.Crit",
    normal_hit: "Crit.Damage.NormalHit",
    bonus_die: "Crit.Damage.BonusDie",
    as_rolled: "Crit.Damage.AsRolled",
    no_damage: "Crit.Damage.NoDamage",
    unknown: "Crit.Damage.Unknown",
    fumble_standard: "Crit.Damage.Fumble",
  }[rule] ?? "Crit.Damage.Crit";
}

/** The card's own text, minus the damage prefix the damage sentence already says (as the bot's call-out does). */
export function bodyText(card, rule) {
  const text = String(card?.[6] ?? "");
  if (card?.[1] !== "crit" || rule === "normal_crit") return text;
  for (const p of [NH_PREFIX, BD_PREFIX]) if (text.startsWith(p)) return text.slice(p.length);
  return text;
}

/** The world system's card genre: auto -> pf2e fantasy, sf2e sci-fi. */
export function genreFor(system, setting = "auto") {
  if (setting === "fantasy" || setting === "scifi") return setting;
  return system === "sf2e" ? "scifi" : "fantasy";
}

/** The rule for this roller: a character with a player owner follows "players", everything else "creatures". */
export function ruleFor(cfg, isPlayer) {
  return isPlayer ? cfg.players : cfg.creatures;
}

/**
 * Draw for one roll. data = the crit-cards dataset's `data`; lib = TGCritDraw; info = readAttack(); level = the roller's level.
 * Returns {deck, cards: [rows], repeats, opts} (cards cut to `count`).
 */
export function drawFor(lib, data, {deck, info, level, system, genre = "auto", count = 1, shown = {}, rng}) {
  const known = new Set(data.types ?? []);
  const types = (info.types ?? []).filter(x => known.has(x));
  const opts = {
    deck,
    mode: info.mode,
    genre: genreFor(system, genre),
    tier: lib.tierOf(data, level),
    types,                 // none known (a typeless attack) -> only the universal "any" pool, as on the bot
    traits: info.traits ?? [],
  };
  const out = lib.draw(data, opts, shown, rng);
  const n = Math.max(1, Math.min(3, Number(count) || 1));
  return {deck, cards: out.cards.slice(0, n), repeats: out.repeats, fits: out.fits, opts};
}

/** One of `n` at random (the 30-second timeout's pick). */
export function randomIndex(n, rng = Math.random) {
  return Math.min(n - 1, Math.floor(rng() * n));
}
