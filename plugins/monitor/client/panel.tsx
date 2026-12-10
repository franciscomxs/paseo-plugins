import type { PluginTheme } from "@getpaseo/plugin";
import { type PluginWorkspacePanelProps, useTranslation } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { groupErrors } from "../shared/health";
import type { Row } from "../shared/rpc";
import { Logs, Monitors, Summary } from "./detail";
import { elapsed, errorText } from "./format";
import { useForceRefresh, useOverview, useProjectKeys, useReport } from "./hooks";
import { messages } from "./i18n";
import { OverviewView } from "./overview";
import { Dot, ProductionTag, stateColor } from "./ui";

/** Re-renders every minute so "checked 3min ago" keeps counting. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
}

/** "Project: All ▾", unfolding into every row, those needing attention first. */
function ProjectPicker({ theme, rows, selected, onSelect }: { theme: PluginTheme; rows: Row[]; selected: string | null; onSelect(key: string | null): void }) {
  const { t } = useTranslation(messages);
  const [open, setOpen] = useState(false);
  const c = theme.colors;
  const current = rows.find((row) => row.key === selected);
  const pick = (key: string | null) => {
    setOpen(false);
    onSelect(key);
  };
  const option = (key: string | null, label: string, row?: Row) => (
    <Pressable
      key={key ?? "\u0000all"}
      accessibilityRole="button"
      accessibilityState={{ selected: key === selected }}
      onPress={() => pick(key)}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: key === selected ? c.surface2 : undefined }}
    >
      {row ? <Dot color={stateColor(row.attention && row.state === "ok" ? "warn" : row.state, c)} /> : null}
      <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 13 }}>
        {label}
      </Text>
      {row?.production ? <ProductionTag theme={theme} /> : null}
    </Pressable>
  );
  return (
    <View style={{ marginBottom: 16 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t("project")}: ${current ? current.key : t("all")}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 }}
      >
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("project")}</Text>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 13 }}>
          {current ? current.key : t("all")}
        </Text>
        {current?.production ? <ProductionTag theme={theme} /> : null}
        <View style={{ flex: 1 }} />
        <Icon name={open ? "ChevronUp" : "ChevronDown"} size={14} color={c.foregroundMuted} />
      </Pressable>
      {open ? (
        <View style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, borderRadius: 8, marginTop: 4, paddingVertical: 4 }}>
          {option(null, t("all"))}
          {rows.map((row) => option(row.key, row.key, row))}
        </View>
      ) : null}
    </View>
  );
}

/** One row in detail: summary, monitors and error logs. */
function Detail({ theme, selected }: { theme: PluginTheme; selected: string }) {
  const { t } = useTranslation(messages);
  const report = useReport(selected);
  const c = theme.colors;
  if (report.error && !report.data) return <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("failed", { error: errorText(report.error) })}</Text>;
  if (!report.data) return <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("checking")}</Text>;
  return (
    <>
      <Summary theme={theme} report={report.data} />
      <Monitors theme={theme} report={report.data} />
      <Logs theme={theme} report={report.data} />
      {report.data.errors.length ? <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("partial", { errors: groupErrors(report.data.errors) })}</Text> : null}
    </>
  );
}

/** The Explorer tab: every service's Datadog health, or one project in detail. */
export function HealthPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  useMinuteTick();
  const { t } = useTranslation(messages);
  const overview = useOverview();
  const workspaceKeys = useProjectKeys(workspaceId);
  // undefined: not chosen yet, so the workspace's own project when it has a row; null: All.
  const [choice, setChoice] = useState<string | null | undefined>(undefined);
  const rows = overview.data?.rows ?? [];
  const selected = choice !== undefined ? choice : (workspaceKeys.find((key) => rows.some((row) => row.key === key)) ?? null);
  const refresh = useForceRefresh(selected);
  const c = theme.colors;
  const data = overview.data;
  const error = refresh.error ?? overview.error;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 12 }}>
        <Text style={{ color: c.foreground, fontWeight: "700", fontSize: 15 }}>{t("title")}</Text>
        <Text style={{ flex: 1, color: c.foregroundMuted, fontSize: 12 }}>
          {overview.isFetching || refresh.isPending ? t("checking") : data ? t("checked", { age: elapsed(data.checkedAt) }) : ""}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t("refresh")} disabled={refresh.isPending} onPress={() => refresh.mutate()}>
          <Text style={{ color: c.accent, fontSize: 12 }}>↻ {t("refresh")}</Text>
        </Pressable>
      </View>
      {error && !data ? <Text style={{ color: c.statusWarning, fontSize: 12, marginBottom: 12 }}>{t("failed", { error: errorText(error) })}</Text> : null}
      {data ? (
        <>
          <ProjectPicker theme={theme} rows={rows} selected={selected} onSelect={setChoice} />
          {selected !== null ? (
            <Detail theme={theme} selected={selected} />
          ) : data.rows.length === 0 && data.errors.length ? (
            // Nothing could be read: the cause, not an empty list.
            <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("failed", { error: groupErrors(data.errors) })}</Text>
          ) : (
            <>
              <OverviewView theme={theme} overview={data} onSelect={setChoice} />
              {data.errors.length ? <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("partial", { errors: groupErrors(data.errors) })}</Text> : null}
            </>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}
