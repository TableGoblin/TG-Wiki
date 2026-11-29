// The GM Screen's pure model and markup: which sections and subsections show (the site's rules: the dataset's four defaults ticked,
// every subsection ticked, a subsection row only where a section has more than one titled subsection), the filter, the counts, and
// the HTML. No Foundry globals: the browser harness renders it with the real data.
//
// View state (per user, per system): {sections: {key: bool}, subs: {"<section>--<sub>": bool}, open: {"group:<slug>"|"section:<key>": bool}}

import {esc, plainText} from "../util/html.mjs";

export function emptyState() {
  return {sections: {}, subs: {}, open: {}};
}

export function cleanState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const pick = o => (o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, !!v])) : {});
  return {sections: pick(s.sections), subs: pick(s.subs), open: pick(s.open)};
}

export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function subKey(section, sub) {
  return `${section.key}--${sub.key}`;
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function sectionOn(state, dataset, key) {
  return has(state.sections, key) ? state.sections[key] : (dataset.defaults ?? []).includes(key);
}

export function subOn(state, key) {
  return has(state.subs, key) ? state.subs[key] : true;
}

export function isOpen(state, foldKey) {
  return has(state.open, foldKey) ? state.open[foldKey] : true;
}

/** The titled subsections that get a checkbox (only when there are two or more, as on the site). */
export function tickableSubs(section) {
  const titled = section.subsections.filter(x => x.title);
  return titled.length > 1 ? titled : [];
}

export function setSection(state, key, on) {
  state.sections[key] = !!on;
  return state;
}

export function setSub(state, key, on) {
  state.subs[key] = !!on;
  return state;
}

/** Show all / Hide all: every section of the dataset. */
export function setAll(state, dataset, on) {
  for (const s of dataset.sections) state.sections[s.key] = !!on;
  return state;
}

/** Defaults: the dataset's default sections ticked, every subsection ticked (the site's first-visit view). */
export function resetDefaults(state) {
  state.sections = {};
  state.subs = {};
  return state;
}

export function groupCounts(state, dataset) {
  return dataset.groups.map(group => {
    const secs = dataset.sections.filter(s => s.group === group);
    return {group, shown: secs.filter(s => sectionOn(state, dataset, s.key)).length, total: secs.length};
  });
}

/** [{key, section, sub, text}] -- each subsection's searchable text (section title + subsection title + body). Build once. */
export function searchIndex(dataset) {
  const rows = [];
  for (const section of dataset.sections) {
    for (const sub of section.subsections) {
      rows.push({key: subKey(section, sub), section: section.key,
        text: plainText(`${section.title} ${sub.title} ${sub.html}`)});
    }
  }
  return rows;
}

export function queryTerms(query) {
  return plainText(query).split(" ").filter(Boolean);
}

/**
 * What shows. No query: the ticks. A query: every subsection (ticked or not) whose text holds all the terms, and the sections
 * holding one -- the search covers the whole screen, so a GM finds a rule they haven't ticked.
 * @returns {{sections: Object<string, boolean>, subs: Object<string, boolean>, matches: number|null}}
 */
export function visibility(state, dataset, query = "", index = null) {
  const terms = queryTerms(query);
  const sections = {};
  const subs = {};
  if (!terms.length) {
    for (const s of dataset.sections) {
      sections[s.key] = sectionOn(state, dataset, s.key);
      const tickable = new Set(tickableSubs(s).map(x => x.key));
      for (const x of s.subsections) subs[subKey(s, x)] = !tickable.has(x.key) || subOn(state, subKey(s, x));
    }
    return {sections, subs, matches: null};
  }
  const rows = index ?? searchIndex(dataset);
  let matches = 0;
  for (const s of dataset.sections) sections[s.key] = false;
  for (const row of rows) {
    const hit = terms.every(term => row.text.includes(term));
    subs[row.key] = hit;
    if (hit) {
      sections[row.section] = true;
      matches++;
    }
  }
  return {sections, subs, matches};
}

/** The section blocks' markup (the picker and toolbar are separate). `html` is already sanitized by the caller. */
export function renderSections(dataset, state, {t, sanitize = x => x, canPost = false} = {}) {
  return dataset.sections.map(s => {
    const tick = tickableSubs(s);
    const subRow = tick.length
      ? `<div class="tgt-gs-subs">${tick.map(x => {
        const k = subKey(s, x);
        return `<label><input type="checkbox" data-sub="${esc(k)}"${subOn(state, k) ? " checked" : ""}>${esc(x.title)}</label>`;
      }).join("")}</div>`
      : "";
    const body = s.subsections.map(x => {
      const k = subKey(s, x);
      const post = canPost
        ? `<button type="button" class="tgt-gs-post" data-action="postSub" data-sub="${esc(k)}" title="${esc(t("GmScreen.PostHint"))}">`
          + `<i class="fa-solid fa-comment-dots" inert></i> ${esc(t("GmScreen.Post"))}</button>`
        : "";
      const head = x.title || post ? `<div class="tgt-gs-subhead">${x.title ? `<h3>${esc(x.title)}</h3>` : "<span></span>"}${post}</div>` : "";
      return `<div class="tgt-gs-sub" data-sub-block="${esc(k)}">${head}${sanitize(x.html, k)}</div>`;
    }).join("");
    const src = s.source ? `<div class="tgt-gs-src">${esc(s.group)} &middot; ${esc(s.source)}</div>` : "";
    const fold = `section:${s.key}`;
    return `<details class="tgt-gs-section" data-section-block="${esc(s.key)}" data-fold="${esc(fold)}"${isOpen(state, fold) ? " open" : ""}>`
      + `<summary><h2>${esc(s.title)}</h2></summary>${src}${subRow}${body}</details>`;
  }).join("");
}

/** The checkbox picker: one foldable group per dataset group, a grid of section ticks, "N of M shown". */
export function renderPicker(dataset, state, {t}) {
  const counts = Object.fromEntries(groupCounts(state, dataset).map(c => [c.group, c]));
  return dataset.groups.map(group => {
    const fold = `group:${slug(group)}`;
    const boxes = dataset.sections.filter(s => s.group === group).map(s =>
      `<label><input type="checkbox" data-section="${esc(s.key)}"${sectionOn(state, dataset, s.key) ? " checked" : ""}>${esc(s.title)}</label>`).join("");
    const c = counts[group];
    return `<details class="tgt-gs-group" data-group="${esc(group)}" data-fold="${esc(fold)}"${isOpen(state, fold) ? " open" : ""}>`
      + `<summary>${esc(group)} <span class="tgt-gs-count">${esc(t("GmScreen.Count", {shown: c.shown, total: c.total}))}</span></summary>`
      + `<div class="tgt-gs-grid">${boxes}</div></details>`;
  }).join("");
}

/** A chat card / journal page body for one subsection (or a whole section when `subKeyWanted` is null). */
export function cardHTML(dataset, sectionKey, subKeyWanted, {sanitize = x => x, state = null} = {}) {
  const s = dataset.sections.find(x => x.key === sectionKey);
  if (!s) return null;
  const tickable = new Set(tickableSubs(s).map(x => x.key));
  const subs = s.subsections.filter(x => (subKeyWanted ? subKey(s, x) === subKeyWanted
    : !state || !tickable.has(x.key) || subOn(state, subKey(s, x))));
  const title = subKeyWanted && subs[0]?.title ? `${s.title}: ${subs[0].title}` : s.title;
  const body = subs.map(x => (!subKeyWanted && x.title ? `<h3>${esc(x.title)}</h3>` : "") + sanitize(x.html)).join("");
  const src = s.source ? `<p class="tgt-card-src">${esc(s.source)}</p>` : "";
  return {title, html: body, source: src};
}

export function findSub(dataset, key) {
  for (const s of dataset.sections) for (const x of s.subsections) if (subKey(s, x) === key) return {section: s, sub: x};
  return null;
}
