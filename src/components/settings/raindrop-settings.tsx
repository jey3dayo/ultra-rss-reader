import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LabeledInputRow } from "@/design-system";
import { hasTauriRuntime } from "@/lib/window/window-chrome";
import { useUiStore } from "@/stores/ui-store";
import { useRaindropToken } from "./hooks/use-raindrop-token";
import { SettingsActionButton } from "./shared/settings-action-button";
import { SettingsSection } from "./shared/settings-section";
import { SETTINGS_CONTROL_SURFACE_CLASS, SETTINGS_SECTION_PADDING_CLASS } from "./shared/settings-surface";

export function RaindropSettings() {
  const { t } = useTranslation("settings");
  const desktop = hasTauriRuntime();
  return (
    <SettingsSection
      heading={t("raindrop.heading")}
      surface="flat"
      className={`mt-5 ${SETTINGS_SECTION_PADDING_CLASS}`}
      note={desktop ? t("raindrop.note") : t("raindrop.unavailable")}
    >
      {desktop && <RaindropTokenForm />}
    </SettingsSection>
  );
}

function RaindropTokenForm() {
  const { t: tc } = useTranslation("common");
  const { t } = useTranslation("settings");
  const { draft, setDraft, saved, busy, error, update, retry } = useRaindropToken();
  const showConfirm = useUiStore((s) => s.showConfirm);
  if (saved === null) {
    return busy ? (
      <span role="status">{tc("loading")}</span>
    ) : (
      <div className="flex items-center gap-2">
        <span role="alert" className="text-sm text-state-danger-foreground">
          {t("raindrop.storage_error")}
        </span>
        <SettingsActionButton size="compact" onClick={retry}>
          {t("raindrop.retry")}
        </SettingsActionButton>
      </div>
    );
  }
  return (
    <>
      <LabeledInputRow
        label={t("raindrop.token")}
        type="password"
        autoComplete="off"
        inputClassName={SETTINGS_CONTROL_SURFACE_CLASS}
        value={draft}
        onChange={setDraft}
        disabled={busy}
        actionLabel={saved ? t("raindrop.replace") : tc("save")}
        actionDisabled={busy || !draft.trim()}
        onAction={() => void update("save")}
        errorText={error && t(`raindrop.${error}`)}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span role="status" className="mr-auto text-xs text-foreground-soft">
          {saved ? t("raindrop.saved") : t("raindrop.unset")}
        </span>
        <SettingsActionButton size="compact" tone="subtle" disabled={busy} onClick={() => void update("link")}>
          {t("raindrop.link")}
          <ExternalLink className="ml-1 size-3.5" />
        </SettingsActionButton>
        {saved && (
          <SettingsActionButton
            size="compact"
            tone="danger"
            disabled={busy}
            onClick={() =>
              showConfirm(t("raindrop.confirm"), () => update("remove"), {
                actionLabel: t("raindrop.remove"),
                variant: "destructive",
              })
            }
          >
            {t("raindrop.remove")}
          </SettingsActionButton>
        )}
      </div>
    </>
  );
}
