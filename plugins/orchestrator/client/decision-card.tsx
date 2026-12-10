import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Decision } from "../shared/items";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Button, Card, Muted } from "./ui";

/** One pending decision, fully open: context, selectable options with details and trade-offs, recommendation, answers. */
export function DecisionCard({
  theme,
  decision,
  onAnswer,
}: {
  theme: PluginTheme;
  decision: Decision;
  /** Resolves true once the answer reached the agent. */
  onAnswer(answer: string): Promise<boolean>;
}) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // After a delivered answer, never offer to answer again, even if removing the card failed.
  const [sent, setSent] = useState(false);
  const recommended = decision.recommendation.option;
  // The recommended option always comes first and starts selected.
  const options = [...decision.options].sort((a, b) => Number(b.label === recommended) - Number(a.label === recommended));
  const [selected, setSelected] = useState<string | null>(recommended);

  async function answer(text: string) {
    if (pending || sent || !text.trim()) return;
    setPending(true);
    try {
      setSent(await onAnswer(text.trim()));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card theme={theme} warn>
      <Text style={{ color: c.foreground, fontWeight: "600" }}>{decision.question}</Text>
      <Muted theme={theme}>{[decision.scope, t("waitingFor", { age: elapsed(decision.createdAt) })].filter(Boolean).join(" · ")}</Muted>
      <Label theme={theme}>{t("context")}</Label>
      <Text style={{ color: c.foreground, fontSize: 13, lineHeight: 19 }}>{decision.context}</Text>
      <Label theme={theme}>{t("options")}</Label>
      <View style={{ gap: 6 }}>
        {options.map((option) => {
          const isSelected = option.label === selected;
          const selectable = !sent && !pending && draft === null;
          return (
            <Pressable
              key={option.label}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected, disabled: !selectable }}
              disabled={!selectable}
              onPress={() => setSelected(option.label)}
              style={{
                borderWidth: 1,
                borderColor: isSelected ? c.accent : c.border,
                borderRadius: 8,
                padding: 8,
                gap: 2,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {/* A fixed-size drawn radio: text glyphs differ in size and shift the layout. */}
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: isSelected ? c.accent : c.foregroundMuted,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: isSelected ? c.accent : "transparent" }} />
                </View>
                <Text style={{ flex: 1, color: c.foreground, fontSize: 13, fontWeight: "600" }}>{option.label}</Text>
              </View>
              <Text style={{ color: c.foreground, fontSize: 13 }}>{option.details}</Text>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("tradeoffs", { text: option.tradeoffs })}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={{ color: c.foreground, fontSize: 13, marginVertical: 8 }}>
        <Text style={{ color: c.statusWarning }}>{t("recommend", { option: recommended })}</Text> {decision.recommendation.reason}
      </Text>

      {sent ? (
        <Muted theme={theme}>{t("answerSent")}</Muted>
      ) : draft === null ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
          <Button
            theme={theme}
            label={t("confirm")}
            primary
            disabled={pending || selected === null}
            onPress={() => selected && void answer(selected)}
          />
          <Button theme={theme} label={t("reply")} disabled={pending} onPress={() => setDraft("")} />
        </View>
      ) : (
        <View style={{ gap: 6, marginTop: 4 }}>
          <TextInput
            autoFocus
            multiline
            value={draft}
            onChangeText={setDraft}
            placeholder={t("replyPlaceholder")}
            placeholderTextColor={c.foregroundMuted}
            style={{ color: c.foreground, borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 8, minHeight: 60 }}
          />
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Button theme={theme} label={t("send")} primary disabled={pending || !draft.trim()} onPress={() => void answer(draft)} />
            <Button theme={theme} label={t("cancel")} disabled={pending} onPress={() => setDraft(null)} />
          </View>
        </View>
      )}
    </Card>
  );
}

function Label({ theme, children }: { theme: PluginTheme; children: string }) {
  return (
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, letterSpacing: 0.5, textTransform: "uppercase", marginTop: 10, marginBottom: 4 }}>
      {children}
    </Text>
  );
}
