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

      const measure = () => {
        const { x, y, width, height } = pane.getBoundingClientRect();
        setBoundary((current) =>
          current?.x === x && current.y === y && current.width === width && current.height === height
            ? current
            : { x, y, width, height },
        );
      };

      measure();
      const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
      observer?.observe(pane);
      const view = pane.ownerDocument.defaultView;
      view?.addEventListener("resize", measure);
      return () => {
        observer?.disconnect();
        view?.removeEventListener("resize", measure);
      };
    },
    [boundaryRef],
  );

  const hideUntilMeasured = boundaryRef && (!boundary || boundary.width <= 0 || boundary.height <= 0);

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
