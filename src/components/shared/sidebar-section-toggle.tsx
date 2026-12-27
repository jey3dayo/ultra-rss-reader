import { ContextMenu } from "@base-ui/react/context-menu";
import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { SIDEBAR_RIGHT_RAIL_CLASS_NAME } from "./sidebar-right-rail";

type SidebarSectionToggleProps = {
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  className?: string;
  panelId?: string;
  contextMenu?: ReactNode;
};

export const sidebarSectionLabelClassName = "system-micro text-[var(--sidebar-foreground-tertiary)]";

const toggleButtonClassName =
  "motion-disclosure-trigger flex w-full items-center justify-between rounded-lg px-1.5 py-1.5 text-sidebar-foreground select-none transition-[background-color,color] duration-150 hover:bg-surface-1/72 hover:text-sidebar-foreground focus-visible:bg-[var(--sidebar-hover-surface)] focus-visible:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none";

function openContextMenuFromKeyboard(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) {
    return;
  }
  const { currentTarget } = event;
  event.preventDefault();
  const { left, bottom } = currentTarget.getBoundingClientRect();
  currentTarget.dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left, clientY: bottom }),
  );
}

export function SidebarSectionToggle({
  label,
  isOpen,
  onToggle,
  className,
  panelId,
  contextMenu,
}: SidebarSectionToggleProps) {
  const toggle = (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      aria-controls={panelId}
      className={cn(toggleButtonClassName, className)}
    >
      <span className={sidebarSectionLabelClassName}>{label}</span>
      <span className={SIDEBAR_RIGHT_RAIL_CLASS_NAME}>
        {/* Lucide's chevron path leaves ~3px of padding at size-3.5; the translate aligns the glyph's right edge with the count column. */}
        <ChevronDown
          className={cn(
            "motion-disclosure-icon size-3.5 translate-x-[3px] text-sidebar-foreground/54",
            !isOpen && "-rotate-90",
          )}
        />
      </span>
    </button>
  );

  if (!contextMenu) {
    return toggle;
  }

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={toggle} onKeyDown={openContextMenuFromKeyboard} />
      {contextMenu}
    </ContextMenu.Root>
  );
}
