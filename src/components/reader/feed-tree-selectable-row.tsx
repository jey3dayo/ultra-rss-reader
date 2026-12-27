import { cn } from "cn";
import type { CSSProperties, ReactNode, Ref } from "react";
import { SidebarSelectionIndicator } from "./sidebar-selection-indicator";

type FeedTreeSelectableRowProps = {
  rowClassName?: string;
  rowStyle?: CSSProperties;
  rowProps?: Record<string, string>;
  rowRef?: Ref<HTMLDivElement>;
  selected: boolean;
  selectedIndicatorProps?: Record<string, string>;
  selectedIndicatorClassName?: string;
  leadingControl?: ReactNode;
  leadingControlAnchorProps?: Record<string, string>;
  leadingControlAnchorClassName?: string;
  children: ReactNode;
};

export function FeedTreeSelectableRow({
  rowClassName,
  rowStyle,
  rowProps,
  rowRef,
  selected,
  selectedIndicatorProps,
  selectedIndicatorClassName,
  leadingControl,
  leadingControlAnchorProps,
  leadingControlAnchorClassName,
  children,
}: FeedTreeSelectableRowProps) {
  return (
    <div ref={rowRef} className={cn("relative", rowClassName)} style={rowStyle} {...rowProps}>
      {selected ? (
        <SidebarSelectionIndicator
          {...selectedIndicatorProps}
          className={cn("left-[var(--feed-tree-rail-offset)] z-0", selectedIndicatorClassName)}
        />
      ) : null}
      {leadingControl ? (
        <div
          className={cn(
            "pointer-events-none absolute inset-y-0 left-[var(--feed-tree-rail-offset)] z-10 flex -translate-x-1/2 items-center",
            leadingControlAnchorClassName,
          )}
          {...leadingControlAnchorProps}
        >
          <div className="pointer-events-auto">{leadingControl}</div>
        </div>
      ) : null}
      {children}
    </div>
  );
}
