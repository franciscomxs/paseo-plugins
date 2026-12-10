import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const healthStates = ["alert", "warn", "ok", "unknown"] as const;
export type HealthState = (typeof healthStates)[number];

export const monitorSchema = z.object({
  id: z.number(),
  name: z.string(),
  /** Datadog's overall state: Alert, Warn, No Data, OK… */
  state: z.string(),
  /** When the state last changed, ISO time. */
  since: z.string().nullable(),
  muted: z.boolean(),
  url: z.string(),
});
export type MonitorView = z.output<typeof monitorSchema>;

export const rowSchema = z.object({
  /** Service name without its production suffix: checkout and checkout-prd are one row. */
  key: z.string(),
  production: z.boolean(),
  state: z.enum(healthStates),
  alerts: z.number(),
  warnings: z.number(),
  errorsLastHour: z.number().nullable(),
  errorsYesterday: z.number().nullable(),
  attention: z.boolean(),
  /** The most severe unmuted monitor that is not OK. */
  top: z.object({ name: z.string(), state: z.string(), since: z.string().nullable() }).nullable(),
});
export type Row = z.output<typeof rowSchema>;

export const overviewSchema = z.object({
  checkedAt: z.string(),
  /** Attention first, production before the rest, then by errors. */
  rows: z.array(rowSchema),
  errors: z.array(z.string()),
});
export type Overview = z.output<typeof overviewSchema>;

export const reportSchema = z.object({
  key: z.string(),
  /** Datadog service names whose error logs are counted. */
  services: z.array(z.string()),
  checkedAt: z.string(),
  state: z.enum(healthStates),
  links: z.object({ monitors: z.string(), logs: z.string().nullable() }),
  /** Monitors of the row that are not OK, muted ones last. */
  monitors: z.array(monitorSchema).nullable(),
  logs: z
    .object({
      lastHour: z.number(),
      sameHourYesterday: z.number(),
      /** Error logs per hour over the last 24 hours, oldest first. */
      hourly: z.array(z.number()),
    })
    .nullable(),
  /** Parts that could not be read, with the reason. */
  errors: z.array(z.string()),
});
export type Report = z.output<typeof reportSchema>;

/** Every service with monitors or error logs. `force` skips the daemon's cache. */
export const overviewRpc = defineRpc({
  name: "health.overview",
  input: z.object({ force: z.boolean().default(false) }),
  output: overviewSchema,
});

/** The details of one row. `force` skips the daemon's cache. */
export const reportRpc = defineRpc({
  name: "health.report",
  input: z.object({ key: z.string(), force: z.boolean().default(false) }),
  output: reportSchema,
});
