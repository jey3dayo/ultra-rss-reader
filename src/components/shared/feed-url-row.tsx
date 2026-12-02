import type { LucideIcon } from "lucide-react";
import { Link } from "@/components/shared/link";
import { AppTooltip } from "@/components/ui/tooltip";

export type FeedUrlRowProps = {
  label: string;
  value?: string;
  icon: LucideIcon;
  href?: string | null;
};

export function FeedUrlRow({ label, value = "", icon: Icon, href }: FeedUrlRowProps) {
  const url = value.trim();
  const visibleText = url.length > 0 ? url : label;

  return (
    <div className="flex min-w-0 items-start gap-1.5 text-xs leading-5">
      <AppTooltip label={label} side="top" align="start">
        <span className="mt-0.5 inline-flex shrink-0 text-foreground-soft">
          <Icon aria-hidden="true" className="size-4" />
        </span>
      </AppTooltip>
      {href ? (
        <Link
          variant="detail"
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={url.length > 0 ? `${label}: ${url}` : undefined}
          className="inline min-w-0 break-all"
        >
          {visibleText}
        </Link>
      ) : (
        <span className="min-w-0 break-all text-foreground-soft">
          {url.length > 0 ? <span className="sr-only">{`${label}: `}</span> : null}
          <span>{visibleText}</span>
        </span>
      )}
    </div>
  );
}
