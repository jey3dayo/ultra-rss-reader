import { CloudflareAccessControl } from "@/components/settings/shared/cloudflare-access-control";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_CONTROL_SURFACE_CLASS } from "@/components/settings/shared/settings-surface";
import { FormActionButtons, LabeledSelectRow, type LabeledSelectRowProps } from "@/design-system";
import { ADD_ACCOUNT_LABEL_COLUMN_CLASS, type AddAccountInputControl, AddAccountInputRow } from "./input-row";

export type AddAccountCredentialsSection = {
  heading: string;
  serverUrl?: AddAccountInputControl;
  credential: AddAccountInputControl;
  password: AddAccountInputControl;
  cloudflareAccess?: {
    label: string;
    description: string;
    enabled: boolean;
    onChange: (enabled: boolean) => void;
    disabled: boolean;
    clientId: AddAccountInputControl;
    clientSecret: AddAccountInputControl;
  };
};

type AddAccountFormSelectControl = Pick<LabeledSelectRowProps, "label" | "name" | "value" | "options" | "onChange"> & {
  disabled: boolean;
};

type AddAccountFormSelectRowProps = {
  control: AddAccountFormSelectControl;
};

type AddAccountFormViewProps = {
  title: string;
  accountHeading: string;
  accountType: AddAccountFormSelectControl;
  accountName: AddAccountInputControl;
  credentialsSection?: AddAccountCredentialsSection;
  errorMessage?: string | null;
  submitLabel: string;
  submittingLabel: string;
  cancelLabel: string;
  submitting: boolean;
  onSubmit: () => void;
  onCancel: () => void;
};

function AddAccountSelectRow({ control }: AddAccountFormSelectRowProps) {
  return (
    <LabeledSelectRow
      label={control.label}
      name={control.name}
      value={control.value}
      options={control.options}
      onChange={control.onChange}
      disabled={control.disabled}
      triggerClassName={SETTINGS_CONTROL_SURFACE_CLASS}
    />
  );
}

export function AddAccountFormView({
  title,
  accountHeading,
  accountType,
  accountName,
  credentialsSection,
  errorMessage,
  submitLabel,
  submittingLabel,
  cancelLabel,
  submitting,
  onSubmit,
  onCancel,
}: AddAccountFormViewProps) {
  return (
    <SettingsContentLayout title={title} maxWidthClassName="max-w-[640px]" contentTestId="add-account-form-layout">
      <form
        action={() => {
          onSubmit();
        }}
        className="space-y-4"
      >
        <SettingsSection heading={accountHeading}>
          <AddAccountSelectRow control={accountType} />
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

        {errorMessage ? <SettingsErrorCard message={errorMessage} ariaLive="assertive" /> : null}

        <FormActionButtons
          cancelLabel={cancelLabel}
          submitLabel={submitLabel}
          submittingLabel={submittingLabel}
          loading={submitting}
          submitDisabled={submitting}
          cancelDisabled={submitting}
          onCancel={onCancel}
          submitType="submit"
        />
      </form>
    </SettingsContentLayout>
  );
}
