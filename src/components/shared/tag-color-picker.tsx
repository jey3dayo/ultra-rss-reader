import { cn } from "cn";
import { Check, X } from "lucide-react";
import { type KeyboardEvent, useId, useRef } from "react";

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const NAVIGATION_KEYS = new Set(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]);

type PickerDensity = "default" | "compact";

type TagColorPickerProps = {
  label?: string;
  color: string | null;
  colorOptions: readonly string[];
  noColorLabel: string;
  optionAriaLabel: (color: string) => string;
  density?: PickerDensity;
  showNoColorOption?: boolean;
  disabled?: boolean;
  onChange: (value: string | null) => void;
};

type DensityClasses = {
  root: string;
  swatch: string;
  selectedIcon: string;
  noColorIcon: string;
};

function getDensityClasses(density: PickerDensity): DensityClasses {
  if (density === "compact") {
    return {
      root: "@container space-y-2",
      swatch: "size-8",
      selectedIcon: "size-3",
      noColorIcon: "size-3",
    };
  }
  return {
    root: "space-y-3",
    swatch: "size-11",
    selectedIcon: "size-4",
    noColorIcon: "size-3.5",
  };
}

function getRadiogroupClassName(density: PickerDensity, showNoColorOption: boolean): string {
  return cn(
    "flex flex-wrap items-center",
    density === "compact" ? "gap-1.5" : "gap-2",
    density === "compact" && showNoColorOption && "@max-sm:max-w-48",
  );
}

type PickerOptions = {
  resolvedColor: string | null;
  radioValues: readonly (string | null)[];
  colorRadioValues: readonly string[];
  checkedIndex: number;
};

function resolvePickerOptions(
  color: string | null,
  colorOptions: readonly string[],
  showNoColorOption: boolean,
): PickerOptions {
  const normalizedColor = normalizePickerColor(color);
  const uniqueColorOptions = normalizeUniquePickerColors(colorOptions);
  const resolvedColor =
    !showNoColorOption && normalizedColor === null && uniqueColorOptions.length > 0
      ? uniqueColorOptions[0]
      : normalizedColor;
  const radioValues: Array<string | null> = [];
  if (showNoColorOption) {
    radioValues.push(null);
  }
  if (normalizedColor !== null && !uniqueColorOptions.includes(normalizedColor)) {
    radioValues.push(normalizedColor);
  }
  radioValues.push(...uniqueColorOptions);
  return {
    resolvedColor,
    radioValues,
    colorRadioValues: radioValues.filter((value): value is string => value !== null),
    checkedIndex: Math.max(radioValues.indexOf(resolvedColor), 0),
  };
}

function resolveKeyboardTargetIndex(key: string, checkedIndex: number, optionCount: number): number | null {
  if (!NAVIGATION_KEYS.has(key)) {
    return null;
  }
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return optionCount - 1;
  }
  const direction = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
  return (checkedIndex + direction + optionCount) % optionCount;
}

type NoColorOptionProps = {
  label: string;
  radioName: string;
  checked: boolean;
  tabbable: boolean;
  disabled: boolean;
  swatchClassName: string;
  iconClassName: string;
  inputRef: (node: HTMLInputElement | null) => void;
  onSelect: () => void;
};

function NoColorOption({
  label,
  radioName,
  checked,
  tabbable,
  disabled,
  swatchClassName,
  iconClassName,
  inputRef,
  onSelect,
}: NoColorOptionProps) {
  return (
    <label className="cursor-pointer" title={label}>
      <input
        ref={inputRef}
        type="radio"
        name={radioName}
        checked={checked}
        aria-label={label}
        className="peer sr-only"
        disabled={disabled}
        tabIndex={tabbable ? 0 : -1}
        onChange={onSelect}
      />
      <span
        className={cn(
          "motion-interactive-surface flex items-center justify-center rounded-full border bg-surface-1 text-foreground-soft peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring",
          swatchClassName,
          disabled && "cursor-not-allowed opacity-50",
          checked
            ? "border-border-strong bg-surface-2 text-foreground shadow-[var(--tag-color-selected-shadow)]"
            : "border-border/70 hover:border-border-strong hover:bg-surface-2 hover:text-foreground",
        )}
      >
        <X aria-hidden="true" className={iconClassName} strokeWidth={1.8} />
      </span>
    </label>
  );
}

type ColorOptionProps = {
  option: string;
  label: string;
  radioName: string;
  checked: boolean;
  tabbable: boolean;
  disabled: boolean;
  swatchClassName: string;
  iconClassName: string;
  inputRef: (node: HTMLInputElement | null) => void;
  onSelect: () => void;
};

function ColorOption({
  option,
  label,
  radioName,
  checked,
  tabbable,
  disabled,
  swatchClassName,
  iconClassName,
  inputRef,
  onSelect,
}: ColorOptionProps) {
  return (
    <label className="cursor-pointer" title={label}>
      <input
        ref={inputRef}
        type="radio"
        name={radioName}
        checked={checked}
        aria-label={label}
        className="peer sr-only"
        disabled={disabled}
        tabIndex={tabbable ? 0 : -1}
        onChange={onSelect}
      />
      <span
        className={cn(
          "motion-interactive-surface relative flex items-center justify-center rounded-full border-2 peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring",
          swatchClassName,
          disabled && "cursor-not-allowed opacity-50",
          checked
            ? "border-white/90 shadow-[var(--tag-color-selected-shadow)]"
            : "border-border/60 hover:border-border-strong",
        )}
        style={{ backgroundColor: option }}
      >
        {checked ? (
          <Check className={cn(iconClassName, "text-white drop-shadow-[var(--tag-color-check-shadow)]")} />
        ) : null}
      </span>
    </label>
  );
}

export function TagColorPicker({
  label,
  color,
  colorOptions,
  noColorLabel,
  optionAriaLabel,
  density = "default",
  showNoColorOption = true,
  disabled = false,
  onChange,
}: TagColorPickerProps) {
  const labelId = useId();
  const radioName = useId();
  const radioRefs = useRef<Array<HTMLInputElement | null>>([]);
  const { resolvedColor, radioValues, colorRadioValues, checkedIndex } = resolvePickerOptions(
    color,
    colorOptions,
    showNoColorOption,
  );
  const classes = getDensityClasses(density);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const targetIndex = resolveKeyboardTargetIndex(event.key, checkedIndex, radioValues.length);
    if (targetIndex === null) {
      return;
    }
    event.preventDefault();
    if (disabled) {
      return;
    }
    onChange(radioValues[targetIndex] ?? null);
    radioRefs.current[targetIndex]?.focus();
  };

  return (
    <div className={classes.root}>
      {label ? (
        <span id={labelId} className="block text-sm font-medium text-foreground-soft">
          {label}
        </span>
      ) : null}
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        aria-labelledby={label ? labelId : undefined}
        tabIndex={-1}
        className={getRadiogroupClassName(density, showNoColorOption)}
        onKeyDown={handleKeyDown}
      >
        {showNoColorOption ? (
          <NoColorOption
            label={noColorLabel}
            radioName={radioName}
            checked={resolvedColor === null}
            tabbable={!disabled && checkedIndex === 0}
            disabled={disabled}
            swatchClassName={classes.swatch}
            iconClassName={classes.noColorIcon}
            inputRef={(node) => {
              radioRefs.current[0] = node;
            }}
            onSelect={() => onChange(null)}
          />
        ) : null}
        {colorRadioValues.map((option, optionIndex) => {
          const optionPosition = showNoColorOption ? optionIndex + 1 : optionIndex;
          return (
            <ColorOption
              key={option}
              option={option}
              label={optionAriaLabel(option)}
              radioName={radioName}
              checked={resolvedColor === option}
              tabbable={!disabled && checkedIndex === optionPosition}
              disabled={disabled}
              swatchClassName={classes.swatch}
              iconClassName={classes.selectedIcon}
              inputRef={(node) => {
                radioRefs.current[optionPosition] = node;
              }}
              onSelect={() => onChange(option)}
            />
          );
        })}
      </div>
    </div>
  );
}

function normalizePickerColor(color: string | null): string | null {
  if (color === null) {
    return null;
  }
  const trimmedColor = color.trim();
  return HEX_COLOR_PATTERN.test(trimmedColor) ? trimmedColor.toLowerCase() : null;
}

function normalizeUniquePickerColors(colors: readonly string[]): string[] {
  const uniqueColors: string[] = [];
  const seenColors = new Set<string>();

  for (const color of colors) {
    const normalizedColor = normalizePickerColor(color);
    if (normalizedColor === null || seenColors.has(normalizedColor)) {
      continue;
    }
    seenColors.add(normalizedColor);
    uniqueColors.push(normalizedColor);
  }

  return uniqueColors;
}
