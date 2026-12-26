import { cn } from "cn";
import { Check, Copy, Eye, EyeOff, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeFeedWebsiteUrlCandidate } from "@/lib/feed/feed";
import { copyValueToClipboard } from "@/lib/runtime/clipboard";

const COPY_FEEDBACK_RESET_MS = 2000;

export type SubscriptionDetailUrlLabels = {
  showFull: string;
  showShort: string;
  copy: string;
  copied: string;
  copyFailed: string;
};

type CopyStatus = "idle" | "copied" | "failed";

function useCopyFeedback() {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const timerRef = useRef<number | null>(null);
  const sequenceRef = useRef(0);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const finish = useCallback((sequence: number, next: CopyStatus) => {
    if (sequence !== sequenceRef.current) {
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setStatus(next);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setStatus("idle");
    }, COPY_FEEDBACK_RESET_MS);
  }, []);

  const copy = useCallback(
    (value: string) => {
      sequenceRef.current += 1;
      const sequence = sequenceRef.current;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      void copyValueToClipboard(value, {
        onSuccess: () => finish(sequence, "copied"),
        onError: () => finish(sequence, "failed"),
      });
    },
    [finish],
  );

  return { status, copy };
}

function shortenSubscriptionUrl(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return "";
  }
  try {
    const url = new URL(trimmed);
    const path = url.pathname === "/" ? "" : url.pathname;
    const compactPath = path.length > 30 ? `${path.slice(0, 13)}…${path.slice(-14)}` : path;
    const search = url.search;
    const compactSearch = search.length > 14 ? `${search.slice(0, 11)}…` : search;
    return `${url.host}${compactPath}${compactSearch}`;
  } catch {
    return trimmed.length > 52 ? `${trimmed.slice(0, 26)}…${trimmed.slice(-20)}` : trimmed;
  }
}

type SubscriptionDetailUrlRowProps = {
  label: string;
  url: string;
  icon: LucideIcon;
  labels: SubscriptionDetailUrlLabels;
};

const ICON_BUTTON_CLASS_NAME =
  "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-soft transition-colors duration-150 hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none";

export function SubscriptionDetailUrlRow({ label, url, icon: Icon, labels }: SubscriptionDetailUrlRowProps) {
  const [expanded, setExpanded] = useState(false);
  const { status, copy } = useCopyFeedback();
  const href = normalizeFeedWebsiteUrlCandidate(url);
  const shortUrl = shortenSubscriptionUrl(url);

  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-x-3">
      <dt className="pt-0.5 text-xs text-foreground-soft">{label}</dt>
      <dd className="min-w-0">
        <div className="flex min-w-0 items-center gap-1">
          <Icon aria-hidden="true" className="size-3.5 shrink-0 text-foreground-soft" />
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              title={url}
              className="min-w-0 flex-1 truncate text-xs text-link hover:text-link-hover hover:underline"
            >
              {shortUrl}
            </a>
          ) : (
            <span className="min-w-0 flex-1 truncate text-xs text-foreground-soft">{shortUrl}</span>
          )}
          <button
            type="button"
            aria-label={expanded ? labels.showShort : labels.showFull}
            aria-expanded={expanded}
            title={expanded ? labels.showShort : labels.showFull}
            onClick={() => setExpanded((current) => !current)}
            className={ICON_BUTTON_CLASS_NAME}
          >
            {expanded ? (
              <EyeOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Eye className="size-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label={labels.copy}
            title={labels.copy}
            onClick={() => copy(url)}
            className={ICON_BUTTON_CLASS_NAME}
          >
            {status === "copied" ? (
              <Check className="size-3.5 text-state-success-foreground" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
        {expanded ? (
          <p
            data-testid="subscription-detail-url-full"
            className="mt-1 break-all text-xs leading-relaxed text-foreground-soft"
          >
            {url}
          </p>
        ) : null}
        <span
          role="status"
          className={cn(
            "mt-1 block text-[0.7rem]",
            status === "failed" ? "text-state-danger-foreground" : "text-foreground-soft",
          )}
        >
          {status === "copied" ? labels.copied : status === "failed" ? labels.copyFailed : ""}
        </span>
      </dd>
    </div>
  );
}
