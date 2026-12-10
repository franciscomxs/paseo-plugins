import type { PluginServerContext } from "@getpaseo/plugin/server";
import { overviewRpc, reportRpc } from "./shared/rpc";
import { defaultSettings, onReadsChange, settingsDefinition } from "./shared/settings";
import { Health } from "./server/health";
import { createPup, resolveOrg } from "./server/pup";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(settingsDefinition);
  const health = new Health(defaultSettings, createPup(""));
  // Each change waits for the previous one, so a slow `pup auth list` never applies stale settings.
  let ready: Promise<void> = Promise.resolve();
  const apply = onReadsChange((values) => {
    ready = ready.then(async () => health.configure(values, createPup(await resolveOrg(values.org))));
  });
  void settings
    .read()
    .then((read) => apply(read.status === "ready" ? read.values : defaultSettings))
    .catch((error) => {
      console.error("[monitor] could not read settings:", error);
      apply(defaultSettings);
    });
  const unsubscribe = settings.subscribe((state) => {
    if (state.status === "ready") apply(state.values);
  });

  server.handle(overviewRpc, async ({ force }) => {
    await ready;
    return health.overview(force);
  });
  server.handle(reportRpc, async ({ key, force }) => {
    await ready;
    return health.report(key, force);
  });

  return () => unsubscribe();
}
