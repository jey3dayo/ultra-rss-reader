import { cva } from "class-variance-authority";
import type { RefObject } from "react";
import { LabeledInputRow, LabeledSelectRow, StackedInputField, StackedSelectField } from "@/design-system";
import type { OptionWithLabel } from "@/lib/ui/options";

export const NEW_FOLDER_VALUE = "__new__";
const FOLDER_OPTION_VALUE_PREFIX = "folder:";

export type FolderSelectOption = OptionWithLabel;

export type FolderSelectViewProps = {
  labelId?: string;
  label: string;
  value: string;
  options: FolderSelectOption[];
  canCreateFolder: boolean;
  disabled: boolean;
  isCreatingFolder: boolean;
  newFolderOptionLabel: string;
  newFolderLabel: string;
  newFolderName: string;
  newFolderPlaceholder: string;
  onValueChange: (value: string) => void;
  onNewFolderNameChange: (value: string) => void;
  newFolderInputRef?: RefObject<HTMLInputElement | null>;
  layout?: "stacked" | "inline";
  compact?: boolean;
};

const FOLDER_SELECT_INLINE_LABEL_CLASS_NAME =
  "mb-0 whitespace-nowrap font-sans text-(length:--font-size-sm) leading-[1.35] font-medium text-[color:var(--form-row-label)] lg:pt-0";
const FOLDER_SELECT_INLINE_FIELD_CLASS_NAME = "w-full bg-surface-1/78 shadow-none";
const FOLDER_SELECT_INLINE_POPUP_CLASS_NAME = "w-[var(--anchor-width)]";

const inlineRowVariants = cva("", {
  variants: {
    compact: {
      false:
        "grid min-h-[52px] grid-cols-1 items-start gap-y-2.5 border-b-0 py-2.5 sm:grid-cols-[minmax(8.5rem,12rem)_minmax(0,1fr)] sm:items-center sm:gap-x-8 sm:gap-y-3 [&>div]:sm:flex [&>div]:sm:items-center [&>div]:sm:justify-end",
      true: "grid min-h-10 grid-cols-1 items-start gap-y-1.5 border-b-0 py-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-center sm:gap-x-5 lg:grid-cols-[8.5rem_minmax(0,1fr)] lg:items-center lg:gap-x-5 [&>div]:sm:flex [&>div]:sm:items-center [&>div]:sm:justify-end",
    },
  },
});

const inlineControlVariants = cva("sm:ml-auto", {
  variants: {
    compact: {
      false: "sm:w-[20rem] sm:max-w-[20rem]",
      true: "sm:w-[17rem] sm:max-w-[17rem]",
    },
  },
});

const inlineTriggerVariants = cva(FOLDER_SELECT_INLINE_FIELD_CLASS_NAME, {
  variants: {
    compact: {
      false: "sm:w-[20rem]",
      true: "sm:w-[17rem] lg:w-[17rem]",
    },
  },
});

function encodeFolderOptionValue(value: string) {
  return value === "" ? value : `${FOLDER_OPTION_VALUE_PREFIX}${value}`;
}

function decodeFolderSelectValue(value: string) {
  if (value === NEW_FOLDER_VALUE || value === "") {
    return value;
  }

  return value.startsWith(FOLDER_OPTION_VALUE_PREFIX) ? value.slice(FOLDER_OPTION_VALUE_PREFIX.length) : value;
}

export function FolderSelectView({
  labelId,
  label,
  value,
  options,
  canCreateFolder,
  disabled,
  isCreatingFolder,
  newFolderOptionLabel,
  newFolderLabel,
  newFolderName,
  newFolderPlaceholder,
  onValueChange,
  onNewFolderNameChange,
  newFolderInputRef,
  layout = "stacked",
  compact = false,
}: FolderSelectViewProps) {
  const hasSelectedValue = value !== "" && value !== NEW_FOLDER_VALUE;
  const hasSelectedOption = options.some((option) => option.value === value);
  const resolvedOptions = [...options, ...(hasSelectedValue && !hasSelectedOption ? [{ value, label: value }] : [])];
  const selectOptions = [
    ...resolvedOptions.map((option) => ({
      value: encodeFolderOptionValue(option.value),
      label: option.label,
    })),
    ...(canCreateFolder ? [{ value: NEW_FOLDER_VALUE, label: newFolderOptionLabel }] : []),
  ];
  const selectedValue =
    isCreatingFolder && value === NEW_FOLDER_VALUE ? NEW_FOLDER_VALUE : encodeFolderOptionValue(value);
  const handleSelectChange = (nextValue: string) => onValueChange(decodeFolderSelectValue(nextValue));

  if (layout === "inline") {
    const rowClassName = inlineRowVariants({ compact });

    return (
      <>
        <LabeledSelectRow
          labelId={labelId}
          label={label}
          name="feed-folder"
          value={selectedValue}
          options={selectOptions}
          onChange={handleSelectChange}
          disabled={disabled}
          rowClassName={rowClassName}
          labelClassName={FOLDER_SELECT_INLINE_LABEL_CLASS_NAME}
          triggerClassName={inlineTriggerVariants({ compact })}
          popupClassName={FOLDER_SELECT_INLINE_POPUP_CLASS_NAME}
        />

        {canCreateFolder && isCreatingFolder && (
          <LabeledInputRow
            label={newFolderLabel}
            inputRef={newFolderInputRef}
            name="new-folder-name"
            type="text"
            value={newFolderName}
            onChange={onNewFolderNameChange}
            placeholder={newFolderPlaceholder}
            rowClassName={rowClassName}
            labelClassName={FOLDER_SELECT_INLINE_LABEL_CLASS_NAME}
            controlClassName={inlineControlVariants({ compact })}
            inputClassName={FOLDER_SELECT_INLINE_FIELD_CLASS_NAME}
            disabled={disabled}
          />
        )}
      </>
    );
  }

  return (
    <>
      <StackedSelectField
        labelId={labelId}
        label={label}
        name="feed-folder"
        value={selectedValue}
        options={selectOptions}
        onChange={handleSelectChange}
        disabled={disabled}
        triggerClassName="mt-1 w-full"
      />

      {canCreateFolder && isCreatingFolder && (
        <StackedInputField
          label={newFolderLabel}
          inputRef={newFolderInputRef}
          name="new-folder-name"
          type="text"
          value={newFolderName}
          onChange={onNewFolderNameChange}
          placeholder={newFolderPlaceholder}
          inputClassName="mt-1"
          disabled={disabled}
        />
      )}
    </>
  );
}
