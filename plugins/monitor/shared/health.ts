import type { HealthState, Row } from "./rpc";

/** Key of monitors that name no service; they get no row. */
export const NO_SERVICE = "";

/** A rise in error logs needs at least this many in the last hour to call for attention. */
export const MIN_ERRORS = 20;
/** …and this many times the same hour yesterday. */
export const ERROR_RATIO = 2;

/** A monitor as the plugin reads it from Datadog. */
export interface RawMonitor {
  id: number;
  name: string;
  tags: string[];
  state: string;
  since: string | null;
  muted: boolean;
}

/**
 * Environment naming conventions, matched as a whole segment of a service name or `env:` tag:
 * `checkout-prd` and `env:production` are production; `checkout-sbx`, `env:staging` and `env:dev` are not.
 */
const PRODUCTION = /(^|[-_.])(prd|prod|production)([-_.]|$)/i;
const NON_PRODUCTION = /(^|[-_.])(sbx|sandbox|hml|homolog|stg|staging|qa|dev|development)([-_.]|$)/i;
const PRODUCTION_SUFFIXES = ["prd", "prod", "production"] as const;

export const isProductionName = (name: string) => PRODUCTION.test(name);

/** checkout-prd → checkout; x-sandbox → x-sbx, x-homolog → x-hml, x-staging → x-stg, so both spellings are one row. */
export const serviceKey = (service: string) =>
  service
    .replace(/[-_.](prd|prod|production)$/i, "")
    .replace(/[-_.]sandbox$/i, "-sbx")
    .replace(/[-_.]homolog$/i, "-hml")
    .replace(/[-_.]staging$/i, "-stg");

/** A row key and the production service names it may stand for: checkout, checkout-prd… */
export const productionVariants = (key: string) => [key, ...PRODUCTION_SUFFIXES.map((suffix) => `${key}-${suffix}`)];

const tagValue = (tags: readonly string[], name: string) => tags.find((tag) => tag.startsWith(`${name}:`))?.slice(name.length + 1);

/** Lowercase with a hyphen: "checkout-prd", not "Crash-Free" or "panic". */
const SERVICE_LIKE = /^[a-z0-9][a-z0-9_.]*-[a-z0-9_.-]*[a-z0-9]$/;

/**
 * The row of a monitor: its service tag, else the first word of its title that looks like a
 * service ("checkout-prd panic"). A monitor of a non-production environment gets its own row,
 * so sandbox alerts never count as production.
 */
export function monitorKey(monitor: Pick<RawMonitor, "name" | "tags">): string {
  const service = tagValue(monitor.tags, "service") ?? monitor.name.split(/\s+/).find((word) => SERVICE_LIKE.test(word));
  if (!service) return NO_SERVICE;
  const env = tagValue(monitor.tags, "env");
  if (env && NON_PRODUCTION.test(env) && !NON_PRODUCTION.test(service)) return serviceKey(`${serviceKey(service)}-${env}`);
  return serviceKey(service);
}

const isProductionMonitor = (monitor: Pick<RawMonitor, "tags">) => PRODUCTION.test(tagValue(monitor.tags, "env") ?? "");

/** Alert and Warn count only when not muted; No Data alone says nothing about health. */
export function stateOf(monitors: readonly Pick<RawMonitor, "state" | "muted">[]): { state: HealthState; alerts: number; warnings: number } {
  const live = monitors.filter((monitor) => !monitor.muted);
  const alerts = live.filter((monitor) => monitor.state === "Alert").length;
  const warnings = live.filter((monitor) => monitor.state === "Warn").length;
  return { state: alerts ? "alert" : warnings ? "warn" : "ok", alerts, warnings };
}

const rank = (monitor: Pick<RawMonitor, "state" | "muted">) => (monitor.muted ? 10 : 0) + (monitor.state === "Alert" ? 0 : monitor.state === "Warn" ? 1 : 2);

/** Not-OK monitors first by severity, muted ones last. */
export function sortMonitors<T extends Pick<RawMonitor, "state" | "muted">>(monitors: readonly T[]): T[] {
  return monitors.filter((monitor) => monitor.state !== "OK").sort((a, b) => rank(a) - rank(b));
}

/** Error logs well above yesterday: at least MIN_ERRORS and ERROR_RATIO times as many. */
export function errorsRising(lastHour: number | null, yesterday: number | null): boolean {
  if (lastHour === null || lastHour < MIN_ERRORS) return false;
  return !yesterday || lastHour >= yesterday * ERROR_RATIO;
}

/** Last hour over the same hour yesterday; null when there is nothing to compare. */
export function errorRatio(lastHour: number | null, yesterday: number | null): number | null {
  return lastHour !== null && yesterday ? lastHour / yesterday : null;
}

const severity = (state: HealthState) => (state === "alert" ? 0 : state === "warn" ? 1 : 2);

/** One row per service key, from the monitors and the error log counts per Datadog service. */
export function buildRows(
  monitors: readonly RawMonitor[] | null,
  errorsNow: ReadonlyMap<string, number> | null,
  errorsYesterday: ReadonlyMap<string, number> | null,
): Row[] {
  const groups = new Map<string, { monitors: RawMonitor[]; names: Set<string> }>();
  const group = (key: string) => groups.get(key) ?? groups.set(key, { monitors: [], names: new Set() }).get(key)!;
  for (const monitor of monitors ?? []) {
    const key = monitorKey(monitor);
    if (key === NO_SERVICE) continue;
    const entry = group(key);
    entry.monitors.push(monitor);
    const service = tagValue(monitor.tags, "service");
    if (service) entry.names.add(service);
  }
  for (const name of [...(errorsNow?.keys() ?? []), ...(errorsYesterday?.keys() ?? [])]) group(serviceKey(name)).names.add(name);

  const sum = (counts: ReadonlyMap<string, number> | null, names: Set<string>) =>
    counts ? [...names].reduce((total, name) => total + (counts.get(name) ?? 0), 0) : null;
  const rows = [...groups].map(([key, entry]): Row => {
    const { state, alerts, warnings } = monitors ? stateOf(entry.monitors) : { state: "unknown" as const, alerts: 0, warnings: 0 };
    const errorsLastHour = sum(errorsNow, entry.names);
    const errorsYesterdayCount = sum(errorsYesterday, entry.names);
    const top = sortMonitors(entry.monitors.filter((monitor) => !monitor.muted && monitor.state !== "No Data"))[0];
    return {
      key,
      production: [...entry.names].some(isProductionName) || entry.monitors.some(isProductionMonitor),
      state,
      alerts,
      warnings,
      errorsLastHour,
      errorsYesterday: errorsYesterdayCount,
      attention: state === "alert" || state === "warn" || errorsRising(errorsLastHour, errorsYesterdayCount),
      top: top ? { name: top.name, state: top.state, since: top.since } : null,
    };
  });
  return rows.sort(
    (a, b) =>
      Number(b.attention) - Number(a.attention) ||
      Number(b.production) - Number(a.production) ||
      severity(a.state) - severity(b.state) ||
      (b.errorsLastHour ?? 0) - (a.errorsLastHour ?? 0) ||
      a.key.localeCompare(b.key),
  );
}

/** The row keys of a Paseo project, from its Datadog service names. */
export const projectKeys = (services: readonly string[]) => [...new Set(services.map(serviceKey))];

/** Datadog log query for the error logs of some services. */
export const errorLogQuery = (services: readonly string[]) => `service:(${services.join(" OR ")}) status:error`;

const HOUR_MS = 3_600_000;

/** Spreads timeseries buckets over `hours` one-hour slots ending at `now`, oldest first; missing hours are 0. */
export function hourlySlots(points: readonly { time: string; value: number }[], hours: number, now: number): number[] {
  const slots = new Array<number>(hours).fill(0);
  const end = Math.floor(now / HOUR_MS);
  for (const point of points) {
    const index = hours - 1 - (end - Math.floor(Date.parse(point.time) / HOUR_MS));
    if (index >= 0 && index < hours) slots[index] = (slots[index] ?? 0) + point.value;
  }
  return slots;
}

/** "monitors: X", "logs: X" → "monitors, logs: X", so one cause reads once. */
export function groupErrors(errors: readonly string[]): string {
  const byReason = new Map<string, string[]>();
  for (const error of errors) {
    const at = error.indexOf(": ");
    const [label, reason] = at < 0 ? ["", error] : [error.slice(0, at), error.slice(at + 2)];
    byReason.set(reason, [...(byReason.get(reason) ?? []), label].filter(Boolean));
  }
  return [...byReason].map(([reason, labels]) => (labels.length ? `${labels.join(", ")}: ${reason}` : reason)).join("; ");
}
