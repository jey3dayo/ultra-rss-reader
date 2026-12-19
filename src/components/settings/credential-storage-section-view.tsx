import { cn } from "cn";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";
import { PHRASE_AWARE_TEXT_CLASS_NAME } from "@/constants";
import { LabeledSelectRow, SurfaceCard } from "@/design-system";
import type { OptionWithLabel } from "@/lib/ui/options";

type CredentialStorageSectionViewProps = {
  heading: string;
  label: string;
  description: string;
  osKeychainLabel: string;
  localFileLabel: string;
  devFileNotice: string;
  localFileWarning: string;
  storage: string | null;
  loaded: boolean;
  loadErrorMessage?: string | null;
  configurable: boolean;
  saving: boolean;
  errorMessage?: string | null;
  cleanupNotice?: string | null;
  onStorageChange: (next: string) => void;
};

export function CredentialStorageSectionView({
  heading,
  label,
  description,
  osKeychainLabel,
  localFileLabel,
  devFileNotice,
  localFileWarning,
  storage,
  loaded,
  loadErrorMessage,
  configurable,
  saving,
  errorMessage,
  cleanupNotice,
  onStorageChange,
}: CredentialStorageSectionViewProps) {
  if (loadErrorMessage) {
    return (
      <SettingsSection heading={heading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
        <SurfaceCard variant="info" tone="danger" padding="compact" role="alert">
          <p className="text-sm leading-[1.5]">{loadErrorMessage}</p>
        </SurfaceCard>
      </SettingsSection>
    );
  }

  if (!loaded || storage === null) {
    return null;
  }

  if (!configurable) {
    return (
      <SettingsSection heading={heading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
        <SurfaceCard variant="info" tone="warning" padding="compact">
          <p className={cn("text-sm leading-[1.5]", PHRASE_AWARE_TEXT_CLASS_NAME)}>{devFileNotice}</p>
        </SurfaceCard>
      </SettingsSection>
    );
  }

  const options: OptionWithLabel[] = [
    { value: "os_keychain", label: osKeychainLabel },
    { value: "local_file", label: localFileLabel },
  ];

  return (
    <SettingsSection heading={heading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
      <p className="text-(length:--font-size-sm) leading-[1.5] text-foreground-soft">{description}</p>
      <SurfaceCard variant="info" tone={storage === "local_file" ? "warning" : "subtle"} padding="compact">
        <p className={cn("text-sm leading-[1.5]", PHRASE_AWARE_TEXT_CLASS_NAME)}>{localFileWarning}</p>
      </SurfaceCard>
      <LabeledSelectRow
        label={label}
        name="credential_storage"
        value={storage}
        options={options}
        onChange={onStorageChange}
        disabled={saving}
        triggerClassName="sm:min-w-[220px]"
      />
      {errorMessage && <SettingsErrorCard message={errorMessage} />}
      {cleanupNotice && (
        <SurfaceCard variant="info" tone="warning" padding="compact" role="status">
          <p className="text-sm leading-[1.5]">{cleanupNotice}</p>
        </SurfaceCard>
      )}
    </SettingsSection>
  );
}
