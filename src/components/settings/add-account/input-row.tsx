import { SETTINGS_CONTROL_SURFACE_CLASS } from "@/components/settings/shared/settings-surface";
import { LabeledInputRow } from "@/design-system";

export const ADD_ACCOUNT_LABEL_COLUMN_CLASS = "sm:w-40 sm:shrink-0";

export type AddAccountInputControl = {
  label: string;
  name: string;
  value: string;
  placeholder?: string;
  type?: string;
  autoComplete?: "url" | "username" | "current-password" | "off";
  onChange: (value: string) => void;
  disabled: boolean;
  errorText?: string;
};

export function AddAccountInputRow({ control }: { control: AddAccountInputControl }) {
  return (
    <LabeledInputRow
      label={control.label}
      name={control.name}
      type={control.type}
      autoComplete={control.autoComplete}
      value={control.value}
      onChange={control.onChange}
      placeholder={control.placeholder}
      labelClassName={ADD_ACCOUNT_LABEL_COLUMN_CLASS}
      inputClassName={SETTINGS_CONTROL_SURFACE_CLASS}
      disabled={control.disabled}
      errorText={control.errorText}
    />
  );
}
