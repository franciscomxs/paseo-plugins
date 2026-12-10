import type { RawMonitor } from "../shared/health";

/** The part of a `pup logs aggregate` answer the plugin reads. `c0` is the first `--compute`. */
export type RawLogs = {
  data?: { buckets?: { by?: Record<string, unknown>; computes?: { c0?: number | { time: string; value: number }[] } }[] };
};

/** The fields the plugin uses from Datadog's monitor object. */
export function toMonitor(raw: unknown): RawMonitor {
  const m = raw as {
    id: number;
    name?: string;
    tags?: string[];
    overall_state?: string;
    overall_state_modified?: string | null;
    matching_downtimes?: { active?: boolean }[];
    options?: { silenced?: Record<string, unknown> | null };
  };
  const downtime = (m.matching_downtimes ?? []).some((downtime) => downtime.active);
  const silenced = Object.keys(m.options?.silenced ?? {}).length > 0;
  return {
    id: m.id,
    name: m.name ?? String(m.id),
    tags: m.tags ?? [],
    state: m.overall_state ?? "Unknown",
    since: m.overall_state_modified ?? null,
    muted: downtime || silenced,
  };
}

/** The monitors of a `pup monitors list` answer; anything but a list reads as none. */
export const toMonitors = (raw: unknown): RawMonitor[] => (Array.isArray(raw) ? raw.map(toMonitor) : []);

/** The single count of an ungrouped aggregate; 0 when there is none. */
export function totalCount(raw: RawLogs): number {
  const value = raw.data?.buckets?.[0]?.computes?.c0;
  return typeof value === "number" ? value : 0;
}

/** The counts of an aggregate grouped by service. */
export function countsByService(raw: RawLogs): Map<string, number> {
  const counts = new Map<string, number>();
  for (const bucket of raw.data?.buckets ?? []) {
    const service = bucket.by?.service;
    const value = bucket.computes?.c0;
    if (typeof service === "string" && typeof value === "number") counts.set(service, value);
  }
  return counts;
}

/** The points of an ungrouped aggregate with `--interval`. */
export function timeseries(raw: RawLogs): { time: string; value: number }[] {
  const points = raw.data?.buckets?.[0]?.computes?.c0;
  return Array.isArray(points) ? points : [];
}
