import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const settingsDefinition = defineSettings({
  id: "monitor",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Named pup session (`pup auth login --org <name>`); empty uses pup's default session. */
    org: z.string().default(""),
    /** Lines of "project = service, service"; projects not listed use their own name. */
    serviceMap: z.array(z.string()).default([]),
    /** Minutes between checks while the tab is open. */
    refreshMinutes: z.number().int().min(1).max(1440).default(5),
  }),
});

export type Settings = z.output<typeof settingsDefinition.schema>;

export const defaultSettings: Settings = settingsDefinition.schema.parse({});

/** The Datadog service names of a Paseo project: its line in the map, or the project name. */
export function servicesFor(project: string, serviceMap: readonly string[]): string[] {
  for (const line of serviceMap) {
    const [key, value] = line.split("=", 2);
    if (key?.trim() !== project || value === undefined) continue;
    return value.split(",").map((name) => name.trim()).filter(Boolean);
  }
  return [project];
}

/** Map lines that are not "project = service, …". */
export function invalidMapLines(serviceMap: readonly string[]): string[] {
  return serviceMap.filter((line) => line.trim() && !/^[^=]+=\s*[^,\s][^=]*$/.test(line));
}
