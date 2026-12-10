import type { PluginTheme } from "@getpaseo/plugin";
import { openExternalUrl, useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { errorRatio, stateOf } from "../shared/health";
import type { HealthState, MonitorView, Report } from "../shared/rpc";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Block, Dot, Link, stateColor } from "./ui";

const STATE_ICON: Record<HealthState, string> = { alert: "OctagonAlert", warn: "TriangleAlert", ok: "CircleCheck", unknown: "CircleHelp" };

/** Errors at least this many times yesterday's are highlighted. */
const RISE_HIGHLIGHT = 1.5;

function Figure({ theme, value, label, color }: { theme: PluginTheme; value: string; label: string; color?: string }) {
  return (
    <View>
      <Text style={{ color: color ?? theme.colors.foreground, fontSize: 18, fontWeight: "600" }}>{value}</Text>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{label}</Text>
    </View>
  );
}

/** The row's state, with its alert and warning counts and how errors compare to yesterday. */
export function Summary({ theme, report }: { theme: PluginTheme; report: Report }) {
  const { t, locale } = useTranslation(messages);
  const c = theme.colors;
  const color = stateColor(report.state, c);
  const { alerts, warnings } = stateOf(report.monitors ?? []);
  const ratio = report.logs ? errorRatio(report.logs.lastHour, report.logs.sameHourYesterday) : null;
  const parts = [
    alerts ? t("summary.alerts", { count: alerts }) : t("summary.noAlerts"),
    warnings ? t("summary.warnings", { count: warnings }) : null,
    ratio !== null && ratio >= RISE_HIGHLIGHT ? t("summary.errorsUp", { ratio: ratio.toLocaleString(locale, { maximumFractionDigits: 1 }) }) : null,
  ].filter(Boolean);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: color, borderRadius: 10, padding: 10, marginBottom: 14 }}>
      <Icon name={STATE_ICON[report.state]} size={20} color={color} />
      <View style={{ flex: 1 }}>
        <Text style={{ color, fontWeight: "700" }}>{t(`state.${report.state}`)}</Text>
        {report.monitors ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{parts.join(" · ")}</Text> : null}
      </View>
    </View>
  );
}

function MonitorRow({ theme, monitor, first }: { theme: PluginTheme; monitor: MonitorView; first: boolean }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const color = monitor.muted ? c.foregroundMuted : stateColor(monitor.state, c);
  const when = monitor.muted ? t("muted") : [monitor.state, elapsed(monitor.since)].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${monitor.name}, ${when}`}
      onPress={() => void openExternalUrl(monitor.url)}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, borderTopWidth: first ? 0 : 1, borderTopColor: c.border }}
    >
      <Dot color={color} />
      <Text numberOfLines={2} style={{ flex: 1, fontSize: 13, color: monitor.muted ? c.foregroundMuted : c.foreground }}>
        {monitor.name}
      </Text>
      <Text style={{ fontSize: 11, color: c.foregroundMuted }}>{when}</Text>
    </Pressable>
  );
}

/** The row's monitors that are not OK, each linking to Datadog. */
export function Monitors({ theme, report }: { theme: PluginTheme; report: Report }) {
  const { t } = useTranslation(messages);
  if (!report.monitors) return null;
  return (
    <Block theme={theme} title={t("monitors")} link={<Link theme={theme} label={t("openDatadog")} url={report.links.monitors} />}>
      {report.monitors.length === 0 ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{t("noMonitors")}</Text> : null}
      {report.monitors.map((monitor, index) => (
        <MonitorRow key={monitor.id} theme={theme} monitor={monitor} first={index === 0} />
      ))}
    </Block>
  );
}

function Bars({ theme, values }: { theme: PluginTheme; values: number[] }) {
  const c = theme.colors;
  const max = Math.max(1, ...values);
  // The last three hours are highlighted when they are the highest of the day.
  const recent = values.slice(-3);
  const peak = Math.max(...recent) >= max && max > 1;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 2, height: 30, marginTop: 6 }}>
      {values.map((value, index) => (
        <View
          key={index}
          style={{
            flex: 1,
            height: Math.max(2, (value / max) * 30),
            borderRadius: 1,
            backgroundColor: peak && index >= values.length - 3 ? c.statusDanger : c.surface2,
          }}
        />
      ))}
    </View>
  );
}

/** Error log counts: last hour, same hour yesterday, the change, and one bar per hour. */
export function Logs({ theme, report }: { theme: PluginTheme; report: Report }) {
  const { t, locale } = useTranslation(messages);
  const logs = report.logs;
  if (!logs) return null;
  const c = theme.colors;
  const ratio = errorRatio(logs.lastHour, logs.sameHourYesterday);
  const up = ratio !== null && ratio >= RISE_HIGHLIGHT;
  const number = (value: number) => value.toLocaleString(locale);
  return (
    <Block theme={theme} title={t("logs")} link={report.links.logs ? <Link theme={theme} label={t("viewLogs")} url={report.links.logs} /> : null}>
      <View style={{ flexDirection: "row", gap: 18 }}>
        <Figure theme={theme} value={number(logs.lastHour)} label={t("lastHour")} color={up ? c.statusDanger : undefined} />
        <Figure theme={theme} value={number(logs.sameHourYesterday)} label={t("yesterday")} />
        {ratio !== null ? (
          <Figure
            theme={theme}
            value={`${ratio >= 1 ? "↑" : "↓"} ${ratio.toLocaleString(locale, { maximumFractionDigits: 1 })}×`}
            label={t("change")}
            color={up ? c.statusDanger : undefined}
          />
        ) : null}
      </View>
      <Bars theme={theme} values={logs.hourly} />
      <Text style={{ color: c.foregroundMuted, fontSize: 11, marginTop: 3 }}>{t("lastDay")}</Text>
    </Block>
  );
}
