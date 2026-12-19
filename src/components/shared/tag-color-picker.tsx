import { cn } from "cn";
import { Check, X } from "lucide-react";
import { type KeyboardEvent, useId, useRef } from "react";

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

type TagColorPickerProps = {
  label?: string;
  color: string | null;
  colorOptions: readonly string[];
  noColorLabel: string;
  optionAriaLabel: (color: string) => string;
  density?: "default" | "compact";
  showNoColorOption?: boolean;
  disabled?: boolean;
  onChange: (value: string | null) => void;
};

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
  const normalizedColor = normalizePickerColor(color);
  const uniqueColorOptions = normalizeUniquePickerColors(colorOptions);
  const resolvedColor =
    !showNoColorOption && normalizedColor === null && uniqueColorOptions.length > 0
      ? uniqueColorOptions[0]
      : normalizedColor;
  const radioValues = [
    ...(showNoColorOption ? [null] : []),
    ...(normalizedColor !== null && !uniqueColorOptions.includes(normalizedColor) ? [normalizedColor] : []),
    ...uniqueColorOptions,
  ] as const;
  const colorRadioValues = radioValues.filter((value): value is string => value !== null);
  const selectedIndex = radioValues.indexOf(resolvedColor);
  const checkedIndex = Math.max(selectedIndex, 0);
  const selectByIndex = (index: number, shouldFocus = false) => {
    if (disabled) {
      return;
    }
    onChange(radioValues[index] ?? null);
    if (shouldFocus) {
      radioRefs.current[index]?.focus();
    }
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }

    event.preventDefault();
    if (event.key === "Home") {
      selectByIndex(0, true);
      return;
    }
    if (event.key === "End") {
      selectByIndex(radioValues.length - 1, true);
      return;
    }

    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    selectByIndex((checkedIndex + direction + radioValues.length) % radioValues.length, true);
  };
  const swatchClassName = density === "compact" ? "size-8" : "size-11";
  const selectedIconClassName = density === "compact" ? "size-3" : "size-4";
  const noColorIconClassName = density === "compact" ? "size-3" : "size-3.5";

  return (
    <div className={cn(density === "compact" ? "@container space-y-2" : "space-y-3")}>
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
        className={cn(
          "flex flex-wrap items-center",
          density === "compact" ? "gap-1.5" : "gap-2",
          density === "compact" && showNoColorOption && "@max-sm:max-w-48",
        )}
        onKeyDown={handleKeyDown}
      >
        {showNoColorOption ? (
          <label className="cursor-pointer" title={noColorLabel}>
            <input
              ref={(node) => {
                radioRefs.current[0] = node;
              }}
              type="radio"
              name={radioName}
              checked={resolvedColor === null}
              aria-label={noColorLabel}
              className="peer sr-only"
              disabled={disabled}
              tabIndex={!disabled && checkedIndex === 0 ? 0 : -1}
              onChange={() => onChange(null)}
            />
            <span
              className={cn(
                "motion-interactive-surface flex items-center justify-center rounded-full border bg-surface-1 text-foreground-soft peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring",
                swatchClassName,
                disabled && "cursor-not-allowed opacity-50",
                resolvedColor === null
                  ? "border-border-strong bg-surface-2 text-foreground shadow-[var(--tag-color-selected-shadow)]"
                  : "border-border/70 hover:border-border-strong hover:bg-surface-2 hover:text-foreground",
              )}
            >
              <X aria-hidden="true" className={noColorIconClassName} strokeWidth={1.8} />
            </span>
          </label>
        ) : null}
        {colorRadioValues.map((option, optionIndex) => (
          <label key={option} className="cursor-pointer" title={optionAriaLabel(option)}>
            <input
              ref={(node) => {
                radioRefs.current[showNoColorOption ? optionIndex + 1 : optionIndex] = node;
              }}
              type="radio"
              name={radioName}
              checked={resolvedColor === option}
              aria-label={optionAriaLabel(option)}
              className="peer sr-only"
              disabled={disabled}
              tabIndex={!disabled && checkedIndex === (showNoColorOption ? optionIndex + 1 : optionIndex) ? 0 : -1}
              onChange={() => onChange(option)}
            />
            <span
              className={cn(
                "motion-interactive-surface relative flex items-center justify-center rounded-full border-2 peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring",
                swatchClassName,
                disabled && "cursor-not-allowed opacity-50",
                resolvedColor === option
                  ? "border-white/90 shadow-[var(--tag-color-selected-shadow)]"
                  : "border-border/60 hover:border-border-strong",
              )}
              style={{ backgroundColor: option }}
            >
              {resolvedColor === option ? (
                <Check
                  className={cn(selectedIconClassName, "text-white drop-shadow-[var(--tag-color-check-shadow)]")}
                />
              ) : null}
            </span>
          </label>
        ))}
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
