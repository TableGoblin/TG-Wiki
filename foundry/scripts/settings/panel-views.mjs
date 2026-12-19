// Markup of the one "Table Goblin" settings window: a tab bar (General, Permissions, then each built tool in TOOL_TABS order) and one
// panel per tab. Pure: (view model, t) -> HTML string; the harness renders it with the real strings.

import {ROLE_LIST, ROLES} from "../constants.mjs";
import {esc} from "../util/html.mjs";

/** Flat {name: value} of a form's named controls (checkboxes -> boolean). Works on any HTMLFormElement. */
export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === "checkbox") out[el.name] = el.checked;
    else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

/** The tabs: [{id, label, icon}] -- general and permissions first, then the tools (already ordered and system-filtered). */
export function panelTabs(tools, t) {
  return [
    {id: "general", label: t("Settings.Tabs.General"), icon: "fa-solid fa-gear"},
    {id: "access", label: t("Settings.Tabs.Access"), icon: "fa-solid fa-user-lock"},
    ...tools.map(tool => ({id: tool.id, label: t(tool.label), icon: tool.icon})),
  ];
}

const SOURCE_KEYS = {site: "Settings.Data.FromSite", saved: "Settings.Data.FromSaved", bundled: "Settings.Data.FromBundled"};

export function renderGeneral(vm, t) {
  const rows = vm.dataRows.length
    ? vm.dataRows.map(r => `<tr><td>${esc(r.name)}</td><td><code>${esc(r.revision ?? "-")}</code></td>`
      + `<td>${esc(r.source ? t(SOURCE_KEYS[r.source] ?? r.source) : t("Settings.Data.NotLoaded"))}</td><td>${esc(r.date ?? "-")}</td></tr>`).join("")
    : `<tr><td colspan="4">${esc(t("Settings.Data.None"))}</td></tr>`;
  const host = vm.apiHost ?? "tablegoblin.com";
  const siteLine = vm.siteIndex
    ? t("Settings.Data.SiteOk", {host, date: vm.siteIndex.generated ?? "?", count: Object.keys(vm.siteIndex.datasets ?? {}).length})
    : t("Settings.Data.SiteDown", {host});
  return `<p class="tgt-lede">${esc(t("Settings.General.Intro"))}</p>`
    + `<p class="tgt-system">${vm.system ? esc(t("Settings.General.System", {system: vm.systemTitle})) : esc(t("Settings.General.NoSystem"))}</p>`
    + `<fieldset><legend>${esc(t("Settings.Data.Legend"))}</legend>`
    + `<p class="tgt-hint">${esc(siteLine)} ${esc(t("Settings.Data.Privacy"))}</p>`
    + `<table class="tgt-table"><thead><tr><th>${esc(t("Settings.Data.Dataset"))}</th><th>${esc(t("Settings.Data.Revision"))}</th>`
    + `<th>${esc(t("Settings.Data.Source"))}</th><th>${esc(t("Settings.Data.Date"))}</th></tr></thead><tbody>${rows}</tbody></table>`
    + `<p class="tgt-hint">${esc(t("Settings.Data.Storage", {kind: vm.storageKind}))}</p>`
    + `<div class="tgt-buttons"><button type="button" data-action="refreshData"><i class="fa-solid fa-rotate" inert></i> ${esc(t("Settings.Data.Check"))}</button>`
    + `<button type="button" data-action="clearData"><i class="fa-solid fa-trash" inert></i> ${esc(t("Settings.Data.Clear"))}</button></div>`
    + `</fieldset>`
    + `<fieldset><legend>${esc(t("Settings.Quick.Legend"))}</legend>`
    + `<p class="tgt-hint">${esc(t("Settings.Quick.Controls"))}</p>`
    + `<label class="tgt-check"><input type="checkbox" name="general.hotbarMacro"${vm.config.general.hotbarMacro !== false ? " checked" : ""}${vm.canSave ? "" : " disabled"}> ${esc(t("Settings.Quick.Hotbar"))}</label>`
    + `<p class="hint">${esc(t("Settings.Quick.HotbarHint"))}</p>`
    + `</fieldset>`
    + `<fieldset><legend>${esc(t("Settings.Developer.Legend"))}</legend>`
    + `<label class="tgt-check"><input type="checkbox" name="general.developer"${vm.config.general.developer ? " checked" : ""}${vm.canSave ? "" : " disabled"}> ${esc(t("Settings.Developer.Enable"))}</label>`
    + `<div class="form-group tgt-dev${vm.config.general.developer ? "" : " tgt-hidden"}"><label>${esc(t("Settings.Developer.ApiBase"))}</label>`
    + `<input type="url" name="general.apiBase" value="${esc(vm.config.general.apiBase)}"${vm.canSave ? "" : " disabled"}>`
    + `<p class="hint">${esc(t("Settings.Developer.ApiBaseHint"))}</p></div>`
    + `</fieldset>`;
}

export function renderAccess(vm, t) {
  const rows = [{key: "config", label: t("Settings.Access.Config")}, ...vm.tools.filter(tool => !tool.notice).map(tool => ({key: tool.id, label: t(tool.label)}))];
  const head = ROLE_LIST.map(r => `<th>${esc(t(`Settings.Roles.${r.key}`))}</th>`).join("");
  const body = rows.map(row => {
    const allowed = vm.config.access[row.key] ?? [ROLES.GAMEMASTER];
    const cells = ROLE_LIST.map(r => {
      const gm = r.role === ROLES.GAMEMASTER;
      const on = gm || allowed.includes(r.role);
      return `<td><input type="checkbox" name="access.${esc(row.key)}.${r.role}"${on ? " checked" : ""}`
        + `${gm || !vm.canSave ? " disabled" : ""} aria-label="${esc(row.label)}: ${esc(t(`Settings.Roles.${r.key}`))}"></td>`;
    }).join("");
    return `<tr><th scope="row">${esc(row.label)}</th>${cells}</tr>`;
  }).join("");
  return `<p class="tgt-lede">${esc(t("Settings.Access.Intro"))}</p>`
    + `<table class="tgt-table tgt-access"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table>`
    + `<p class="tgt-hint">${esc(t("Settings.Access.GmAlways"))}</p>`
    + `<p class="tgt-hint">${esc(t("Settings.Access.SaveNeeds"))}</p>`;
}

/** The whole window body. vm: {tabs, active, config, tools, toolPanels: {id: html}, dataRows, siteIndex, system, systemTitle, canSave, storageKind} */
export function renderPanel(vm, t, footer = "") {
  const nav = vm.tabs.map(tab => `<a class="item${tab.id === vm.active ? " active" : ""}" data-action="tgTab" data-tab="${esc(tab.id)}">`
    + `<i class="${esc(tab.icon)}" inert></i> ${esc(tab.label)}</a>`).join("");
  const panel = (id, html) => `<section class="tab tgt-tab${id === vm.active ? " active" : ""}" data-tab="${esc(id)}">${html}</section>`;
  const panels = [
    panel("general", renderGeneral(vm, t)),
    panel("access", renderAccess(vm, t)),
    ...vm.tools.map(tool => panel(tool.id, vm.toolPanels[tool.id] ?? "")),
  ].join("");
  const save = vm.canSave
    ? `<button type="submit" class="tgt-save"><i class="fa-solid fa-floppy-disk" inert></i> ${esc(t("Settings.Save"))}</button>`
    : `<p class="tgt-hint tgt-readonly">${esc(t("Settings.ReadOnly"))}</p>`;
  return `<nav class="tabs tgt-tabs" aria-label="${esc(t("Settings.Title"))}">${nav}</nav>`
    + `<div class="tgt-panels">${panels}</div>`
    + `<div class="tgt-actions">${save}</div>${footer}`;
}

/** Apply the General and Permissions tabs' form values to a copy of config. */
export function applyCoreForm(config, form, tools) {
  const next = structuredClone(config);
  if ("general.developer" in form) next.general.developer = !!form["general.developer"];
  if ("general.hotbarMacro" in form) next.general.hotbarMacro = !!form["general.hotbarMacro"];
  if ("general.apiBase" in form && String(form["general.apiBase"]).trim()) next.general.apiBase = String(form["general.apiBase"]).trim();
  for (const key of ["config", ...tools.map(x => x.id)]) {
    const roles = ROLE_LIST.filter(r => r.role === ROLES.GAMEMASTER || form[`access.${key}.${r.role}`] === true).map(r => r.role);
    const anyField = ROLE_LIST.some(r => `access.${key}.${r.role}` in form);
    if (anyField) next.access[key] = roles;
  }
  return next;
}
