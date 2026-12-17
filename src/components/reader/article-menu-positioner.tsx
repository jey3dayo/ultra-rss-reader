import { type ReactNode, type RefObject, useCallback, useState } from "react";
import { ContextMenu } from "@/design-system/context-menu";
import { contextMenuStyles } from "./context-menu-styles";

export function ArticleMenuPositioner({
  boundaryRef,
  children,
}: {
  boundaryRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const [boundary, setBoundary] = useState<HTMLElement | null>(null);
  const setPositioner = useCallback(
    (element: HTMLElement | null) => {
      if (element) setBoundary(boundaryRef?.current ?? null);
    },
    [boundaryRef],
  );

  return (
    <ContextMenu.Positioner
      ref={setPositioner}
      collisionBoundary={boundary ?? undefined}
      className={contextMenuStyles.positioner}
    >
      {children}
    </ContextMenu.Positioner>
  );
}
