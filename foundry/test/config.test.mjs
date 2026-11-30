// The world config (defaults, migration schema 0 -> 1, the role rule) and the tool registry's order.

import {DEFAULT_API_BASE, ROLES, TOOL_TABS, compareVersions, detectSystem} from "../scripts/constants.mjs";
import {canAccess, defaultConfig, effectiveApiBase, migrateConfig, normalizeRoles} from "../scripts/settings/config.mjs";
import {_resetRegistry, orderedTools, registerTool} from "../scripts/settings/registry.mjs";
import {assert, eq, test} from "./runner.mjs";

test("defaults: schema 1, everything Game Master only, the GM Screen whispers", () => {
  const c = defaultConfig();
  eq(c.schema, 1);
  eq(c.access.config, [ROLES.GAMEMASTER]);
  eq(c.access["gm-screen"], [ROLES.GAMEMASTER]);
  eq(c["gm-screen"].postMode, "whisper");
  eq(c.general, {developer: false, apiBase: DEFAULT_API_BASE, hotbarMacro: true});
});

test("migration from schema 0: a fresh world's empty object becomes the defaults", () => {
  eq(migrateConfig({}), defaultConfig());
  eq(migrateConfig(null), defaultConfig());
  eq(migrateConfig("junk"), defaultConfig());
});

test("migration from schema 0 keeps known values and drops bad ones", () => {
  const m = migrateConfig({playersMayOpen: true, general: {developer: 1, apiBase: "javascript:alert(1)"}, "gm-screen": {postMode: "loud", extra: 1},
    access: {config: [3, 9, "2", 2]}, stray: 5});
  eq(m.schema, 1);
  eq(m.access["gm-screen"], [1, 2, 3, 4], "the early flat flag maps to every role");
  eq(m.access.config, [2, 3, 4], "unknown roles dropped, duplicates merged, GM added");
  eq(m.general, {developer: true, apiBase: DEFAULT_API_BASE, hotbarMacro: true});
  eq(m["gm-screen"], {postMode: "whisper"});
  assert(!("stray" in m));
});

test("migration is idempotent on schema 1", () => {
  const c = migrateConfig({schema: 1, access: {config: [3, 4], "gm-screen": [1, 4]}, "gm-screen": {postMode: "public"}});
  eq(migrateConfig(c), c);
  eq(c["gm-screen"].postMode, "public");
});

test("access by role: the GM always; others only when listed", () => {
  const c = migrateConfig({access: {"gm-screen": [ROLES.ASSISTANT]}});
  assert(canAccess(c, "gm-screen", ROLES.GAMEMASTER));
  assert(canAccess(c, "gm-screen", ROLES.ASSISTANT));
  assert(!canAccess(c, "gm-screen", ROLES.TRUSTED));
  assert(!canAccess(c, "gm-screen", ROLES.PLAYER));
  assert(!canAccess(c, "config", ROLES.ASSISTANT));
  assert(!canAccess({}, "unknown-tool", ROLES.ASSISTANT));
  eq(normalizeRoles([]), [4]);
});

test("the API base: the developer address only while developer mode is on", () => {
  eq(effectiveApiBase(migrateConfig({general: {developer: false, apiBase: "http://127.0.0.1:8765/api/v1/"}})), DEFAULT_API_BASE);
  eq(effectiveApiBase(migrateConfig({general: {developer: true, apiBase: "http://127.0.0.1:8765/api/v1/"}})), "http://127.0.0.1:8765/api/v1/");
});

test("system detection: pf2e and sf2e only", () => {
  eq(detectSystem("pf2e"), "pf2e");
  eq(detectSystem("sf2e"), "sf2e");
  eq(detectSystem("dnd5e"), null);
  eq(detectSystem(undefined), null);
  eq(compareVersions("0.1.10", "0.1.9"), 1);
  eq(compareVersions("0.1.0", "0.2.0"), -1);
});

test("registry: TOOL_TABS order, unregistered tools absent, system filter", () => {
  const kept = orderedTools();                                   // other files' registrations (main.mjs) come back after
  _resetRegistry();
  registerTool({id: "trinkets", label: "x", icon: "i"});
  registerTool({id: "something-new", label: "x", icon: "i"});
  registerTool({id: "gm-screen", label: "x", icon: "i"});
  registerTool({id: "monster-parts", label: "x", icon: "i", systems: ["pf2e"]});
  eq(orderedTools().map(t => t.id), ["gm-screen", "trinkets", "monster-parts", "something-new"]);
  eq(orderedTools("sf2e").map(t => t.id), ["gm-screen", "trinkets", "something-new"]);
  eq(orderedTools(null, ["trinkets", "gm-screen"]).map(t => t.id).slice(0, 2), ["trinkets", "gm-screen"], "one array reorders the tabs");
  assert(TOOL_TABS[0] === "gm-screen");
  _resetRegistry();
  for (const tool of kept) registerTool(tool);
});
