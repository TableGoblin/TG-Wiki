// Localized strings: lang/en.json through Foundry's game.i18n (keys under "TGT."). The browser test harness installs a stub
// game.i18n over the same file, so the views render the real text there too.

export function t(key, data) {
  const full = key.startsWith("TGT.") ? key : `TGT.${key}`;
  const i18n = globalThis.game?.i18n;
  if (!i18n) return full;
  return data ? i18n.format(full, data) : i18n.localize(full);
}
