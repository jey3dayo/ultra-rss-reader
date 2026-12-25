import { type ReactNode, useLayoutEffect, useRef } from "react";

export function AppToastBottomStack({ bounded = true, children }: { bounded?: boolean; children: ReactNode }) {
  const stackRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!bounded) return;
    const stack = stackRef.current;
    if (!stack) return;
    let pinnedToBottom = true;
    const keepBottomVisible = () => {
      if (!pinnedToBottom) return;
      stack.scrollTop = stack.scrollHeight;
    };
    const handleScroll = () => {
      pinnedToBottom = stack.scrollHeight - stack.scrollTop - stack.clientHeight <= 1;
    };
    keepBottomVisible();
    const observer = typeof MutationObserver === "function" ? new MutationObserver(keepBottomVisible) : null;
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
  }, [bounded]);

  return (
    <div
      ref={stackRef}
      data-toast-bottom-stack={bounded ? "" : undefined}
      className={
        bounded
          ? "toast-bottom-stack pointer-events-none flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col items-end gap-2 overflow-y-auto overscroll-contain p-1 pr-2 [&>*]:shrink-0"
          : "contents"
      }
    >
      {children}
    </div>
  );
}
