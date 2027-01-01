// The module's runtime services, set once by main.mjs (or by the browser harness). The apps read them here instead of importing
// main.mjs (no import cycle, and the harness can stand in its own).
//
//   data            the data client (scripts/data/client.mjs)
//   system          "pf2e" | "sf2e" | null (an unsupported world)
//   moduleVersion   module.json version
//   getConfig()     the migrated world config
//   saveConfig(c)   Promise -- writes the world setting (needs Foundry's "Modify configuration settings" permission)
//   canSaveConfig() boolean
//   userRole()      the current user's role number
//   getViewState(kind)       per-user view state object (e.g. "gm-screen:pf2e")
//   setViewState(kind, s)    Promise
//   notify(level, key, data) a ui notification (level: info | warn | error)
//   showDeveloper() boolean: the hidden client setting that shows the General tab's Developer section
//   ids             the tg id lookups (scripts/data/tg-ids.mjs createIdService): resolve(uuids), locate(tg ids)
//   link()          the campaign link the gates use: {linked, premium: {character_builder, item_builder, npc_builder}, checkedAt, expired}

export const services = {
  data: null,
  system: null,
  moduleVersion: "0.0.0",
  getConfig: () => ({}),
  saveConfig: async () => {},
  canSaveConfig: () => false,
  userRole: () => 0,
  isGM: () => false,
  getViewState: () => ({}),
  setViewState: async () => {},
  notify: () => {},
  showDeveloper: () => false,
  ids: {resolve: async uuids => new Map([...uuids].map(u => [u, null])), locate: async () => new Map()},
  link: () => ({linked: false, premium: {}, checkedAt: null, expired: false}),
};

export function setServices(values) {
  Object.assign(services, values);
  return services;
}
