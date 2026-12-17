import { type ReactNode, type RefObject, useCallback, useState } from "react";
import { ContextMenu } from "@/design-system/context-menu";
import { contextMenuStyles } from "./context-menu-styles";

type MenuBoundary = Pick<DOMRectReadOnly, "x" | "y" | "width" | "height">;

export function ArticleMenuPositioner({
  boundaryRef,
  children,
}: {
  boundaryRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const [boundary, setBoundary] = useState<MenuBoundary | null>(null);
  const setPositioner = useCallback(
    (element: HTMLElement | null) => {
      const pane = boundaryRef?.current;
      if (!element || !pane) return;

      const view = pane.ownerDocument.defaultView;
      let lastBoundary: MenuBoundary | null = null;
      let frame: number | undefined;
      const measure = () => {
        const { x, y, width, height } = pane.getBoundingClientRect();
        if (
          lastBoundary?.x !== x ||
          lastBoundary.y !== y ||
          lastBoundary.width !== width ||
          lastBoundary.height !== height
        ) {
          lastBoundary = { x, y, width, height };
          setBoundary(lastBoundary);
        }
        frame = view?.requestAnimationFrame(measure);
      };

      measure();
      return () => {
        if (frame !== undefined) view?.cancelAnimationFrame(frame);
      };
    },
    [boundaryRef],
  );

  const hideUntilMeasured = boundaryRef !== undefined && boundary === null;

  return (
    <ContextMenu.Positioner
      ref={setPositioner}
      collisionBoundary={boundary ?? undefined}
      style={hideUntilMeasured ? { visibility: "hidden" } : undefined}
      className={contextMenuStyles.positioner}
    >
      {children}
    </ContextMenu.Positioner>
  );
}
