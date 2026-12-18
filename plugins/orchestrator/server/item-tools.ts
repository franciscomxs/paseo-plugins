import { defineAgentTool, type AgentToolResult } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  MAX_DECISIONS,
  answerPrefix,
  optionSchema,
  recommendationSchema,
  statusFields,
  withStatus,
  type Decision,
  type Item,
  type Status,
} from "../shared/items";
import type { ListStore } from "./list-store";

/** Short, readable id; the timestamp part keeps it unique within one agent. */
const newId = () =>
  `d-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;

const scope = z.string().trim().max(120).optional().describe('Where it applies, e.g. "PROJ-123 · api #42".');

const listDecisions = (items: Item[]) => {
  const decisions = items.filter((item) => item.kind === "decision");
  return decisions.length ? decisions.map((item) => `${item.id}: ${item.question}`).join("\n") : "no open decisions";
};

/** Returns an error message, or null when the decision is consistent. */
export function validateDecision(options: Decision["options"], recommended: string): string | null {
  const labels = options.map((option) => option.label);
  if (new Set(labels).size !== labels.length) return "option labels must be unique";
  if (!labels.includes(recommended)) return `recommendation.option must be one of: ${labels.join(", ")}`;
  return null;
}

export function createItemTools(store: ListStore<Item>) {
  const requestDecision = defineAgentTool({
    name: "orq_request_decision",
    title: "Request a decision from the user",
    description:
      "Pins a pending decision to the orchestrator panel, highlighted, until the user answers. Use it whenever you need a decision from the user instead of only asking in chat. " +
      "Every decision carries the context, 2 to 4 options with details and trade-offs, and your recommendation. " +
      `The answer arrives as a user message starting with "[Decision <id>]"; answering from the panel removes the item. ` +
      "If the user answers directly in chat, call orq_resolve with the id. Write every field in the user's language.",
    input: z.object({
      question: z.string().trim().min(1).max(300).describe("Short, self-contained question."),
      scope,
      context: z.string().trim().min(1).max(2000).describe("What is going on and why this decision came up, in 2 to 4 sentences."),
      options: z.array(optionSchema).min(2).max(4),
      recommendation: recommendationSchema,
    }),
    async execute(input, { agent, paseo }) {
      const invalid = validateDecision(input.options, input.recommendation.option);
      if (invalid) return { text: invalid, isError: true };
      const decision: Decision = { id: newId(), kind: "decision", ...input, createdAt: new Date().toISOString() };
      const added = await store.mutate(paseo, agent.id, (items) => {
        const open = items.filter((item) => item.kind === "decision").length;
        return open >= MAX_DECISIONS ? { entries: null, result: false } : { entries: [...items, decision], result: true };
      });
      if (!added) return { text: `Too many open decisions (${MAX_DECISIONS}). Resolve some with orq_resolve first.`, isError: true };
      return { text: `Decision ${decision.id} pinned to the panel. The answer will arrive as "${answerPrefix(decision.id)} ...".` };
    },
  });

  const setStatus = defineAgentTool({
    name: "orq_set_status",
    title: "Set the progress summary",
    description:
      "Rewrites the short progress summary shown in the orchestrator panel: what is done, what is in progress, what comes next and what is blocked. " +
      "Each call replaces the previous summary, so write the whole picture, not only the latest event. " +
      "Call it when something changes (a PR opened, merged or reviewed, failing CI, a conflict, a blocker, work finished); never when nothing changed. " +
      "One short line per field. Blocked names the blocker briefly (e.g. \"web #902 CI\") without repeating the review or CI details the PR list already shows. Write in the user's language.",
    input: z.object(statusFields),
    async execute(input, { agent, paseo }) {
      const status: Status = { id: "status", kind: "status", ...input, updatedAt: new Date().toISOString() };
      await store.mutate(paseo, agent.id, (items) => ({ entries: withStatus(items, status), result: null }));
      return { text: "Progress summary updated." };
    },
  });

  const resolve = defineAgentTool({
    name: "orq_resolve",
    title: "Resolve a panel item",
    description: "Removes from the panel a decision already resolved outside it, e.g. when the user answered directly in chat.",
    input: z.object({ id: z.string().min(1) }),
    async execute({ id }, { agent, paseo }) {
      return store.mutate<AgentToolResult>(paseo, agent.id, (items) => {
        // Only decisions: the progress summary is rewritten with orq_set_status, never resolved.
        const rest = items.filter((item) => item.kind !== "decision" || item.id !== id);
        if (rest.length < items.length) return { entries: rest, result: { text: `Decision ${id} resolved.` } };
        return { entries: null, result: { text: `Decision ${id} not found. Open decisions:\n${listDecisions(items)}`, isError: true } };
      });
    },
  });

  return [requestDecision, setStatus, resolve];
}
