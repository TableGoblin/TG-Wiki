// The Creature tokens tab (0.7.0): a notice only. Nothing else about tokens is in this module.

import {esc} from "../util/html.mjs";
import {t} from "../util/i18n.mjs";

const LINK_URL = "https://tablegoblin.com";
const LINK_TEXT = "the Table Goblin site";

/** The notice, with the words "the Table Goblin site" as a link that opens in the browser. Pure. */
export function renderNotice() {
  const text = esc(t("Tokens.Moved"));
  const link = `<a href="${LINK_URL}" target="_blank" rel="noopener noreferrer">${esc(LINK_TEXT)}</a>`;
  return `<p class="tgt-lede">${text.replace(esc(LINK_TEXT), link)}</p>`;
}

export const TOKENS_TOOL = {
  id: "creature-tokens",
  label: "Tokens.Title",
  icon: "fa-solid fa-chess-pawn",
  notice: true,                // a notice tab: no window, button, launcher entry or permissions row
  renderTab() {
    return renderNotice();
  },
};
