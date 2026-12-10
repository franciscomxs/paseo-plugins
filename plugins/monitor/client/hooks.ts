import { useRpc, useSettings, useWorkspace } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { projectKeys } from "../shared/health";
import { overviewRpc, reportRpc } from "../shared/rpc";
import { defaultSettings, servicesFor, settingsDefinition } from "../shared/settings";

function useValues() {
  const settings = useSettings(settingsDefinition);
  return settings.status === "ready" ? settings.values : defaultSettings;
}

/** Refresh period from the plugin settings, in milliseconds. */
export function useRefreshMs() {
  return useValues().refreshMinutes * 60_000;
}

/** The workspace's project name; null outside a git project. */
export function useProject(workspaceId: string) {
  return useWorkspace(workspaceId, (w) => (w.projectKind === "git" ? w.projectDisplayName : null)) ?? null;
}

/** The overview row keys of the workspace's project. */
export function useProjectKeys(workspaceId: string): string[] {
  const project = useProject(workspaceId);
  const { serviceMap } = useValues();
  return project ? projectKeys(servicesFor(project, serviceMap)) : [];
}

const overviewKey = ["monitor", "overview"] as const;
const reportKey = (key: string | null) => ["monitor", "report", key] as const;

export function useOverview() {
  const getOverview = useRpc(overviewRpc);
  const refetchInterval = useRefreshMs();
  return useQuery({ queryKey: overviewKey, queryFn: () => getOverview({ force: false }), refetchInterval, staleTime: refetchInterval });
}

export function useReport(key: string | null) {
  const getReport = useRpc(reportRpc);
  const refetchInterval = useRefreshMs();
  return useQuery({
    queryKey: reportKey(key),
    queryFn: () => getReport({ key: key ?? "", force: false }),
    enabled: key !== null,
    refetchInterval,
    staleTime: refetchInterval,
  });
}

/** The Refresh button: skips the server cache and puts the answers in the queries. */
export function useForceRefresh(keys: readonly string[]) {
  const getOverview = useRpc(overviewRpc);
  const getReport = useRpc(reportRpc);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const overview = await getOverview({ force: true });
      client.setQueryData(overviewKey, overview);
      for (const key of keys) client.setQueryData(reportKey(key), await getReport({ key, force: false }));
    },
  });
}
