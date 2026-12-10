import type { PluginClientContext } from "@getpaseo/plugin/client";
import { messages } from "./client/i18n";
import { HealthPanel } from "./client/panel";
import { SettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addWorkspacePanel({
      id: "health",
      title: messages.message("panelTitle"),
      icon: "Activity",
      locations: ["explorer"],
      Component: HealthPanel,
    }),
    client.addSettingsScreen({
      id: "settings",
      title: messages.message("settingsTitle"),
      icon: "Settings",
      Component: SettingsScreen,
    }),
  ];
  return () => removers.forEach((remove) => remove());
}
