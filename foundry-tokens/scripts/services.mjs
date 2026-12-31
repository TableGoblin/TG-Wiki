// The module's runtime services, set once by main.mjs (or by the browser harness), so the apps never import main.mjs.
//
//   data            the data client (scripts/data/client.mjs)
//   system          "pf2e" | "sf2e" | null
//   moduleVersion   module.json version
//   getConfig()     {auto, actor, folder, role} -- this module's own settings, normalized
//   setConfig(k, v) Promise -- writes one of them
//   userRole()      the current user's role number
//   isGM()          boolean
//   ids             the tg id lookups (scripts/data/tg-ids.mjs createIdService): resolve(uuids)
//   notify(level, key, data)

export const services = {
  data: null,
  system: null,
  moduleVersion: "0.0.0",
  getConfig: () => ({}),
  setConfig: async () => {},
  userRole: () => 0,
  isGM: () => false,
  ids: {resolve: async uuids => new Map([...uuids].map(u => [u, null])), locate: async () => new Map()},
  notify: () => {},
};

export function setServices(values) {
  Object.assign(services, values);
  return services;
}
