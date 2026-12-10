import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { errorRatio, errorsRising } from "../shared/health";
import type { Overview, Row } from "../shared/rpc";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Dot, ProductionTag, stateColor } from "./ui";

function Heading({ theme, warn, children }: { theme: PluginTheme; warn?: boolean; children: ReactNode }) {
  const c = theme.colors;
  return (
    <Text style={{ color: warn ? c.statusWarning : c.foregroundMuted, fontSize: 12, fontWeight: "600", letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 8 }}>
      {children}
    </Text>
  );
}

/** The color of a row that needs attention: its monitor state, or warning for rising errors alone. */
function attentionColor(row: Row, theme: PluginTheme) {
  return row.state === "alert" || row.state === "warn" ? stateColor(row.state, theme.colors) : theme.colors.statusWarning;
}

/** A service that needs attention: what is wrong and its most severe monitor. */
function AttentionCard({ theme, row, onPress }: { theme: PluginTheme; row: Row; onPress(): void }) {
  const { t, locale } = useTranslation(messages);
  const c = theme.colors;
  const color = attentionColor(row, theme);
  const rising = errorsRising(row.errorsLastHour, row.errorsYesterday);
  const ratio = errorRatio(row.errorsLastHour, row.errorsYesterday);
  const parts: { text: string; strong: boolean }[] = [];
  if (row.alerts) parts.push({ text: t("monitorsInAlert", { count: row.alerts }), strong: true });
  if (row.warnings) parts.push({ text: t("monitorsInWarning", { count: row.warnings }), strong: true });
  if (ratio !== null) parts.push({ text: t("errorsRatio", { ratio: ratio.toLocaleString(locale, { maximumFractionDigits: 1 }) }), strong: rising });
  else if (rising && row.errorsLastHour !== null) parts.push({ text: t("errorsPerHour", { count: row.errorsLastHour }), strong: true });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.key}: ${parts.map((part) => part.text).join(", ")}`}
      onPress={onPress}
      style={{ borderWidth: 1, borderColor: color, borderRadius: 10, padding: 10, marginBottom: 8, backgroundColor: c.surface1 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Dot color={color} />
        <Text style={{ color: c.foreground, fontWeight: "700", flexShrink: 1 }} numberOfLines={1}>
          {row.key}
        </Text>
        {row.production ? <ProductionTag theme={theme} /> : null}
        <View style={{ flex: 1 }} />
        <Icon name="ChevronRight" size={14} color={c.foregroundMuted} />
      </View>
      <Text style={{ fontSize: 12, marginTop: 4, color: c.foregroundMuted }}>
        {parts.map((part, index) => (
          <Text key={index} style={{ color: part.strong ? color : c.foregroundMuted }}>
            {index ? " · " : ""}
            {part.text}
          </Text>
        ))}
      </Text>
      {row.top ? (
        <Text numberOfLines={1} style={{ fontSize: 12, color: c.foregroundMuted, marginTop: 2 }}>
          {[row.top.name, row.top.since ? t("ago", { age: elapsed(row.top.since) }) : null].filter(Boolean).join(" · ")}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Healthy services, one line each with their errors per hour. */
function RowList({ theme, rows, onSelect }: { theme: PluginTheme; rows: Row[]; onSelect(key: string): void }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, paddingHorizontal: 10, marginBottom: 14 }}>
      {rows.map((row, index) => (
        <Pressable
          key={row.key}
          accessibilityRole="button"
          onPress={() => onSelect(row.key)}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, borderTopWidth: index ? 1 : 0, borderTopColor: c.border }}
        >
          <Dot color={stateColor(row.state, c)} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: c.foreground }}>
            {row.key}
          </Text>
          {row.errorsLastHour !== null ? <Text style={{ fontSize: 12, color: c.foregroundMuted }}>{t("errorsPerHour", { count: row.errorsLastHour })}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** Production services only, those needing attention first; other environments are reached through the picker. */
export function OverviewView({ theme, overview, onSelect }: { theme: PluginTheme; overview: Overview; onSelect(key: string): void }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const rows = overview.rows.filter((row) => row.production);
  const attention = rows.filter((row) => row.attention);
  const production = rows.filter((row) => !row.attention);
  if (rows.length === 0) return <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("nothingToShow")}</Text>;
  return (
    <View>
      {attention.length ? (
        <>
          <Heading theme={theme} warn>
            ⚠ {t("attention", { count: attention.length })}
          </Heading>
          {attention.map((row) => (
            <AttentionCard key={row.key} theme={theme} row={row} onPress={() => onSelect(row.key)} />
          ))}
          <View style={{ height: 8 }} />
        </>
      ) : null}
      {production.length ? (
        <>
          <Heading theme={theme}>{t("healthyProduction", { count: production.length })}</Heading>
          <RowList theme={theme} rows={production} onSelect={onSelect} />
        </>
      ) : null}
    </View>
  );
}
