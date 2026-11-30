// Crit / fumble cards -- what a chosen card's effect ops do to the actors, planned without touching Foundry (the harness tests it).
//
// The ops are the bot's own vocabulary (effect_ops / structured_effects), published per card id in the crit-cards dataset's `effects`:
//   condition {name, value, until|rounds|minutes}   prone   persistent {dice, type}   modifier {applies_to, value, bonus_type, ...}
//   speed_penalty {feet, ...}   no_reactions {...}   off_guard_to {rounds|minutes}   map_penalty {value}   drop_held {what}
//   save {type, dc: attacker|level|source, on: {degree: [ops]}}   damage {dice, type}   gm {text}   forced_move (map only)
// `who`: target (the attack's target) | attacker / self (the roller) | ally / source (never on attack cards).
//
// PF2e mapping (checked against the installed 8.6.0 system code):
//   a condition without a duration -> actor.increaseCondition / the condition's value raised (the higher value wins)
//   a condition with a duration    -> an Effect item whose GrantItem rule grants the condition (badge-value alteration for its value);
//                                     PF2e removes the granted condition with the effect when the effect expires or is deleted
//   modifier / speed / MAP          -> an Effect item with a FlatModifier rule
//   off-guard to the attacker only  -> an Effect on the ATTACKER with an EphemeralEffect rule (off-guard, predicate target:signature:<id>)
//   no reactions                    -> a reminder Effect (no rule: PF2e has no "can't react" mechanic to switch off)
//   persistent damage               -> the persistent-damage condition (system.persistent {formula, damageType, dc 15})
//   drop the weapon                 -> actor.changeCarryType(item, {carryType: "dropped"})
//   a save                          -> the actor's own save roll vs the DC, then that degree's ops
//   damage / gm / forced movement   -> stated for the GM, not applied
// Durations: PF2e measures an effect on the turn of its context.origin actor (start.initiative = that combatant's initiative), so
// the "clock" creature of each `until` is set as the effect's origin.

import {MODULE_ID} from "../constants.mjs";

export const LEVEL_DCS = [14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36, 38, 39, 40, 42, 44, 46, 48, 50];

export function levelDC(level) {
  const l = Math.round(Number(level) || 0);
  if (l < 0) return 13;
  return LEVEL_DCS[Math.min(l, LEVEL_DCS.length - 1)];
}

const SELECTORS = {
  "ac": "ac", "attack": "attack", "damage": "damage", "perception": "perception", "saving-throw": "saving-throw",
  "saving-throw:reflex": "reflex", "saving-throw:fortitude": "fortitude", "saving-throw:will": "will",
};
export const DEGREE_BY_INDEX = ["critical_failure", "failure", "success", "critical_success"];
const OFF_GUARD_SELECTORS = ["strike-attack-roll", "spell-attack-roll", "strike-damage", "attack-spell-damage"];

/** "attacker" | "target" -- the actor an op acts on (`self` is the roller). Null for who-values attack cards never use. */
export function roleOf(who) {
  const w = who || "target";
  if (w === "target") return "target";
  if (w === "attacker" || w === "self") return "attacker";
  return null;
}

function cap(s) {
  return String(s).replace(/(^|[-\s])([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

/** A condition's display name: "frightened" + 2 -> "Frightened 2". */
export function conditionLabel(slug, value) {
  return `${cap(slug)}${value ? ` ${value}` : ""}`;
}

/**
 * The PF2e duration for an op: {value, unit, expiry, clock: "attacker"|"target"} or null (no duration: until removed).
 * position(role) -> "current" | "later" | "earlier" | null: where the clock creature's turn is against the turn now.
 */
export function durationFor(op, subjectRole, position = () => null) {
  if (op.minutes) return {value: 1, unit: "minutes", expiry: "turn-start", clock: "attacker"};
  if (op.rounds) return {value: Number(op.rounds), unit: "rounds", expiry: "turn-start", clock: "attacker"};
  const until = op.until;
  if (!until) return null;
  let clock = subjectRole;
  let base = until;
  for (const [prefix, role] of [["target_", "target"], ["attacker_", "attacker"], ["self_", "attacker"]]) {
    if (until.startsWith(prefix)) { clock = role; base = until.slice(prefix.length); }
  }
  const pos = position(clock);
  const thisRound = pos === "later" ? 0 : 1;          // the clock's next turn is still to come this round -> 0 rounds
  if (base === "turn_end") return {value: pos === "current" || pos === "later" ? 0 : 1, unit: "rounds", expiry: "turn-end", clock};
  if (base === "next_turn_start") return {value: pos === "current" ? 1 : thisRound, unit: "rounds", expiry: "turn-start", clock};
  if (base === "next_turn_end") return {value: pos === "current" ? 1 : thisRound, unit: "rounds", expiry: "turn-end", clock};
  return null;
}

/** "until the end of its next turn" etc., for the applied line. */
export function durationWords(op) {
  if (op.minutes) return "for 1 minute";
  if (op.rounds) return `for ${op.rounds} round${op.rounds === 1 ? "" : "s"}`;
  const u = String(op.until || "");
  const whose = u.startsWith("attacker_") || u.startsWith("self_") ? "the attacker's" : u.startsWith("target_") ? "the target's" : "its";
  const base = u.replace(/^(target|attacker|self)_/, "");
  return {turn_end: `until the end of ${whose} turn`, next_turn_start: `until the start of ${whose} next turn`,
    next_turn_end: `until the end of ${whose} next turn`}[base] ?? "";
}

/**
 * One PF2e Effect item's source data. clockUuid = the actor whose turns measure it (null: no duration).
 */
export function effectSource({name, description, rules = [], duration, clockUuid, level = 1, card, slug}) {
  return {
    type: "effect",
    name,
    img: `modules/${MODULE_ID}/assets/table-goblin.png`,
    system: {
      slug,
      description: {value: description ?? ""},
      level: {value: Math.max(0, Math.round(Number(level) || 0))},
      duration: duration
        ? {value: duration.value, unit: duration.unit, expiry: duration.expiry, sustained: false}
        : {value: -1, unit: "unlimited", expiry: null, sustained: false},
      tokenIcon: {show: true},
      rules,
      context: clockUuid ? {origin: {actor: clockUuid, token: null, item: null, spellcasting: null, rollOptions: []}, target: null, roll: null}
        : null,
    },
    flags: {[MODULE_ID]: {card}},
  };
}

/**
 * Plan the ops. ctx: {card: {id, title}, deck, attacker: {uuid, name, level, signature}, target: {uuid, name} | null,
 * damageType, position(role), conditionUuid(slug)}. Returns {actions, stated}: actions = [{role, type, ..., line}] for the executor;
 * stated = lines the GM handles.
 */
export function planOps(ops, ctx) {
  const actions = [];
  const stated = [];
  const title = ctx.card?.title ?? "card";
  const who = role => (role === "target" ? ctx.target : ctx.attacker);
  const nameOf = role => who(role)?.name ?? (role === "target" ? "the target" : "the attacker");
  const effectName = detail => `${title} (${detail})`;
  let n = 0;
  const slug = () => `tg-card-${ctx.card?.id ?? "x"}-${++n}`;
  const clockUuid = d => (d ? who(d.clock)?.uuid ?? ctx.attacker?.uuid ?? null : null);

  for (const op of ops ?? []) {
    const role = roleOf(op.who);
    if (!role) { stated.push(`${op.op}: not on an attack card (GM)`); continue; }
    if (!who(role)?.uuid) {
      stated.push(`${describeOp(op, ctx)} -- no ${role === "target" ? "target was set" : "attacker found"}; apply it by hand`);
      continue;
    }
    const target = nameOf(role);
    switch (op.op) {
      case "condition":
      case "prone": {
        const name = op.op === "prone" ? "prone" : op.name;
        const value = op.op === "prone" ? null : op.value ?? null;
        const d = durationFor(op, role, ctx.position);
        const label = conditionLabel(name, value);
        if (!d) { actions.push({role, type: "condition", slug: name, value, line: `${label} on ${target}`}); break; }
        const uuid = ctx.conditionUuid?.(name);
        if (!uuid) { actions.push({role, type: "condition", slug: name, value, line: `${label} on ${target} (GM: it lasts ${durationWords(op)}; remove it then)`}); break; }
        const rule = {key: "GrantItem", uuid};
        if (value) rule.alterations = [{itemType: "condition", mode: "override", property: "badge-value", value}];
        actions.push({role, type: "effect", slug: name, value, line: `${label} on ${target} ${durationWords(op)}`,
          source: effectSource({name: effectName(label), rules: [rule], duration: d, clockUuid: clockUuid(d), level: ctx.attacker?.level,
            card: ctx.card?.id, slug: slug(), description: `<p>${label} ${durationWords(op)}.</p>`})});
        break;
      }
      case "persistent":
        actions.push({role, type: "persistent", formula: op.dice, damageType: op.type, line: `${op.dice} persistent ${op.type} damage on ${target}`});
        break;
      case "modifier": {
        const selector = SELECTORS[op.applies_to];
        const d = durationFor(op, role, ctx.position);
        const words = `${op.value >= 0 ? "+" : "−"}${Math.abs(op.value)} ${op.bonus_type || "status"} ${op.value >= 0 ? "bonus" : "penalty"} to ${String(op.applies_to).replace("saving-throw:", "").replace("saving-throw", "saves")}`;
        if (!selector) { stated.push(`${words} on ${target}`); break; }
        actions.push({role, type: "effect", line: `${words} on ${target} ${durationWords(op)}`.trim(),
          source: effectSource({name: effectName(words), duration: d, clockUuid: clockUuid(d), level: ctx.attacker?.level, card: ctx.card?.id,
            slug: slug(), rules: [{key: "FlatModifier", selector, type: op.bonus_type || "status", value: Number(op.value)}],
            description: `<p>${words} ${durationWords(op)}.</p>`})});
        break;
      }
      case "speed_penalty": {
        const d = durationFor(op, role, ctx.position);
        const words = `−${op.feet}-foot penalty to Speeds`;
        actions.push({role, type: "effect", line: `${words} on ${target} ${durationWords(op)}`.trim(),
          source: effectSource({name: effectName(words), duration: d, clockUuid: clockUuid(d), level: ctx.attacker?.level, card: ctx.card?.id,
            slug: slug(), rules: [{key: "FlatModifier", selector: "all-speeds", type: "untyped", value: -Number(op.feet)}],
            description: `<p>${words} ${durationWords(op)}.</p>`})});
        break;
      }
      case "map_penalty": {
        const d = {value: 0, unit: "rounds", expiry: "turn-end", clock: "attacker"};
        const words = `−${op.value} to further attack rolls this turn`;
        actions.push({role, type: "effect", line: `${words} for ${target}`,
          source: effectSource({name: effectName(words), duration: d, clockUuid: clockUuid(d), level: ctx.attacker?.level, card: ctx.card?.id,
            slug: slug(), rules: [{key: "FlatModifier", selector: "attack", type: "untyped", value: -Number(op.value)}],
            description: `<p>${words}.</p>`})});
        break;
      }
      case "no_reactions": {
        const d = durationFor(op, role, ctx.position);
        const words = "can't use reactions";
        actions.push({role, type: "effect", line: `${target} ${words} ${durationWords(op)} (a reminder effect)`.trim(),
          source: effectSource({name: effectName(words), duration: d, clockUuid: clockUuid(d), level: ctx.attacker?.level, card: ctx.card?.id,
            slug: slug(), rules: [], description: `<p>This creature can't use reactions ${durationWords(op)}.</p>`})});
        break;
      }
      case "off_guard_to": {
        const sig = ctx.target?.signature;
        const offGuard = ctx.conditionUuid?.("off-guard");
        const d = durationFor({rounds: op.rounds, minutes: op.minutes, until: op.until}, "attacker", ctx.position)
          ?? {value: 1, unit: "rounds", expiry: "turn-end", clock: "attacker"};
        const words = `${nameOf("target")} is off-guard to ${nameOf("attacker")}'s attacks`;
        if (role !== "target" || !sig || !offGuard || !ctx.attacker?.uuid) { stated.push(`${words} ${durationWords(op)}`.trim()); break; }
        actions.push({role: "attacker", type: "effect", line: `${words} ${durationWords(op) || "until the end of the attacker's next turn"}`,
          source: effectSource({name: effectName(`${nameOf("target")} off-guard to you`), duration: d, clockUuid: ctx.attacker.uuid,
            level: ctx.attacker?.level, card: ctx.card?.id, slug: slug(), description: `<p>${words}.</p>`,
            rules: [{key: "EphemeralEffect", affects: "target", selectors: OFF_GUARD_SELECTORS, uuid: offGuard,
              predicate: [`target:signature:${sig}`]}]})});
        break;
      }
      case "drop_held":
        actions.push({role, type: "drop", line: `${target} drops the weapon used`});
        break;
      case "save":
        actions.push({role, type: "save", save: op.type, basis: op.dc ?? "level", on: op.on ?? {},
          line: `${target} rolls a ${op.type} save`});
        break;
      default:
        stated.push(describeOp(op, ctx));
    }
  }
  return {actions, stated};
}

/** A short description of an op the module doesn't apply. */
export function describeOp(op, ctx = {}) {
  const role = roleOf(op.who);
  const name = (role === "target" ? ctx.target?.name : ctx.attacker?.name) ?? (role === "target" ? "the target" : "the attacker");
  switch (op.op) {
    case "damage": {
      const type = op.type === "same" || !op.type ? ctx.damageType || "untyped" : op.type;
      return `${name} takes ${op.dice ?? `${op.weapon_die} weapon damage die`} ${type} damage (GM: roll and apply)`;
    }
    case "gm": return `GM: ${op.text ?? ""}`.trim();
    case "forced_move": return `${name} is moved ${op.feet} feet (GM)`;
    case "condition": return `${conditionLabel(op.name, op.value)} on ${name}`;
    default: return `${op.op} on ${name}`;
  }
}

/** The DC for a card's save: "attacker" = the roller's best class / spell DC (else its level DC); "level" / "source" = the level DC. */
export function saveDC(basis, {level, classDCs = []} = {}) {
  if (typeof basis === "number") return basis;
  const lv = levelDC(level);
  if (basis === "attacker") {
    const best = Math.max(0, ...classDCs.filter(x => Number.isFinite(x)));
    return best >= 10 ? best : lv;
  }
  return lv;
}
