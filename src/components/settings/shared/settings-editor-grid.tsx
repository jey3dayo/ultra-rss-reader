import type { ReactNode } from "react";

export function SettingsEditorGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] md:items-start">{children}</div>;
}
