import type { ReactNode } from "react";

export function AppToastProtectedGroup({ bounded, children }: { bounded: boolean; children: ReactNode }) {
  return (
    <div
      data-toast-protected-group=""
      className={
        bounded
          ? "pointer-events-auto flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col items-end gap-2 overflow-y-auto overscroll-contain p-1 pr-2 [&>*]:shrink-0"
          : "contents"
      }
    >
      {children}
    </div>
  );
}
