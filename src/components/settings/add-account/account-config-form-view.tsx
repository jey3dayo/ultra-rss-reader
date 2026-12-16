import { cn } from "cn";
import { ChevronLeft } from "lucide-react";
import { CloudflareAccessControl } from "@/components/settings/shared/cloudflare-access-control";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_DIVIDER_CLASS } from "@/components/settings/shared/settings-surface";
import { FormActionButtons, SurfaceCard } from "@/design-system";
import type { AddAccountCredentialsSection } from "./form-view";
import { ADD_ACCOUNT_LABEL_COLUMN_CLASS, type AddAccountInputControl, AddAccountInputRow } from "./input-row";
import type { ServicePresentation } from "./services";

type AccountConfigFormViewProps = {
  title: string;
  backLabel: string;
  backAriaLabel: string;
  serviceSummary?: ServicePresentation;
  accountHeading: string;
  accountName: AddAccountInputControl;
  credentialsSection?: AddAccountCredentialsSection;
  errorMessage?: string | null;
  cancelLabel: string;
  submitLabel: string;
  submittingLabel: string;
  setupProgressNote?: string;
  submitting: boolean;
  submitDisabled?: boolean;
  onBack: () => void;
  onCancel: () => void;
  onSubmit: () => void;
};

export function AccountConfigFormView({
  title,
  backLabel,
  backAriaLabel,
  serviceSummary,
  accountHeading,
  accountName,
  credentialsSection,
  errorMessage,
  cancelLabel,
  submitLabel,
  submittingLabel,
  setupProgressNote,
  submitting,
  submitDisabled = false,
  onBack,
  onCancel,
  onSubmit,
}: AccountConfigFormViewProps) {
  return (
    <div className="p-6">
      <div
        className={cn("mb-5 grid grid-cols-[auto_1fr_auto] items-center gap-3 border-b pb-4", SETTINGS_DIVIDER_CLASS)}
      >
        <SettingsActionButton
          type="button"
          tone="subtle"
          size="compact"
          onClick={onBack}
          disabled={submitting}
          aria-label={backAriaLabel}
          className="gap-0.5 justify-self-start bg-transparent px-2 text-sm shadow-none"
        >
          <ChevronLeft className="size-4" />
          {backLabel}
        </SettingsActionButton>
        <h2 className="text-center font-sans text-[19px] font-medium tracking-[-0.02em] text-foreground">{title}</h2>
        <div aria-hidden="true" className="size-8 justify-self-end" />
      </div>

      {serviceSummary && (
        <SurfaceCard variant="info" tone="subtle" padding="compact" className="mb-4">
          <div className="flex items-center gap-3">
            <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-md", serviceSummary.iconBg)}>
              <serviceSummary.icon className="size-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <span>{serviceSummary.name}</span>
              </div>
              <div className="text-xs leading-[1.45] text-foreground-soft">{serviceSummary.description}</div>
            </div>
          </div>
        </SurfaceCard>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (submitting || submitDisabled) {
            return;
          }
          onSubmit();
        }}
        className="space-y-4"
      >
        <SettingsSection heading={accountHeading}>
          <AddAccountInputRow control={accountName} />
        </SettingsSection>

        {credentialsSection && (
          <SettingsSection heading={credentialsSection.heading}>
            {credentialsSection.serverUrl && <AddAccountInputRow control={credentialsSection.serverUrl} />}
            <AddAccountInputRow control={credentialsSection.credential} />
            <AddAccountInputRow control={credentialsSection.password} />
            {credentialsSection.cloudflareAccess && (
              <>
                <CloudflareAccessControl
                  mode="add"
                  label={credentialsSection.cloudflareAccess.label}
                  description={credentialsSection.cloudflareAccess.description}
                  checked={credentialsSection.cloudflareAccess.enabled}
                  onChange={credentialsSection.cloudflareAccess.onChange}
                  disabled={credentialsSection.cloudflareAccess.disabled}
                  labelClassName={ADD_ACCOUNT_LABEL_COLUMN_CLASS}
                />
                {credentialsSection.cloudflareAccess.enabled && (
                  <>
                    <AddAccountInputRow control={credentialsSection.cloudflareAccess.clientId} />
                    <AddAccountInputRow control={credentialsSection.cloudflareAccess.clientSecret} />
                  </>
                )}
              </>
            )}
          </SettingsSection>
        )}

        {errorMessage ? (
          <SettingsErrorCard key={errorMessage} message={errorMessage} ariaLive="assertive" animate />
        ) : null}

        {setupProgressNote && (
          <p role="status" className="text-sm text-foreground-soft">
            {setupProgressNote}
          </p>
        )}

        <FormActionButtons
          cancelLabel={cancelLabel}
          submitLabel={submitLabel}
          submittingLabel={submittingLabel}
          loading={submitting}
          submitDisabled={submitting || submitDisabled}
          cancelDisabled={submitting}
          onCancel={onCancel}
          submitType="submit"
        />
      </form>
    </div>
  );
}
