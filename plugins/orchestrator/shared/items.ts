import { z } from "zod";

/** Agent metadata key that holds the open panel items of one orchestrator agent. */
export const ITEMS_KEY = "orchestrator.items";

/** Open decisions allowed per agent; the tool refuses new ones above this. */
export const MAX_DECISIONS = 20;

export const optionSchema = z.object({
  label: z.string().trim().min(1).max(80).describe("Short name, shown as the answer button."),
  details: z.string().trim().min(1).max(600).describe("What happens if this option is chosen."),
  tradeoffs: z.string().trim().min(1).max(600).describe("What is gained and what is lost."),
});

export const recommendationSchema = z.object({
  option: z.string().trim().min(1).max(80).describe("The label of the recommended option."),
  reason: z.string().trim().min(1).max(400).describe("Why, in one or two sentences."),
});

const scopeSchema = z.string().trim().max(120);

export const decisionSchema = z.object({
  id: z.string(),
  kind: z.literal("decision"),
  question: z.string(),
  scope: scopeSchema.optional(),
  context: z.string(),
  options: z.array(optionSchema),
  recommendation: recommendationSchema,
  createdAt: z.string(),
});

const line = (what: string) =>
  z.string().trim().min(1).max(200).regex(/^[^\r\n]*$/, "one line, no line breaks").describe(what);

/** The fields an agent writes to describe progress; each call replaces the previous status. */
export const statusFields = {
  done: line("What is already done, in one short line."),
  doing: line("What is in progress now, in one short line."),
  next: line("What comes next, in one short line.").optional(),
  blocked: line("What is blocked or needs attention (failing CI, conflict, waiting on someone), in one short line.").optional(),
};

/** One progress summary per agent, rewritten as the work moves. */
export const statusSchema = z.object({
  id: z.literal("status"),
  kind: z.literal("status"),
  ...statusFields,
  updatedAt: z.string(),
});

export const itemSchema = z.discriminatedUnion("kind", [decisionSchema, statusSchema]);

export type Decision = z.output<typeof decisionSchema>;
export type Status = z.output<typeof statusSchema>;
export type Item = z.output<typeof itemSchema>;

/** Tolerant read: drops malformed entries instead of failing the whole list. */
export function readItems(value: unknown): Item[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = itemSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Replaces the agent's status, keeping its decisions. */
export const withStatus = (items: readonly Item[], status: Status): Item[] => [...items.filter((item) => item.kind !== "status"), status];

/** The most recently updated status among the workspace's agents. */
export const latestStatus = (statuses: readonly Status[]): Status | undefined =>
  statuses.reduce<Status | undefined>((latest, status) => (!latest || status.updatedAt > latest.updatedAt ? status : latest), undefined);

/** True once the status is older than `staleMinutes`; 0 never marks it stale. */
export const isStatusStale = (updatedAt: string, staleMinutes: number, now = Date.now()) =>
  staleMinutes > 0 && now - Date.parse(updatedAt) > staleMinutes * 60_000;

/** Prefix of the message sent to the agent when the user answers from the panel. */
export const answerPrefix = (id: string) => `[Decision ${id}]`;

/** Formats the user's answer as the message the orchestrator agent receives. */
export const answerMessage = (decision: Decision, answer: string) =>
  `${answerPrefix(decision.id)} ${decision.question}\nAnswer: ${answer}`;

/**
 * The decision queue: decisions already sent from this screen leave it right away, so a failed
 * removal never holds the next ones back. The chosen one is open, else the oldest.
 */
export function decisionQueue<T extends { key: string }>(decisions: readonly T[], handled: ReadonlySet<string>, chosen: string | null) {
  const pending = decisions.filter((decision) => !handled.has(decision.key));
  const open = pending.some((decision) => decision.key === chosen) ? chosen : (pending[0]?.key ?? null);
  return { pending, open };
}

/** The message the agent receives when the user cancels a decision that is not ready to be made. */
export const cancelMessage = (decision: Decision) =>
  `${answerPrefix(decision.id)} ${decision.question}\nCancelled: the topic is not clear enough to decide yet. Do not act on any option. Ask the agent that raised it (or work it out yourself, if it is yours) to clarify the topic, postpone the decision until it is better defined, then ask again with the clearer context.`;
