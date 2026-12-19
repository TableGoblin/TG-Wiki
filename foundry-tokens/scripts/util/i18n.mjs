// Localized strings: lang/en.json through Foundry's game.i18n (keys under "TGCT.").

export function t(key, data) {
  const full = key.startsWith("TGCT.") ? key : `TGCT.${key}`;
  const i18n = globalThis.game?.i18n;
  if (!i18n) return full;
  return data ? i18n.format(full, data) : i18n.localize(full);
}
