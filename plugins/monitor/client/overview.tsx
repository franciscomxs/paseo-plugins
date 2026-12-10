import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, Text, View } from "react-native";
import { errorRatio, errorsRising } from "../shared/health";
import { SEPARATOR, arrange, dropTarget, moveTo } from "../shared/order";
import type { Overview, Row } from "../shared/rpc";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Checkbox, Dot, ProductionTag, stateColor } from "./ui";

/** Rows ticked for a side-by-side detail view. */
interface Selection {
  checked: ReadonlySet<string>;
  onToggle(key: string): void;
}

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
function AttentionCard({ theme, row, onPress, selection }: { theme: PluginTheme; row: Row; onPress(): void; selection: Selection }) {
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
        <Checkbox theme={theme} checked={selection.checked.has(row.key)} label={t("select", { name: row.key })} onToggle={() => selection.onToggle(row.key)} />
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

/** Fallback height of a list line until the first one is measured. */
const LINE_HEIGHT = 34;

/**
 * A list line that can be dragged by its grip. While dragging it follows the pointer; on release it
 * reports how many lines it moved.
 */
function DraggableLine({
  theme,
  label,
  lineHeight,
  first,
  onDrop,
  onLayout,
  onPress,
  children,
}: {
  theme: PluginTheme;
  label: string;
  lineHeight: number;
  first: boolean;
  onDrop(lines: number): void;
  onLayout?(height: number): void;
  onPress?(): void;
  children: ReactNode;
}) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const [dy, setDy] = useState(0);
  const latest = useRef({ lineHeight, onDrop });
  // When the last drag ended: the click that follows a drop must not open the line.
  const droppedAt = useRef(0);
  latest.current = { lineHeight, onDrop };
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, gesture) => setDy(gesture.dy),
      onPanResponderRelease: (_, gesture) => {
        setDy(0);
        if (gesture.dy !== 0 || gesture.dx !== 0) droppedAt.current = Date.now();
        const lines = Math.round(gesture.dy / latest.current.lineHeight);
        if (lines) latest.current.onDrop(lines);
      },
      onPanResponderTerminate: () => setDy(0),
    }),
  ).current;
  const dragging = dy !== 0;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        if (Date.now() - droppedAt.current > 300) onPress?.();
      }}
      disabled={!onPress}
      onLayout={(event) => onLayout?.(event.nativeEvent.layout.height)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingVertical: 7,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: c.border,
        backgroundColor: c.surface1,
        transform: [{ translateY: dy }],
        zIndex: dragging ? 1 : 0,
        opacity: dragging ? 0.85 : 1,
      }}
    >
      <View
        accessibilityLabel={label}
        accessibilityActions={[
          { name: "moveUp", label: t("moveUp") },
          { name: "moveDown", label: t("moveDown") },
        ]}
        onAccessibilityAction={(event) => onDrop(event.nativeEvent.actionName === "moveUp" ? -1 : 1)}
        {...responder.panHandlers}
        hitSlop={6}
        style={{ cursor: "grab" } as object}
      >
        <Icon name="GripVertical" size={14} color={c.foregroundMuted} />
      </View>
      {children}
    </Pressable>
  );
}

/**
 * Healthy services, one line each with their errors per hour, in the order you set by dragging.
 * Services above the separator are the ones you follow; the others fold under it.
 */
function RowList({
  theme,
  rows,
  onSelect,
  selection,
  order,
  onSaveOrder,
}: {
  theme: PluginTheme;
  rows: Row[];
  onSelect(key: string): void;
  selection: Selection;
  order: readonly string[];
  onSaveOrder(order: string[]): Promise<boolean>;
}) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  // The order shown right after a drop, before the saved settings come back.
  const [local, setLocal] = useState<string[] | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [lineHeight, setLineHeight] = useState(LINE_HEIGHT);
  // One save at a time: a second drop against the same revision would be refused and lost.
  const saving = useRef(false);
  // The saved order is back: drop the local copy.
  const saved = order.join("\n");
  useEffect(() => setLocal(null), [saved]);
  const current = local ?? order;
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const keys = [...byKey.keys()];
  const { pinned, others } = arrange(keys, current);
  const folded = pinned.length > 0 && !showOthers;
  const shown = [...pinned, SEPARATOR, ...(folded ? [] : others)];

  const drop = (item: string, lines: number) => {
    if (saving.current) return;
    const next = moveTo(keys, current, item, dropTarget(shown, item, lines, folded ? (others[0] ?? null) : null));
    // A drop never folds the others: if they were open, they stay open.
    if (!folded) setShowOthers(true);
    setLocal(next);
    saving.current = true;
    void onSaveOrder(next).then((saved) => {
      saving.current = false;
      // Refused or failed: show the saved order again rather than one that was not kept.
      if (!saved) setLocal(null);
    });
  };

  return (
    <>
      <Heading theme={theme}>{t("production", { count: rows.length })}</Heading>
      <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, paddingHorizontal: 10, marginBottom: 14 }}>
        {shown.map((key, index) => {
          if (key === SEPARATOR) {
            return (
              <DraggableLine key={SEPARATOR} theme={theme} label={t("separator")} lineHeight={lineHeight} first={index === 0} onDrop={(lines) => drop(SEPARATOR, lines)} onPress={pinned.length ? () => setShowOthers(!showOthers) : undefined}>
                <View style={{ flex: 1, height: 1, backgroundColor: c.foregroundMuted, opacity: 0.4 }} />
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("others", { count: others.length })}</Text>
                {pinned.length ? <Icon name={folded ? "ChevronDown" : "ChevronUp"} size={14} color={c.foregroundMuted} /> : null}
                <View style={{ flex: 1, height: 1, backgroundColor: c.foregroundMuted, opacity: 0.4 }} />
              </DraggableLine>
            );
          }
          const row = byKey.get(key);
          if (!row) return null;
          return (
            <DraggableLine
              key={key}
              theme={theme}
              label={t("drag", { name: key })}
              lineHeight={lineHeight}
              first={index === 0}
              onDrop={(lines) => drop(key, lines)}
              onLayout={setLineHeight}
              onPress={() => onSelect(key)}
            >
              <Checkbox theme={theme} checked={selection.checked.has(key)} label={t("select", { name: key })} onToggle={() => selection.onToggle(key)} />
              <Dot color={stateColor(row.state, c)} />
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: c.foreground }}>
                {key}
              </Text>
              {row.errorsLastHour !== null ? <Text style={{ fontSize: 12, color: c.foregroundMuted }}>{t("errorsPerHour", { count: row.errorsLastHour })}</Text> : null}
            </DraggableLine>
          );
        })}
      </View>
    </>
  );
}

/** Production services only, those needing attention first; other environments are reached through the picker. */
export function OverviewView({
  theme,
  overview,
  onSelect,
  selection,
  order,
  onSaveOrder,
}: {
  theme: PluginTheme;
  overview: Overview;
  onSelect(key: string): void;
  selection: Selection;
  order: readonly string[];
  onSaveOrder(order: string[]): Promise<boolean>;
}) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const rows = overview.rows.filter((row) => row.production);
  const attention = rows.filter((row) => row.attention);
  if (rows.length === 0) return <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("nothingToShow")}</Text>;
  return (
    <View>
      {attention.length ? (
        <>
          <Heading theme={theme} warn>
            ⚠ {t("attention", { count: attention.length })}
          </Heading>
          {attention.map((row) => (
            <AttentionCard key={row.key} theme={theme} row={row} onPress={() => onSelect(row.key)} selection={selection} />
          ))}
          <View style={{ height: 8 }} />
        </>
      ) : null}
      {/* Every production service, those in attention too, so the whole list can be ordered. */}
      <RowList theme={theme} rows={rows} onSelect={onSelect} selection={selection} order={order} onSaveOrder={onSaveOrder} />
    </View>
  );
}
