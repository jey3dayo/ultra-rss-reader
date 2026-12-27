import { createContext, type ReactNode, useContext } from "react";
import { ContextMenu } from "@/design-system/context-menu";
import { contextMenuStyles } from "./context-menu-styles";

export type ContextMenuBoundary = Pick<DOMRectReadOnly, "x" | "y" | "width" | "height">;

const ContextMenuBoundaryContext = createContext<ContextMenuBoundary | null>(null);

export function ContextMenuBoundaryProvider({
  boundary,
  children,
}: {
  boundary: ContextMenuBoundary | null;
  children: ReactNode;
}) {
  return <ContextMenuBoundaryContext.Provider value={boundary}>{children}</ContextMenuBoundaryContext.Provider>;
}

// Submenus inherit the parent menu boundary so they flip inside a pane instead of
// crossing into adjacent panes that can host native surfaces above HTML popups.
export function ContextSubmenuPositioner({ children }: { children: ReactNode }) {
  const boundary = useContext(ContextMenuBoundaryContext);

  return (
    <ContextMenu.Positioner
      className={contextMenuStyles.positioner}
      collisionBoundary={boundary ?? undefined}
      collisionPadding={8}
      collisionAvoidance={{ side: "flip", align: "flip", fallbackAxisSide: "none" }}
    >
      {children}
    </ContextMenu.Positioner>
  );
}
