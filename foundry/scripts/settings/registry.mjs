// The tool registry: each BUILT tool registers itself once (id, label, icon, open, and its settings tab). The settings window and the
// tool buttons list tools in TOOL_TABS order; an unregistered tool never shows. Pure: no Foundry globals.

import {TOOL_TABS} from "../constants.mjs";
import {NEEDS, gateFor} from "../link/link-core.mjs";

const tools = new Map();

/**
 * @param {object} tool
 * @param {string} tool.id         one of TOOL_TABS (an id outside it sorts last)
 * @param {string} tool.label      i18n key
 * @param {string} tool.icon       Font Awesome classes
 * @param {string[]} [tool.systems] systems the tool serves (default: both)
 * @param {Function} [tool.open]   () => void
 * @param {Function} [tool.prepareTab] async (ctx) => void -- load what renderTab needs (called before it, each render)
 * @param {Function} [tool.renderTab]  (config, ctx) => html string for the tool's settings tab
 * @param {Function} [tool.readTab]    (form, config) => void -- copy the tab's form values into config[tool.id]
 * @param {string} [tool.needs]    "link" | "character_builder" | "item_builder" | "npc_builder": what the tool needs from the campaign
 *                                 link (General tab). Linking is free; the others are premium flags from the link's status answer. A
 *                                 tool whose need isn't met shows disabled with a short reason (toolGate).
 */
export function registerTool(tool) {
  if (!tool?.id) throw new Error("registerTool: an id is required");
  if (tool.needs != null && !NEEDS.includes(tool.needs)) throw new Error(`registerTool: unknown needs "${tool.needs}" (${tool.id})`);
  tools.set(tool.id, {systems: ["pf2e", "sf2e"], ...tool});
  return tools.get(tool.id);
}

export function getTool(id) {
  return tools.get(id) ?? null;
}

/** Registered tools in TOOL_TABS order (unknown ids last, by registration order); `system` filters to tools serving it. */
export function orderedTools(system = null, order = TOOL_TABS) {
  const rank = id => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return [...tools.values()]
    .map((tool, n) => ({tool, n}))
    .filter(({tool}) => !system || tool.systems.includes(system))
    .sort((a, b) => rank(a.tool.id) - rank(b.tool.id) || a.n - b.n)
    .map(({tool}) => tool);
}

/** null when the tool may be used now; else {reason: i18n key}. `link` = the current link ({linked, premium}). Pure. */
export function toolGate(tool, link) {
  return gateFor(tool?.needs ?? null, link);
}

/** Test helper: forget every registration. */
export function _resetRegistry() {
  tools.clear();
}
