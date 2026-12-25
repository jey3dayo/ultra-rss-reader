import { type ReactNode, useLayoutEffect, useRef } from "react";

export function AppToastBottomStack({
  bounded = true,
  topAnchored = false,
  children,
}: {
  bounded?: boolean;
  topAnchored?: boolean;
  children: ReactNode;
}) {
  const stackRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!bounded) return;
    const stack = stackRef.current;
    if (!stack) return;
    let pinnedToEdge = true;
    const keepEdgeVisible = () => {
      if (!pinnedToEdge) return;
      stack.scrollTop = topAnchored ? 0 : stack.scrollHeight;
    };
    const handleScroll = () => {
      pinnedToEdge = topAnchored
        ? stack.scrollTop <= 1
        : stack.scrollHeight - stack.scrollTop - stack.clientHeight <= 1;
    };
    keepEdgeVisible();
    const observer = typeof MutationObserver === "function" ? new MutationObserver(keepEdgeVisible) : null;
    observer?.observe(stack, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    stack.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer?.disconnect();
      stack.removeEventListener("scroll", handleScroll);
    };
  }, [bounded, topAnchored]);

  return (
    <div
      ref={stackRef}
      data-toast-bottom-stack={bounded ? "" : undefined}
      data-toast-anchor={bounded ? (topAnchored ? "top" : "bottom") : undefined}
      className={
        bounded
          ? `toast-bottom-stack ${topAnchored ? "toast-bottom-stack--top max-h-[calc(100dvh-6rem)] sm:max-h-[calc(100dvh-2rem)]" : "max-h-[calc(100dvh-2rem)]"} pointer-events-none flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2 overflow-y-auto overscroll-contain p-1 pr-2 [&>*]:shrink-0`
          : "contents"
      }
    >
      {children}
    </div>
  );
}
