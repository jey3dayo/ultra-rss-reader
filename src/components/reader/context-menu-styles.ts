import { cn } from "cn";

const popup =
  "motion-popup-surface min-w-[200px] rounded-2xl border border-border/75 bg-popover p-1.5 text-sm font-normal text-popover-foreground shadow-elevation-3 outline-none";

const itemBase =
  "flex min-h-8 w-full cursor-default items-center rounded-md py-1.5 outline-none data-disabled:pointer-events-none data-disabled:text-foreground-soft data-highlighted:bg-surface-1/88 data-highlighted:text-foreground touch:min-h-11 [&_svg]:text-foreground-soft";

export const contextMenuStyles = {
  positioner: "z-50",
  popup,
  articlePopup: cn(
    popup,
    "min-w-[min(200px,var(--available-width))] max-w-[var(--available-width)] max-h-[var(--available-height)] overflow-y-auto overscroll-contain [overflow-wrap:anywhere]",
  ),
  submenuPopup: cn(
    popup,
    "min-w-[min(200px,var(--available-width))] max-w-[min(18rem,var(--available-width))] max-h-[var(--available-height)] overflow-y-auto overscroll-contain",
  ),
  item: cn(itemBase, "px-3"),
  indentedItem: cn(itemBase, "pr-3 pl-6"),
  destructiveItem:
    "flex min-h-8 w-full cursor-default items-center rounded-md px-3 py-1.5 text-state-danger-foreground outline-none data-disabled:pointer-events-none data-disabled:opacity-60 data-highlighted:bg-state-danger-surface touch:min-h-11",
  groupLabel: "truncate px-3 pt-2 pb-1 text-xs font-medium text-foreground-soft",
  separator: "my-1 h-px bg-border",
};
