import type { PluginTheme } from "@getpaseo/plugin";
import { type PluginWorkspacePanelProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { groupErrors } from "../shared/health";
import type { Row } from "../shared/rpc";
import { Logs, Monitors, Summary } from "./detail";
import { elapsed, errorText } from "./format";
import { useForceRefresh, useOverview, useProjectKeys, useReport } from "./hooks";
import { messages } from "./i18n";
import { arrange } from "../shared/order";
import { settingsDefinition } from "../shared/settings";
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
function ProjectPicker({ theme, rows, selected, onSelect }: { theme: PluginTheme; rows: Row[]; selected: readonly string[]; onSelect(key: string | null): void }) {
  const { t } = useTranslation(messages);
  const [open, setOpen] = useState(false);
  const c = theme.colors;
  const current = selected.length === 1 ? rows.find((row) => row.key === selected[0]) : undefined;
  const label = selected.length === 0 ? t("all") : selected.length === 1 ? selected[0] : t("projectsCount", { count: selected.length });
  const isSelected = (key: string | null) => (key === null ? selected.length === 0 : selected.length === 1 && selected[0] === key);
  const pick = (key: string | null) => {
    setOpen(false);
    onSelect(key);
  };
  const option = (key: string | null, label: string, row?: Row) => (
    <Pressable
      key={key ?? "\u0000all"}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected(key) }}
      onPress={() => pick(key)}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: isSelected(key) ? c.surface2 : undefined }}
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
        accessibilityLabel={`${t("project")}: ${label}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 }}
      >
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("project")}</Text>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 13 }}>
          {label}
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

/** A service's name and production tag, heading its section when several are shown together. */
function SectionTitle({ theme, row, name }: { theme: PluginTheme; row: Row | undefined; name: string }) {
  const c = theme.colors;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
      <Text style={{ color: c.foreground, fontWeight: "700", fontSize: 14 }}>{name}</Text>
      {row?.production ? <ProductionTag theme={theme} /> : null}
    </View>
  );
}

/** One click back to the list of every service. */
function BackLink({ theme, onPress }: { theme: PluginTheme; onPress(): void }) {
  const { t } = useTranslation(messages);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("all")} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 12, alignSelf: "flex-start" }}>
      <Icon name="ChevronLeft" size={14} color={theme.colors.accent} />
      <Text style={{ color: theme.colors.accent, fontSize: 13 }}>{t("all")}</Text>
    </Pressable>
  );
}

/** "Clear · View details (2)", right above the list while something is ticked. */
function SelectionBar({ theme, count, onClear, onNext }: { theme: PluginTheme; count: number; onClear(): void; onNext(): void }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 12, marginTop: -8, marginBottom: 12 }}>
      <Pressable accessibilityRole="button" onPress={onClear}>
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("clear")}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onNext} style={{ backgroundColor: c.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
        <Text style={{ color: c.surface0, fontSize: 13, fontWeight: "600" }}>{t("next", { count })}</Text>
      </Pressable>
    </View>
  );
}

/** The Explorer tab: every service's Datadog health, or one or more services in detail. */
export function HealthPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  useMinuteTick();
  const { t } = useTranslation(messages);
  const overview = useOverview();
  const settings = useSettings(settingsDefinition);
  const order = settings.status === "ready" ? settings.values.projectOrder : [];
  const saveOrder = (projectOrder: string[]) =>
    settings.status === "ready" ? settings.save({ ...settings.values, projectOrder }, settings.revision) : Promise.resolve(false);
  const workspaceKeys = useProjectKeys(workspaceId);
  // undefined: not chosen yet, so the workspace's own project when it has a row; []: All.
  const [choice, setChoice] = useState<readonly string[] | undefined>(undefined);
  // Rows ticked in the list, shown together once "Next" is pressed.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const rows = overview.data?.rows ?? [];
  const own = workspaceKeys.find((key) => rows.some((row) => row.key === key));
  // Ticked services still listed, in the order of the production list.
  const listed = arrange(rows.filter((row) => row.production).map((row) => row.key), order);
  const chosen = [...listed.pinned, ...listed.others].filter((key) => checked.has(key));
  const selected = choice ?? (own ? [own] : []);
  const refresh = useForceRefresh(selected);
  const c = theme.colors;
  const data = overview.data;
  const error = refresh.error ?? overview.error;

  const show = (keys: readonly string[]) => {
    setChoice(keys);
    setChecked(new Set());
  };
  const toggle = (key: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const listing = selected.length === 0;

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
          {listing ? null : <BackLink theme={theme} onPress={() => show([])} />}
          <ProjectPicker key={selected.join("\u0000")} theme={theme} rows={rows} selected={selected} onSelect={(key) => show(key === null ? [] : [key])} />
          {!listing ? (
            selected.map((key, index) => (
              <View key={key} style={index ? { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 16, marginTop: 8 } : undefined}>
                {selected.length > 1 ? <SectionTitle theme={theme} name={key} row={rows.find((row) => row.key === key)} /> : null}
                <Detail theme={theme} selected={key} />
              </View>
            ))
          ) : data.rows.length === 0 && data.errors.length ? (
            // Nothing could be read: the cause, not an empty list.
            <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("failed", { error: groupErrors(data.errors) })}</Text>
          ) : (
            <>
              {chosen.length > 0 ? (
                <SelectionBar theme={theme} count={chosen.length} onClear={() => setChecked(new Set())} onNext={() => show(chosen)} />
              ) : null}
              <OverviewView theme={theme} overview={data} onSelect={(key) => show([key])} selection={{ checked, onToggle: toggle }} order={order} onSaveOrder={saveOrder} />
              {data.errors.length ? <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("partial", { errors: groupErrors(data.errors) })}</Text> : null}
            </>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}
