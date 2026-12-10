import { type PluginSurfaceProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Platform, Text, View } from "react-native";
import { invalidMapLines, settingsDefinition, type Settings } from "../shared/settings";
import { messages } from "./i18n";

/** Digits only, clamped to the schema's 1–1440 range. */
const toMinutes = (text: string) => Math.min(1440, Math.max(1, Number.parseInt(text.replace(/\D/g, ""), 10) || 1));

const toLines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(settingsDefinition);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  // The map is edited as raw text so blank lines survive while typing.
  const [mapText, setMapText] = useState<string | null>(null);

  if (settings.status !== "ready") {
    return <Text style={{ color: theme.colors.foregroundMuted }}>{settings.status === "loading" ? "…" : settings.error}</Text>;
  }

  const values = draft ?? settings.values;
  const edit = (patch: Partial<Settings>) => {
    setSaved(false);
    setDraft({ ...values, ...patch });
  };
  const invalid = invalidMapLines(values.serviceMap);
  const locked = settings.saving;

  async function save() {
    if (settings.status !== "ready") return;
    // The list order is set from the tab: keep the saved one, not the one from when the draft began.
    if (await settings.save({ ...values, projectOrder: settings.values.projectOrder }, settings.revision)) {
      setDraft(null);
      setMapText(null);
      setSaved(true);
    }
  }

  return (
    <View>
      <SettingsSection title={t("settings.datadog")}>
        <SettingsCard>
          <SettingsInput
            label={t("settings.org")}
            hint={t("settings.orgHint")}
            initialValue={values.org}
            disabled={locked}
            onChangeText={(org) => edit({ org: org.trim() })}
          />
          <SettingsRow
            label={t("settings.services")}
            hint={t("settings.servicesHint")}
            error={invalid.length ? t("settings.invalid", { lines: invalid.join(", ") }) : null}
          >
            <TextInput
              multiline
              editable={!locked}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="checkout = checkout-api, checkout-worker"
              value={mapText ?? values.serviceMap.join("\n")}
              onChangeText={(text) => {
                setMapText(text);
                edit({ serviceMap: toLines(text) });
              }}
              style={{
                color: theme.colors.foreground,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 8,
                padding: 8,
                minHeight: 80,
                fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
              }}
            />
          </SettingsRow>
          <SettingsInput
            label={t("settings.refresh")}
            hint={t("settings.refreshHint")}
            initialValue={String(values.refreshMinutes)}
            disabled={locked}
            onChangeText={(text) => edit({ refreshMinutes: toMinutes(text) })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsCard>
        <SettingsAction
          label={saved ? t("settings.saved") : ""}
          error={settings.saveError}
          actionLabel={t("settings.save")}
          disabled={!draft || settings.saving}
          onPress={() => void save()}
        />
      </SettingsCard>
    </View>
  );
}
