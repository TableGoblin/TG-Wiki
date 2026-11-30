// Monster parts for a creature the site's data doesn't list (an older creature, a homebrew one): Table Goblin's Salvage rule worked
// out from the creature's own traits, level, rarity, Strikes, abilities and resistances -- the same rule the Discord bot and the
// Monster Parts page use, so a listed creature computed here gives exactly its listed row (the browser tests check that).
//
// The rule's tables (trait groups, the Strike-name parts, covering words, construct materials, Starfinder's machine pieces, the DC
// table) come from the dataset's `rules` section, published from the bot's own rule; this file is only the rule's steps. A dataset
// whose rules version this file doesn't know gives nothing (the GM's note says the creature isn't listed) rather than a wrong answer.
// Pure: no Foundry globals.

export const RULES_VERSIONS = Object.freeze([1]);

const low = values => [...(values ?? [])].map(v => String(v ?? "").trim()).filter(Boolean).map(v => v.toLowerCase().replace(/ /g, "-"));
const words = text => new Set(String(text ?? "").toLowerCase().match(/[a-z]+/g) ?? []);
const meet = (set, list) => list.some(x => set.has(x));
const src = doc => doc?._source ?? doc ?? {};

/** The rules section of a salvage dataset, when this module can follow it; else null. */
export function usableRules(ds) {
  const r = (ds?.data ?? ds)?.rules;
  return r && typeof r === "object" && RULES_VERSIONS.includes(r.version) ? r : null;
}

/** "Manticore 2" -> "Manticore", "Elite Manticore" -> "Manticore", "Goblin Warrior (BB)" -> "Goblin Warrior". */
export function baseName(name) {
  let s = String(name ?? "").trim();
  s = s.replace(/\s*\([^)]*\)/g, "").replace(/\s+\d+$/, "").replace(/^(elite|weak)\s+/i, "");
  return s.replace(/\s+/g, " ").trim() || "Creature";
}

// ---------------------------------------------------------------------------------------------------- the creature's facts

const DAMAGE = /^(\d+)d(\d+)([+-]\d+)?$/;

/** The damage rolls of a Strike, main damage first (the first with no category), the rest in order. */
function orderedRolls(sys) {
  const rolls = Object.values(sys?.damageRolls ?? {}).filter(r => r && typeof r === "object");
  const i = Math.max(0, rolls.findIndex(r => !String(r.category ?? "")));
  return rolls.length ? [rolls[i], ...rolls.slice(0, i), ...rolls.slice(i + 1)] : [];
}

/** The slug of a name, as the system makes one ("Giant Centipede Venom" -> "giant-centipede-venom"). */
function slugOf(name) {
  return String(name ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ").trim().replace(/[\s-]+/g, "-");
}

/** An ability whose text is an affliction with a DC (stages and a saving throw). */
function isAffliction(desc) {
  const plain = String(desc ?? "").replace(/<[^>]+>/g, " ");
  if (!plain.toLowerCase().includes("stage 1")) return false;
  return /@Check\[[^\]]*\b(fortitude|reflex|will)\b[^\]]*\bdc:\s*[1-9]/i.test(desc)
    || /Saving Throw\s+DC\s*[1-9]\d*\s+(Fortitude|Reflex|Will)/i.test(plain.replace(/\s+/g, " "));
}

/** A resistance list as one line ("physical 10 (except adamantine)"), the way the rule reads it. */
function resistanceText(list) {
  const name = x => (typeof x === "string" ? x : x?.type ?? x?.label ?? x?.definition ?? "");
  return (Array.isArray(list) ? list : []).filter(e => e && typeof e === "object").map(e => {
    let piece = String(e.type ?? "").replace(/-/g, " ");
    if (e.value) piece += ` ${e.value}`;
    const ex = (e.exceptions ?? []).map(name).filter(Boolean);
    if (ex.length) piece += ` (except ${ex.map(x => String(x).replace(/-/g, " ")).join(", ")})`;
    const dbl = (e.doubleVs ?? []).filter(x => typeof x === "string");
    if (dbl.length) piece += ` (double vs. ${dbl.map(x => x.replace(/-/g, " ")).join(", ")})`;
    return piece;
  }).join(", ");
}

/**
 * The facts the rule reads, from a PF2e / SF2e actor (its stored data when it has it, so a stat block reads as printed): {system,
 * name, base, level, rarity, traits, size, strikes: [{name, traits, damage_type, afflictions}], abilities: [{name}], resistances}.
 * opts.name: the name the parts carry (default the actor's); opts.level: its level (default the actor's).
 */
export function salvageFacts(actor, system = "pf2e", {name = null, level = null} = {}) {
  const sys = src(actor).system ?? actor?.system ?? {};
  const items = [...(actor?.items ?? src(actor).items ?? [])];
  const own = new Set();
  for (const it of items) {
    const s = src(it);
    if (s.type !== "action") continue;
    if (isAffliction(s.system?.description?.value)) own.add(s.system?.slug || slugOf(s.name));
  }
  const strikes = [];
  const abilities = [];
  for (const it of items) {
    const s = src(it);
    const is = s.system ?? {};
    if (s.type === "melee") {
      const rolls = orderedRolls(is);
      const effects = Array.isArray(is.attackEffects?.value) ? is.attackEffects.value : [];
      const all = rolls;
      // a Strike counts when its main damage is dice (2d6+4), when its only damage is persistent, or when it has no damage, only effects
      const noMain = all.length && all.every(r => String(r.category ?? "")) && all.some(r => String(r.category ?? "") === "persistent");
      let type = null;
      let kept = false;
      if (noMain) {
        const sorted = [...all].sort((a, b) => (String(a.category ?? "") !== "persistent") - (String(b.category ?? "") !== "persistent"));
        type = String(sorted[0].damageType ?? "") || null;
        kept = true;
      } else if (rolls.length) {
        type = rolls[0].damageType ?? null;
        kept = DAMAGE.test(String(rolls[0].damage ?? ""));
      } else if (effects.length) {
        kept = true;
      }
      if (!kept) continue;
      strikes.push({
        name: String(s.name ?? "Strike"),
        traits: low((is.traits?.value ?? []).filter(t => !String(t).startsWith("reach-"))),
        damage_type: String(type ?? "").toLowerCase(),
        afflictions: effects.filter(e => own.has(e)),
      });
    } else if (s.type === "action") {
      abilities.push({name: String(s.name ?? "")});
    }
  }
  const lvl = level ?? Number(actor?.level ?? sys.details?.level?.value ?? 0);
  const shown = name ?? actor?.name ?? "Creature";
  return {
    system: system === "sf2e" ? "sf2e" : "pf2e",
    name: String(shown),
    base: baseName(shown),
    level: Math.trunc(Number(lvl) || 0),
    rarity: String(sys.traits?.rarity ?? "common").trim().toLowerCase() || "common",
    traits: low(sys.traits?.value),
    size: String(sys.traits?.size?.value ?? ""),
    strikes,
    abilities,
    resistances: resistanceText(sys.attributes?.resistances).toLowerCase().slice(0, 300),
  };
}

// ---------------------------------------------------------------------------------------------------- the rule's steps

const has = (f, ...traits) => traits.flat().some(t => f.traits.includes(t));
const nameWords = f => new Set([...words(f.base), ...f.traits]);

function strikePart(strike, table) {
  const w = words(strike.name);
  for (const [keys, part] of table) {
    if (keys.some(k => w.has(k))) return part === "Spike" && w.has("tail") ? "Tail Spike" : part;
  }
  return w.has("tail") && strike.damage_type === "piercing" ? "Tail Spike" : null;
}

function strikeList(f, table) {
  const out = [];
  for (const s of f.strikes) {
    const p = strikePart(s, table);
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

function covering(R, f) {
  if (!has(f, R.covered) || f.traits.includes("incorporeal")) return null;
  const w = nameWords(f);
  if (has(f, "dragon") || meet(w, R.scaled)) return "Scales";
  if (meet(w, R.feathered) || (f.strikes.some(s => words(s.name).has("beak")) && !has(f, "aquatic", "amphibious") && !meet(w, R.softBodied))) {
    return "Feathers";
  }
  if (meet(w, R.shelled) || f.strikes.some(s => meet(words(s.name), ["pincer", "pincers", "mandible", "mandibles"]))) return "Carapace";
  if (meet(w, R.furred)) return "Pelt";
  return "Hide";
}

function hasVenom(f) {
  if (f.strikes.some(s => s.afflictions.length || s.traits.includes("poison"))) return true;
  return f.abilities.some(a => meet(words(a.name), ["venom", "poison", "toxin"]));
}

function glands(f) {
  const out = [];
  if (hasVenom(f)) out.push("Venom Gland");
  const names = f.abilities.map(a => a.name).join(" ").toLowerCase();
  if (/\bbreath\b/.test(names)) out.push("Breath Gland");
  if (/\bweb\b/.test(names) || f.strikes.some(s => words(s.name).has("web"))) out.push("Silk Gland");
  if (/\bink\b/.test(names)) out.push("Ink Sac");
  return out;
}

/** "wood", "flesh" or "" (metal) for a construct; "" for anything else. */
export function constructMaterial(R, f) {
  if (!has(f, "construct")) return "";
  const w = words(f.base);
  if (has(f, R.woodTraits) || meet(w, R.woodNames)) return "wood";
  if (!has(f, "clockwork") && [...w].some(x => R.fleshStems.some(stem => x.includes(stem)))) return "flesh";
  return "";
}

function constructFlavor(R, f) {
  if (!has(f, "construct")) return "";
  const nw = words(f.base);
  const resist = words(f.resistances);
  for (const [element, word, synonyms] of R.elementFlavor) {
    if (f.traits.includes(element) || resist.has(element)) return meet(nw, synonyms) ? "" : word;
  }
  return "";
}

/** What a part's word joins: the creature's base name, or for a construct a "{} of the ..." pattern. */
export function partBase(R, f) {
  if (!has(f, "construct")) return f.base;
  const flavor = constructFlavor(R, f);
  return `{} of the ${flavor ? `${flavor} ` : ""}${f.base}`;
}

const isMachine = (S, f) => has(f, "construct", "robot") || (has(f, "tech") && !has(f, S.livingTypes));
const isAugmented = (S, f) => has(f, "tech") && !isMachine(S, f);

function sf2eWords(R, f, out, corporeal) {
  const S = R.sf2e;
  if (corporeal) {
    out.crafting = [...(out.crafting ?? []), ...strikeList(f, S.strikeParts)];
    out.survival = [...(out.survival ?? []), ...strikeList(f, S.softStrikeParts)];
  }
  const tech = has(f, S.techTraits);
  const guns = corporeal && tech && f.strikes.some(s => meet(words(s.name), S.gunWords));
  if (isMachine(S, f) && tech) {
    out.survival = (out.survival ?? []).filter(p => p !== "Bone" && p !== "Meat");
    out.medicine = (out.medicine ?? []).filter(p => p !== "Blood" && p !== "Ichor");
    if (corporeal) {
      out.crafting = [...(out.crafting ?? []), ...(guns ? [S.weaponPart] : []), ...S.machinePieces];
      out.computers = [...S.machineData];
    } else {
      out.computers = [...S.digitalData];
    }
  } else if (isAugmented(S, f)) {
    out.crafting = [...(out.crafting ?? []), ...(corporeal ? [S.augmentPart] : []), ...(guns ? [S.weaponPart] : [])];
    out.computers = ["Circuitry"];
  }
  if (corporeal && has(f, "cosmic") && !isMachine(S, f) && !has(f, "undead", "elemental", "ooze")) {
    out.survival = [...(out.survival ?? []), S.cosmicPart];
  }
}

/** The skills in the rule's order: Starfinder puts Computers first. */
export function skillOrder(R, f) {
  const base = ["crafting", "medicine", "nature", "survival", "arcana", "occultism", "religion"];
  return f.system === "sf2e" && R.sf2e ? ["computers", ...base] : base;
}

/** {skill: [part word, ...]} for every skill that yields something, in the rule's skill order. Empty for a humanoid or giant. */
export function partWordsBySkill(R, f) {
  if (R.never.some(t => f.traits.includes(t))) return {};
  const sf2e = f.system === "sf2e" && !!R.sf2e;
  const S = R.sf2e ?? {};
  const corporeal = !f.traits.includes("incorporeal");
  const out = {};
  const hard = corporeal ? strikeList(f, R.strikeParts) : [];
  const material = constructMaterial(R, f);
  const pieces = R.materialPieces?.[material] ?? {};
  const crafting = [...hard];
  if (has(f, "construct") && !(sf2e && isMachine(S, f) && !material && has(f, S.techTraits))) {
    crafting.push(...(pieces.crafting ?? R.constructPieces));
  }
  out.crafting = crafting;
  const medicine = [];
  if (corporeal && !has(f, "construct")) {
    if (!has(f, R.bloodless)) medicine.push(has(f, R.ichor) ? "Ichor" : "Blood");
    else if (has(f, R.ichor) && !has(f, "undead")) medicine.push("Ichor");
    medicine.push(...glands(f));
    if (has(f, "plant")) medicine.push("Sap");
    if (has(f, "fungus")) medicine.push("Spores");
    if (has(f, "ooze")) medicine.push("Secretion");
  }
  if (corporeal) medicine.push(...(pieces.medicine ?? []));
  out.medicine = medicine;
  let survival = [];
  if (corporeal) {
    const cover = covering(R, f);
    if (cover) survival.push(cover);
    if (!has(f, R.boneless) && !meet(nameWords(f), R.softBodied)) survival.push("Bone");
    if (has(f, R.meat)) survival.push("Meat");
    survival.push(...strikeList(f, R.softStrikeParts));
    if (has(f, "plant")) survival.push("Fibers");
    if (has(f, "fungus")) survival.push("Cap");
    if (has(f, "construct") || has(f, "undead")) survival = survival.filter(p => p !== "Meat");
    survival.push(...(pieces.survival ?? []));
  }
  out.survival = survival;
  if (has(f, R.natureTraits)) {
    const nature = [];
    if (corporeal) {
      const cover = covering(R, f);
      if (cover) nature.push(cover);
      nature.push(...hard);
    }
    if (has(f, "plant")) nature.push("Heartwood", "Sap");
    if (has(f, "fungus")) nature.push("Spores", "Cap");
    if (has(f, "fey")) nature.push("Fey Dust", "Lock of Hair");
    if (has(f, "elemental")) nature.push("Essence");
    out.nature = nature;
  }
  if (corporeal && pieces.nature?.length) out.nature = [...(out.nature ?? []), ...pieces.nature];
  if (has(f, "construct") && !(sf2e && has(f, S.techTraits))) out.arcana = ["Core"];
  if (has(f, "elemental")) out.arcana = [...(out.arcana ?? []), "Essence"];
  if (has(f, "dragon") && corporeal) out.arcana = [...(out.arcana ?? []), "Heart"];
  const occult = [];
  const religion = [];
  if (has(f, "spirit") || !corporeal) occult.push("Ectoplasmic Residue");
  if (has(f, "ooze")) occult.push("Residue");
  if (has(f, "aberration") && corporeal) occult.push("Eye");
  for (const [trait, residue] of R.planarResidue) if (has(f, trait)) occult.push(residue);
  if (has(f, "undead")) religion.push(corporeal ? "Grave Dust" : "Ectoplasmic Residue");
  if (has(f, "spirit") && !has(f, "undead")) religion.push("Spirit Essence");
  if (!corporeal && !religion.length) religion.push("Ectoplasmic Residue");
  if (has(f, "fiend", "celestial", "monitor")) religion.push("Essence");
  if (occult.length) out.occultism = occult;
  if (religion.length) out.religion = religion;
  if (sf2e) sf2eWords(R, f, out, corporeal);
  const result = {};
  for (const skill of skillOrder(R, f)) {
    if (!out[skill]?.length) continue;
    const seen = [];
    for (const p of out[skill]) if (p && !seen.includes(p)) seen.push(p);
    result[skill] = seen.slice(0, R.maxParts ?? 5);
  }
  return result;
}

/** The salvage DC: the DC by level, the rarity step, a fitting Lore's easier step ("indirect" / "direct"). */
export function salvageDC(R, level, rarity = "common", lore = null) {
  const d = R.dc;
  const lvl = Math.max(d.minLevel, Math.min(d.minLevel + d.levels.length - 1, Math.trunc(Number(level) || 0)));
  const offsets = d.offsets[String(rarity ?? "common").toLowerCase()] ?? d.offsets.common;
  return d.levels[lvl - d.minLevel] + offsets[lore === "direct" ? 2 : lore === "indirect" ? 1 : 0];
}

/**
 * The creature worked out by the rule: {base, dc, loreIndirect, loreDirect, bySkill: {skill: [word]}} -- the same facts a dataset row
 * carries. null without usable rules.
 */
export function computeCreature(R, f) {
  if (!R) return null;
  return {
    base: partBase(R, f),
    dc: salvageDC(R, f.level, f.rarity),
    loreIndirect: salvageDC(R, f.level, f.rarity, "indirect"),
    loreDirect: salvageDC(R, f.level, f.rarity, "direct"),
    bySkill: partWordsBySkill(R, f),
  };
}
