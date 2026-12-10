import {
  buildRows,
  errorLogQuery,
  hourlySlots,
  monitorKey,
  productionVariants,
  serviceKey,
  sortMonitors,
  stateOf,
  type RawMonitor,
} from "../shared/health";
import type { Overview, Report } from "../shared/rpc";
import type { Settings } from "../shared/settings";
import { countsByService, timeseries, toMonitors, totalCount, type RawLogs } from "./datadog";
import type { Pup } from "./pup";

/** Used for links when `pup auth status` cannot tell the site. */
export const DEFAULT_SITE = "datadoghq.com";

interface Entry<T> {
  at: number;
  value: Promise<T>;
}

const LOG_STORAGE = ["--storage", "indexes"];

/**
 * Reads service health from Datadog and caches it, so the open tabs of every workspace share
 * one monitor list and one pair of error counts per refresh period.
 */
export class Health {
  private readonly cache = new Map<string, Entry<unknown>>();

  constructor(
    private settings: Settings,
    private pup: Pup,
  ) {}

  /** New settings or login: everything is read again. */
  configure(settings: Settings, pup: Pup) {
    this.settings = settings;
    this.pup = pup;
    this.cache.clear();
  }

  /** One refresh period, a little shorter so a client timer always finds fresh data. */
  private get ttl() {
    return Math.max(60_000, this.settings.refreshMinutes * 60_000 - 15_000);
  }

  /** Caches a load for `ttl`; concurrent callers share the same promise. */
  private memo<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key) as Entry<T> | undefined;
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = load();
    this.cache.set(key, { at: Date.now(), value });
    // A failure is not kept: the next call asks again.
    value.catch(() => {
      if (this.cache.get(key)?.value === value) this.cache.delete(key);
    });
    return value;
  }

  /** Drops every cached answer except the site, which does not change with a refresh. */
  private forget(force: boolean) {
    if (!force) return;
    for (const key of [...this.cache.keys()]) if (key !== "site") this.cache.delete(key);
  }

  private monitors(): Promise<RawMonitor[]> {
    return this.memo("monitors", this.ttl, async () => toMonitors(await this.pup(["monitors", "list", "--limit", "1000"])));
  }

  private site(): Promise<string> {
    return this.memo("site", Infinity, async () => {
      const status = (await this.pup(["auth", "status"])) as { site?: string };
      return status.site || DEFAULT_SITE;
    });
  }

  private aggregate(query: string, extra: string[]): Promise<RawLogs> {
    return this.pup(["logs", "aggregate", "--query", query, "--compute", "count", ...extra, ...LOG_STORAGE]) as Promise<RawLogs>;
  }

  /** Error logs per Datadog service in a window, one call for every service. */
  private errorsByService(from: string, to: string): Promise<Map<string, number>> {
    return this.memo(`errors:${from}:${to}`, this.ttl, async () =>
      countsByService(await this.aggregate("status:error", ["--group-by", "service", "--limit", "500", "--from", from, "--to", to])),
    );
  }

  /** Error logs of some services: last hour, same hour yesterday, and per hour over the last day. */
  private async logs(services: string[]) {
    const query = errorLogQuery(services);
    const [lastHour, sameHourYesterday, series] = await Promise.all([
      this.aggregate(query, ["--from", "1h", "--to", "now"]),
      this.aggregate(query, ["--from", "25h", "--to", "24h"]),
      this.aggregate(query, ["--from", "24h", "--interval", "1h"]),
    ]);
    return { lastHour: totalCount(lastHour), sameHourYesterday: totalCount(sameHourYesterday), hourly: hourlySlots(timeseries(series), 24, Date.now()) };
  }

  /** Runs one part of an answer; a failure is recorded in `errors` and reads as null. */
  private part(errors: string[]) {
    return <T>(label: string, load: () => Promise<T>) =>
      load().catch((error: unknown) => {
        errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
  }

  overview(force = false): Promise<Overview> {
    this.forget(force);
    return this.memo("overview", this.ttl, async () => {
      const errors: string[] = [];
      const part = this.part(errors);
      const [monitors, now, yesterday] = await Promise.all([
        part("monitors", () => this.monitors()),
        part("logs", () => this.errorsByService("1h", "now")),
        part("logs yesterday", () => this.errorsByService("25h", "24h")),
      ]);
      return { checkedAt: new Date().toISOString(), rows: buildRows(monitors, now, yesterday), errors };
    });
  }

  report(key: string, force = false): Promise<Report> {
    this.forget(force);
    return this.memo(`report:${key}`, this.ttl, () => this.build(key));
  }

  private async build(key: string): Promise<Report> {
    const errors: string[] = [];
    const part = this.part(errors);
    // The services seen in the last overview, plus the production names the key stands for.
    const seen = await this.errorsByService("1h", "now").catch(() => new Map<string, number>());
    const services = [...new Set([...productionVariants(key), ...[...seen.keys()].filter((name) => serviceKey(name) === key)])];
    const [all, logs, site] = await Promise.all([
      part("monitors", () => this.monitors()),
      part("logs", () => this.logs(services)),
      this.site().catch(() => DEFAULT_SITE),
    ]);
    const base = `https://${site}`;
    const mine = all?.filter((monitor) => monitorKey(monitor) === key) ?? null;
    return {
      key,
      services,
      checkedAt: new Date().toISOString(),
      state: mine ? stateOf(mine).state : "unknown",
      links: {
        monitors: `${base}/monitors/manage?q=${encodeURIComponent(key)}`,
        logs: `${base}/logs?query=${encodeURIComponent(errorLogQuery(services))}`,
      },
      monitors: mine ? sortMonitors(mine).map(({ tags: _tags, ...monitor }) => ({ ...monitor, url: `${base}/monitors/${monitor.id}` })) : null,
      logs,
      errors,
    };
  }
}
