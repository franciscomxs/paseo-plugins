import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspacePanelProps,
  type WorkspaceRef,
  openExternalUrl,
  useRpc,
  useTranslation,
  useWorkspace,
  useWorkspaces,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { groupPrs, isStale, linkWorkspaces, openGroup, toggleGroup, type CiState, type PrGroup, type PrStatus, type TrackedPr } from "../shared/pull-requests";
import { refreshPrsRpc } from "../shared/rpc";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Section } from "./ui";

type Colors = PluginTheme["colors"];
type Navigation = PluginWorkspacePanelProps["navigation"];

/** Group key for workspaces without a branch; never equal to a real branch name. */
const NO_BRANCH = "\u0000";

/** Workspace statuses that mean a workspace is waiting on someone ("attention" only means unread). */
const STUCK = new Set(["needs_input", "failed"]);

function statusColor(status: PrStatus | undefined, c: Colors) {
  switch (status) {
    case "changes_requested":
    case "closed":
      return c.statusDanger;
    case "comments":
      return c.statusWarning;
    case "approved":
    case "merged":
      return c.statusSuccess;
    case "open":
      return c.accent;
    default:
      return c.foregroundMuted;
  }
}

/** Lucide icon and color for the CI rollup of the PR's last commit. */
function ciIcon(ci: CiState | undefined, c: Colors) {
  switch (ci) {
    case "passing":
      return { name: "Check", color: c.statusSuccess };
    case "failing":
      return { name: "X", color: c.statusDanger };
    case "pending":
      return { name: "CircleDot", color: c.statusWarning };
    default:
      return { name: "Minus", color: c.foregroundMuted };
  }
}

function Tag({ label, color, icon, onPress }: { label: string; color: string; icon?: string; onPress?(): void }) {
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, borderWidth: 1, borderColor: color, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}>
      {icon ? <Icon name={icon} size={11} color={color} /> : null}
      <Text style={{ color, fontSize: 11 }}>{label}</Text>
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** One row: CI icon, then title, subtitle and a line of tags and links, so it fits a narrow Explorer. */
function Row({ theme, icon, title, subtitle, children }: { theme: PluginTheme; icon: { name: string; color: string }; title: ReactNode; subtitle: ReactNode; children: ReactNode }) {
  const c = theme.colors;
  return (
    <View style={{ flexDirection: "row", gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={icon.name} size={14} color={icon.color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={2} style={{ fontSize: 13, color: c.foregroundMuted }}>
          {title}
        </Text>
        {subtitle}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 5 }}>{children}</View>
      </View>
    </View>
  );
}

/** "name · status age" of a workspace, highlighted when it waits on someone. */
function WorkspaceLine({ theme, workspaceRef }: { theme: PluginTheme; workspaceRef: WorkspaceRef }) {
  const c = theme.colors;
  const workspace = useWorkspace(workspaceRef, (w) => ({ name: w.name, status: w.status, label: w.indicatorLabel, since: w.statusEnteredAt }));
  if (!workspace) return null;
  const color = workspace.status === "failed" ? c.statusDanger : STUCK.has(workspace.status) ? c.statusWarning : c.foregroundMuted;
  const parts = [workspace.name, `${workspace.label ?? workspace.status} ${elapsed(workspace.since)}`.trim()];
  return (
    <Text numberOfLines={2} style={{ fontSize: 11, color, marginTop: 2 }}>
      {parts.join(" · ")}
    </Text>
  );
}

function PrRow({ theme, pr, workspace, navigation }: { theme: PluginTheme; pr: TrackedPr; workspace: WorkspaceRef | undefined; navigation: Navigation }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const status =
    pr.status === "comments"
      ? t("pr.comments", { count: pr.unresolvedComments ?? 0 })
      : pr.status
        ? t(`pr.${pr.status}`)
        : t(pr.error ? "pr.failed" : "pr.unknown");
  const stale = isStale(pr);
  return (
    <Row
      theme={theme}
      icon={ciIcon(pr.ci, c)}
      title={
        <>
          <Text style={{ color: c.foreground }}>
            {pr.repo} #{pr.number}
          </Text>
          {pr.title ? ` ${pr.title}` : ""}
        </>
      }
      subtitle={workspace ? <WorkspaceLine theme={theme} workspaceRef={workspace} /> : null}
    >
      {stale ? (
        <View accessible accessibilityLabel={t("pr.stale", { error: pr.error ?? "" })}>
          <Icon name="TriangleAlert" size={13} color={c.statusWarning} />
        </View>
      ) : null}
      <Tag label={status} color={pr.error && !pr.status ? c.statusWarning : statusColor(pr.status, c)} />
      <Tag label="PR" icon="ExternalLink" color={c.accent} onPress={() => void openExternalUrl(pr.url)} />
      {workspace ? (
        <Tag label={t("pr.workspace")} icon="PanelLeft" color={c.foregroundMuted} onPress={() => navigation?.openWorkspace({ workspaceId: workspace.id })} />
      ) : null}
    </Row>
  );
}

/** Collapsible group header: chevron, status dot, name and count. */
function GroupHeader({ theme, group, count, open, first, onPress }: { theme: PluginTheme; group: PrGroup; count: number; open: boolean; first: boolean; onPress(): void }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9, borderTopWidth: first ? 0 : 1, borderTopColor: c.border }}
    >
      <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={c.foregroundMuted} />
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusColor(group, c) }} />
      <Text style={{ fontSize: 13, fontWeight: "600", color: open ? c.foreground : c.foregroundMuted }}>{t(`pr.${group}`)}</Text>
      <Text style={{ fontSize: 13, color: c.foregroundMuted }}>{count}</Text>
    </Pressable>
  );
}

/**
 * The pinned list: one row per pull request of the workspace, with links to the PR and to the
 * workspace that implements it, grouped by status with at most one group open at a time.
 */
export function PullRequests({
  theme,
  prs,
  agentIds,
  workspaceId,
  navigation,
}: {
  theme: PluginTheme;
  prs: TrackedPr[];
  /** The workspace's agents, oldest first; the oldest stores what the plugin finds, so it never changes hands. */
  agentIds: readonly string[];
  workspaceId: string;
  navigation: Navigation;
}) {
  const { t } = useTranslation(messages);
  const refreshPrs = useRpc(refreshPrsRpc);
  // This workspace's live children, grouped by branch to link each PR to its workspace.
  const byBranch = useWorkspaces({
    // Background workspaces are helpers (advisors, reviewers), not pull request work.
    where: (w) => !w.archivingAt && !w.background && w.parentWorkspace?.id === workspaceId,
    orderBy: ["createdAt", "asc"],
    groupBy: (w) => w.branch ?? NO_BRANCH,
  });
  const named = useWorkspaces({ where: (w) => !w.archivingAt && prs.some((pr) => pr.workspaceId === w.id) });
  const children = byBranch.flatMap((group) => group.items.map((ref) => ({ ref, id: ref.id, branch: group.key === NO_BRANCH ? null : group.key })));
  const refs = new Map([...named, ...children.map((child) => child.ref)].map((ref) => [ref.id, ref]));
  const links = linkWorkspaces(prs, children, new Set(refs.keys()));
  const c = theme.colors;
  const groups = groupPrs(prs);
  const [chosen, setChosen] = useState<PrGroup | null>("open");
  const shown = openGroup(groups.map((g) => g.group), chosen);
  const workspaceIds = children.map((child) => child.id).join(",");

  const agents = agentIds.join(",");

  // Checks right away when the tab opens or the workspaces change. The oldest agent
  // stores the PRs found on workspace branches; every agent's tracked PRs are checked. The server
  // keeps checking on its timer, including after a daemon restart.
  useEffect(() => {
    const ids = agents ? agents.split(",") : [];
    ids.forEach((agentId, index) => {
      const found = index === 0 && workspaceIds ? workspaceIds.split(",") : [];
      refreshPrs({ agentId, workspaceIds: found }).catch(() => undefined);
    });
  }, [agents, workspaceIds]);

  if (prs.length === 0) return null;
  return (
    <Section theme={theme} title={t("pr.title", { count: prs.length })}>
      <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, paddingHorizontal: 10 }}>
        {groups.map(({ group, prs: items }, index) => (
          <View key={group}>
            <GroupHeader theme={theme} group={group} count={items.length} open={group === shown} first={index === 0} onPress={() => setChosen(toggleGroup(group, shown))} />
            {group === shown
              ? items.map((pr) => <PrRow key={pr.id} theme={theme} pr={pr} workspace={refs.get(links.get(pr.id) ?? "")} navigation={navigation} />)
              : null}
          </View>
        ))}
      </View>
    </Section>
  );
}
