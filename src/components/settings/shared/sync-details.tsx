import { ChevronDown } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";

type SyncDetailsProps = {
  label: string;
  reveal?: boolean;
  children: ReactNode;
};

export function SyncDetails({ label, reveal, children }: SyncDetailsProps) {
  const ref = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (reveal && ref.current) ref.current.open = true;
  }, [reveal]);
  return (
    <details ref={ref} className="group">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md py-2 text-sm focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 font-medium">{label}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-foreground-soft group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-border py-3">{children}</div>
    </details>
  );
}
