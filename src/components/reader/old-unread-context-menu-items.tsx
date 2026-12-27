import { ChevronRight } from "lucide-react";
import { ContextMenu } from "@/design-system/context-menu";
import type { ContextMenuActionId } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";
import { ContextSubmenuPositioner } from "./context-submenu-positioner";

const OLD_UNREAD_DAY_PRESETS = [7, 30, 90] as const;

export type OldUnreadDayPreset = (typeof OLD_UNREAD_DAY_PRESETS)[number];

type OldUnreadContextMenuItemsProps = {
  disabled?: boolean;
  actionId: ContextMenuActionId;
  dayActionId: ContextMenuActionId;
  label: string;
  dayLabel: (days: OldUnreadDayPreset) => string;
  onSelect: (days: OldUnreadDayPreset) => void;
};

export function OldUnreadContextMenuItems({
  disabled,
  actionId,
  dayActionId,
  label,
  dayLabel,
  onSelect,
}: OldUnreadContextMenuItemsProps) {
  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger disabled={disabled} data-action-id={actionId} className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{label}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextSubmenuPositioner>
          <ContextMenu.Popup className={contextMenuStyles.submenuPopup}>
            {OLD_UNREAD_DAY_PRESETS.map((days) => (
              <ContextMenu.Item
                key={days}
                data-action-id={dayActionId}
                data-action-value={String(days)}
                className={contextMenuStyles.item}
                onClick={() => onSelect(days)}
              >
                {dayLabel(days)}
              </ContextMenu.Item>
            ))}
          </ContextMenu.Popup>
        </ContextSubmenuPositioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
