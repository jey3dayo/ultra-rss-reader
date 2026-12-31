import { cn } from "cn";
import { type ReactNode, useId } from "react";
import { LabeledControlRow } from "@/components/shared/labeled-control-row";
import { SelectOptionItems, SelectOptionValue } from "@/components/shared/select-option-content";
import { createSelectValueChangeHandler } from "@/components/shared/select-value-change-handler";
import { Select, SelectTrigger } from "@/components/ui/select";
import type { OptionWithLabel } from "@/lib/ui/options";
import { AppSelectPopup } from "./app-select-popup";

export type LabeledSelectRowProps = {
  labelId?: string;
  settingsControlId?: string;
  label: string;
  description?: string;
  labelAccessory?: ReactNode;
  name: string;
  value: string;
  options: readonly OptionWithLabel[];
  onChange: (value: string) => void;
  requireOptionPress?: boolean;
  disabled?: boolean;
  open?: boolean;
  layout?: "default" | "container";
  rowClassName?: string;
  labelClassName?: string;
  triggerClassName?: string;
  popupClassName?: string;
};

export function LabeledSelectRow({
  labelId,
  settingsControlId,
  label,
  description,
  labelAccessory,
  name,
  value,
  options,
  onChange,
  requireOptionPress = false,
  disabled,
  open,
  layout,
  rowClassName,
  labelClassName,
  triggerClassName,
  popupClassName,
}: LabeledSelectRowProps) {
  const generatedLabelId = useId();
  const resolvedLabelId = labelId ?? generatedLabelId;
  const handleValueChange = createSelectValueChangeHandler({
    disabled,
    onChange,
  });

  return (
    <LabeledControlRow
      label={label}
      description={description}
      labelAccessory={labelAccessory}
      labelId={resolvedLabelId}
      className={rowClassName}
      layout={layout}
      labelClassName={cn("whitespace-nowrap", labelClassName)}
    >
      <Select
        name={name}
        value={value}
        onValueChange={(next, details) => {
          if (requireOptionPress && details.reason !== "item-press") {
            details.cancel();
            return;
          }
          handleValueChange(next);
        }}
        disabled={disabled}
        open={open}
      >
        <SelectTrigger
          aria-labelledby={resolvedLabelId}
          data-settings-control={settingsControlId}
          className={cn("w-full sm:w-auto sm:max-w-full", triggerClassName)}
        >
          <SelectOptionValue options={options} />
        </SelectTrigger>
        <AppSelectPopup className={popupClassName}>
          <SelectOptionItems options={options} />
        </AppSelectPopup>
      </Select>
    </LabeledControlRow>
  );
}
