import type { LucideIcon } from "lucide-react";
import { Link } from "@/components/shared/link";

export type FeedUrlRowProps = {
  label: string;
  value?: string;
  icon: LucideIcon;
  href?: string | null;
};

export function FeedUrlRow({ label, value = "", icon: Icon, href }: FeedUrlRowProps) {
  const hasValue = value.trim().length > 0;

  return (
    <div className="text-sm">
      <div className="flex min-w-0 items-center gap-1.5">
        {href ? (
          <Link variant="detail" href={href} target="_blank" rel="noreferrer" className="min-w-0">
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span className="underline decoration-border underline-offset-4">{label}</span>
          </Link>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1 text-foreground-soft">
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span>{label}</span>
          </span>
        )}
      </div>
      {hasValue ? (
        <div className="mt-1 min-w-0 pl-5">
          <span className="break-all text-xs leading-5 text-foreground-soft">{value}</span>
        </div>
      ) : null}
    </div>
  );
}
