import type { ReactNode } from "react";
import { SidebarSectionShell } from "@/design-system";

type SidebarFeedSectionViewProps = {
  title: string;
  panelId: string;
  isOpen: boolean;
  onToggle: () => void;
  contextMenu?: ReactNode;
};

export function SidebarFeedSection({ title, panelId, isOpen, onToggle, contextMenu }: SidebarFeedSectionViewProps) {
  return (
    <SidebarSectionShell
      title={title}
      panelId={panelId}
      isOpen={isOpen}
      onToggle={onToggle}
      contextMenu={contextMenu}
    />
  );
}
