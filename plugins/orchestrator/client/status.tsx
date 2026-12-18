import type { PluginTheme } from "@getpaseo/plugin";
import { useSettings, useTranslation } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { isStatusStale, latestStatus, type Status } from "../shared/items";
import { defaultSettings, settingsDefinition } from "../shared/settings";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Card, Muted, Section } from "./ui";

/** The progress summary: one short line each for done, now, next and blocked, from the workspace's latest status. */
export function StatusSummary({ theme, statuses }: { theme: PluginTheme; statuses: readonly Status[] }) {
  const { t } = useTranslation(messages);
  const settings = useSettings(settingsDefinition);
  const staleMinutes = settings.status === "ready" ? settings.values.statusStaleMinutes : defaultSettings.statusStaleMinutes;
  const c = theme.colors;
  const status = latestStatus(statuses);
  const stale = status ? isStatusStale(status.updatedAt, staleMinutes) : false;
  const lines = status
    ? ([
        ["status.done", status.done, c.foreground],
        ["status.doing", status.doing, c.foreground],
        ["status.next", status.next, c.foreground],
        ["status.blocked", status.blocked, c.statusWarning],
      ] as const)
    : [];
  return (
    <Section theme={theme} title={t("status.title")}>
      {status ? (
        <Card theme={theme} warn={stale}>
          {lines.map(([label, text, color]) =>
            text ? (
              <Text key={label} style={{ color, fontSize: 13, lineHeight: 19 }}>
                <Text style={{ fontWeight: "600" }}>{t(label)}: </Text>
                {text}
              </Text>
            ) : null,
          )}
          <View style={{ marginTop: 2 }}>
            {stale ? (
              <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("status.stale", { age: elapsed(status.updatedAt) })}</Text>
            ) : (
              <Muted theme={theme}>{t("status.updated", { age: elapsed(status.updatedAt) })}</Muted>
            )}
          </View>
        </Card>
      ) : (
        <Muted theme={theme}>{t("status.none")}</Muted>
      )}
    </Section>
  );
}
