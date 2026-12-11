import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspacePanelProps,
  usePaseo,
  useRpc,
  useTranslation,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { answerMessage, cancelMessage, decisionQueue, type Decision } from "../shared/items";
import { mergePrs } from "../shared/pull-requests";
import { removeItemsRpc } from "../shared/rpc";
import { DecisionCard } from "./decision-card";
import { PullRequests } from "./pull-requests";
import { useWorkspaceAgents, type AgentContent } from "./workspace-agents";
import { elapsed, errorText } from "./format";
import { messages } from "./i18n";
import { Card, Muted, Section } from "./ui";


/** Re-renders every minute so "waiting 2h14" keeps counting while nothing else changes. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
}

type Owned<T> = T & { agentId: string };

/** The decisions and updates of every agent in the workspace; answers go back to the agent that asked. */
function WorkspaceItems({ theme, contents }: { theme: PluginTheme; contents: AgentContent[] }) {
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const removeItems = useRpc(removeItemsRpc);
  const owned = contents.flatMap(({ agentId, items }) => items.map((item) => ({ ...item, agentId })));
  const byTime = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
  const all = owned
    .filter((item): item is Owned<Decision> => item.kind === "decision")
    .sort(byTime)
    .map((decision) => ({ ...decision, key: `${decision.agentId}:${decision.id}` }));
  // Sent from here; kept off the queue even when the panel could not remove them.
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<string | null>(null);
  const { pending: decisions, open } = decisionQueue(all, handled, chosen);
  const updates = owned.filter((item) => item.kind === "update").sort(byTime);
  const c = theme.colors;

  /** Sends the message to the decision's agent, then takes the decision off the panel. */
  async function deliver(decision: Owned<Decision> & { key: string }, message: string): Promise<boolean> {
    try {
      await paseo.agents.ref(decision.agentId).send(message);
    } catch (error) {
      toast.error(t("sendFailed", { error: errorText(error) }));
      return false;
    }
    setHandled((current) => new Set(current).add(decision.key));
    try {
      await removeItems({ agentId: decision.agentId, ids: [decision.id] });
    } catch (error) {
      toast.error(t("removeFailed", { error: errorText(error) }));
    }
    return true;
  }

  async function markRead() {
    const byAgent = new Map<string, string[]>();
    for (const update of updates) byAgent.set(update.agentId, [...(byAgent.get(update.agentId) ?? []), update.id]);
    try {
      await Promise.all([...byAgent].map(([agentId, ids]) => removeItems({ agentId, ids })));
    } catch (error) {
      toast.error(t("markReadFailed", { error: errorText(error) }));
    }
  }

  return (
    <View>
      <Section theme={theme} title={t("waiting", { count: decisions.length })} warn={decisions.length > 0}>
        {decisions.length === 0 ? <Muted theme={theme}>{t("nothingPending")}</Muted> : null}
        {/* One decision at a time: the oldest is open, the next opens once it is answered or cancelled. Tapping a collapsed one opens it, so a stuck decision never blocks the rest. */}
        {decisions.map((decision) =>
          decision.key === open ? (
            <DecisionCard
              key={decision.key}
              theme={theme}
              decision={decision}
              onAnswer={(text) => deliver(decision, answerMessage(decision, text))}
              onCancel={() => deliver(decision, cancelMessage(decision))}
            />
          ) : (
            <Pressable key={decision.key} accessibilityRole="button" onPress={() => setChosen(decision.key)}>
              <Card theme={theme}>
                <Text numberOfLines={2} style={{ color: c.foregroundMuted, fontWeight: "600" }}>
                  {decision.question}
                </Text>
                <Muted theme={theme}>{[decision.scope, t("waitingFor", { age: elapsed(decision.createdAt) })].filter(Boolean).join(" · ")}</Muted>
              </Card>
            </Pressable>
          ),
        )}
      </Section>
      <Section theme={theme} title={t("updates", { count: updates.length })}>
        {updates.length === 0 ? <Muted theme={theme}>{t("nothingNew")}</Muted> : null}
        {updates.map((update) => (
          <Card key={`${update.agentId}:${update.id}`} theme={theme}>
            <Text style={{ color: c.foreground }}>{update.text}</Text>
            <Muted theme={theme}>{[update.scope, elapsed(update.createdAt)].filter(Boolean).join(" · ")}</Muted>
          </Card>
        ))}
        {updates.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => void markRead()} style={{ alignSelf: "flex-end" }}>
            <Muted theme={theme}>{t("markRead")}</Muted>
          </Pressable>
        ) : null}
      </Section>
    </View>
  );
}

/** The "Orchestrator" Explorer tab, available in every workspace. */
export function OrchestratorPanel({ theme, workspaceId, navigation }: PluginWorkspacePanelProps) {
  useMinuteTick();
  const name = useWorkspace(workspaceId, (w) => w.name);

  const { agents, contents, readers } = useWorkspaceAgents(workspaceId);
  const c = theme.colors;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: 16 }}>
      <Text style={{ color: c.foreground, fontWeight: "700", fontSize: 15, marginBottom: 14 }}>{name}</Text>
      {readers}
      <PullRequests
        theme={theme}
        prs={mergePrs(contents.map((content) => content.prs))}
        agentIds={agents.map((ref) => ref.id)}
        workspaceId={workspaceId}
        navigation={navigation}
      />
      <WorkspaceItems theme={theme} contents={contents} />
    </ScrollView>
  );
}
