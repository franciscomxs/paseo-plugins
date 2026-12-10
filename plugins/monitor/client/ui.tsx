import type { PluginTheme } from "@getpaseo/plugin";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { HealthState } from "../shared/rpc";

/** The color of a row state or of a Datadog monitor state (Alert, Warn, OK…). */
export function stateColor(state: HealthState | string, c: PluginTheme["colors"]) {
  if (state === "alert" || state === "Alert") return c.statusDanger;
  if (state === "warn" || state === "Warn") return c.statusWarning;
  if (state === "ok" || state === "OK") return c.statusSuccess;
  return c.foregroundMuted;
}

export function Dot({ color }: { color: string }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />;
}

export function ProductionTag({ theme }: { theme: PluginTheme }) {
  const c = theme.colors;
  return (
    <View style={{ backgroundColor: c.surface2, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1 }}>
      <Text style={{ color: c.foreground, fontSize: 10, fontWeight: "600" }}>PRD</Text>
    </View>
  );
}

/** A text link that opens outside the app. */
export function Link({ theme, label, url }: { theme: PluginTheme; label: string; url: string }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={() => void openExternalUrl(url)} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
      <Text style={{ color: theme.colors.accent, fontSize: 12 }}>{label}</Text>
      <Icon name="ExternalLink" size={11} color={theme.colors.accent} />
    </Pressable>
  );
}

/** A bordered card with an uppercase title and an optional link on the right. */
export function Block({ theme, title, link, children }: { theme: PluginTheme; title: string; link?: ReactNode; children: ReactNode }) {
  const c = theme.colors;
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, padding: 10, marginBottom: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
        <Text style={{ flex: 1, color: c.foregroundMuted, fontSize: 12, fontWeight: "600", letterSpacing: 0.5, textTransform: "uppercase" }}>{title}</Text>
        {link}
      </View>
      {children}
    </View>
  );
}

/** A fixed-size checkbox; only its colors change, so toggling never shifts the layout. */
export function Checkbox({ theme, checked, label, onToggle }: { theme: PluginTheme; checked: boolean; label: string; onToggle(): void }) {
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      hitSlop={8}
      onPress={onToggle}
      style={{
        width: 16,
        height: 16,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: checked ? c.accent : c.foregroundMuted,
        backgroundColor: checked ? c.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name="Check" size={12} color={checked ? c.surface0 : "transparent"} />
    </Pressable>
  );
}
