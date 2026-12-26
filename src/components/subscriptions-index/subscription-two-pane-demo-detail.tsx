import { cn } from "cn";
import { ArrowLeft, Check, Copy, Eye, EyeOff, Globe, type LucideIcon, Pencil, RefreshCw, Rss } from "lucide-react";
import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import type { LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import { Button, DeleteButton, FeedFavicon, LabelChip, WorkspaceManagementActionButton } from "@/design-system";
import { formatShortDateTime } from "@/lib/datetime";
import {
  DEMO_DATE_LOCALE,
  DEMO_FETCH_ERROR_LABELS,
  DEMO_LATEST_ARTICLE_LABELS,
  type DemoRow,
  formatDemoUpdateFrequencyValue,
  resolveDemoUrlHref,
  shortenDemoUrl,
} from "./subscription-two-pane-demo-fixtures";

const DEMO_FETCH_SUPPORT_CODES = {
  private_address_blocked: "URR-FEED-ADDRESS",
  validation: "URR-FEED-SETTINGS",
  network: "URR-FEED-NETWORK",
  parse: "URR-FEED-FORMAT",
  persistence: "URR-FEED-STORAGE",
  other: "URR-FEED-UNKNOWN",
} satisfies Record<NonNullable<LocalFeedSyncStatusDto["error_kind"]>, string>;

type CopyStatus = "idle" | "copied" | "failed";

function useCopyFeedback(resetMs = 2000) {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const copy = useCallback(
    (value: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      const finish = (next: CopyStatus) => {
        setStatus(next);
        timerRef.current = window.setTimeout(() => {
          setStatus("idle");
          timerRef.current = null;
        }, resetMs);
      };
      let writeText: ((text: string) => Promise<void>) | null = null;
      try {
        writeText =
          typeof navigator === "undefined" || !navigator.clipboard
            ? null
            : navigator.clipboard.writeText.bind(navigator.clipboard);
      } catch {
        writeText = null;
      }
      if (writeText === null) {
        finish("failed");
        return;
      }
      void writeText(value).then(
        () => finish("copied"),
        () => finish("failed"),
      );
    },
    [resetMs],
  );

  return { status, copy };
}

function resolveDetailStatus(demoRow: DemoRow): { label: string; tone: "neutral" | "warning" | "danger" } {
  if (demoRow.row.fetchError) {
    return { label: "Fetch error", tone: "danger" };
  }
  return { label: demoRow.detailCandidate.statusLabel, tone: demoRow.detailCandidate.tone };
}

function formatLatestArticleValue(demoRow: DemoRow): string {
  if (demoRow.row.latestArticleAt === null) {
    return DEMO_LATEST_ARTICLE_LABELS.none;
  }
  if (demoRow.row.latestArticleDays === null) {
    return "—";
  }
  return DEMO_LATEST_ARTICLE_LABELS.formatDaysAgo(demoRow.row.latestArticleDays);
}

function ProposalDetailHeader({
  demoRow,
  headingRef,
  onEdit,
}: {
  demoRow: DemoRow;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onEdit: () => void;
}) {
  const status = resolveDetailStatus(demoRow);
  const { feed } = demoRow.row;

  return (
    <div className="flex min-w-0 items-start gap-3">
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border/60 bg-surface-1/70 shadow-none"
        aria-hidden="true"
      >
        <FeedFavicon title={feed.title} url={feed.url} siteUrl={feed.site_url} iconUrl={feed.icon_url} size="lg" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 break-words rounded-sm font-sans text-[1.18rem] font-semibold leading-snug tracking-[-0.025em] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {feed.title}
          </h2>
          <LabelChip tone={status.tone} size="compact" className="shrink-0">
            {status.label}
          </LabelChip>
        </div>
      </div>
      <WorkspaceManagementActionButton intent="edit" label="Edit" onClick={onEdit} className="shrink-0">
        <Pencil className="size-3.5" aria-hidden="true" />
        Edit
      </WorkspaceManagementActionButton>
    </div>
  );
}

function ProposalFetchErrorContext({
  fetchError,
  errorKind,
}: {
  fetchError: LocalFeedSyncStatusDto;
  errorKind: NonNullable<LocalFeedSyncStatusDto["error_kind"]>;
}) {
  const lastAttempt = fetchError.last_attempt_at
    ? formatShortDateTime(fetchError.last_attempt_at, DEMO_DATE_LOCALE)
    : null;
  const lastSuccess = fetchError.last_success_at
    ? formatShortDateTime(fetchError.last_success_at, DEMO_DATE_LOCALE)
    : null;
  const errorCountLabel =
    fetchError.error_count >= 2 && DEMO_FETCH_ERROR_LABELS.errorCount
      ? DEMO_FETCH_ERROR_LABELS.errorCount(fetchError.error_count)
      : null;

  return (
    <>
      <p className="mt-1 text-sm leading-relaxed text-foreground">{DEMO_FETCH_ERROR_LABELS.reason(errorKind)}</p>
      {lastAttempt ? (
        <p className="mt-1 text-xs text-foreground-soft">
          {DEMO_FETCH_ERROR_LABELS.lastAttempt}: {lastAttempt}
        </p>
      ) : null}
      {lastSuccess && DEMO_FETCH_ERROR_LABELS.lastSuccess ? (
        <p className="mt-1 text-xs text-foreground-soft">
          {DEMO_FETCH_ERROR_LABELS.lastSuccess}: {lastSuccess}
        </p>
      ) : null}
      {errorCountLabel ? <p className="mt-1 text-xs text-foreground-soft">{errorCountLabel}</p> : null}
      <p className="mt-2 text-xs leading-relaxed text-foreground-soft">
        {DEMO_FETCH_ERROR_LABELS.recovery.articlesUnchanged}
      </p>
    </>
  );
}

function ProposalFetchErrorActions({
  isRefetching,
  showDetails,
  detailsId,
  onRetry,
  onToggleDetails,
}: {
  isRefetching: boolean;
  showDetails: boolean;
  detailsId: string;
  onRetry: () => void;
  onToggleDetails: () => void;
}) {
  const retryLabel = isRefetching ? "Retrying…" : DEMO_FETCH_ERROR_LABELS.retry;
  const detailsLabel = showDetails
    ? DEMO_FETCH_ERROR_LABELS.recovery.hideDetails
    : DEMO_FETCH_ERROR_LABELS.recovery.details;

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={isRefetching}
          aria-busy={isRefetching}
          onClick={onRetry}
        >
          <RefreshCw
            className={cn("size-3.5", isRefetching && "animate-spin motion-reduce:animate-none")}
            aria-hidden="true"
          />
          {retryLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={showDetails}
          aria-controls={detailsId}
          onClick={onToggleDetails}
        >
          {detailsLabel}
        </Button>
      </div>
      {isRefetching ? (
        <p role="status" className="mt-2 text-xs text-foreground-soft">
          Retrying the fetch now…
        </p>
      ) : null}
    </>
  );
}

function ProposalFetchErrorDetails({
  detailsId,
  showDetails,
  errorKind,
  diagnosticId,
}: {
  detailsId: string;
  showDetails: boolean;
  errorKind: NonNullable<LocalFeedSyncStatusDto["error_kind"]>;
  diagnosticId: string | null;
}) {
  const { status: copyStatus, copy } = useCopyFeedback();
  const copyMessage =
    copyStatus === "copied"
      ? "Diagnostic number copied"
      : copyStatus === "failed"
        ? "Could not copy diagnostic number"
        : "";

  return (
    <div id={detailsId} hidden={!showDetails} className="mt-2 space-y-1">
      <p className="text-xs text-foreground-soft">
        {DEMO_FETCH_ERROR_LABELS.recovery.supportCode}:{" "}
        <code className="font-mono">{DEMO_FETCH_SUPPORT_CODES[errorKind]}</code>
      </p>
      {diagnosticId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={DEMO_FETCH_ERROR_LABELS.copyDiagnosticId}
            onClick={() => copy(diagnosticId)}
          >
            {copyStatus === "copied" ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {DEMO_FETCH_ERROR_LABELS.copyDiagnosticId}
          </Button>
          <span role="status" className="text-xs text-foreground-soft">
            {copyMessage}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ProposalFetchErrorCard({
  demoRow,
  isRefetching,
  onRetry,
}: {
  demoRow: DemoRow;
  isRefetching: boolean;
  onRetry: () => void;
}) {
  const fetchError = demoRow.row.fetchError;
  const errorKind = fetchError?.error_kind ?? null;
  const headingId = useId();
  const detailsId = useId();
  const [showDetails, setShowDetails] = useState(false);
  if (!fetchError || errorKind === null) {
    return null;
  }

  return (
    <section
      aria-labelledby={headingId}
      data-testid="subscription-two-pane-fetch-error"
      className="rounded-md border border-state-danger-border/70 bg-state-danger-surface/70 px-4 py-3"
    >
      <h3 id={headingId} className="text-sm font-semibold text-state-danger-foreground">
        {DEMO_FETCH_ERROR_LABELS.heading}
      </h3>
      <ProposalFetchErrorContext fetchError={fetchError} errorKind={errorKind} />
      <ProposalFetchErrorActions
        isRefetching={isRefetching}
        showDetails={showDetails}
        detailsId={detailsId}
        onRetry={onRetry}
        onToggleDetails={() => setShowDetails((current) => !current)}
      />
      <ProposalFetchErrorDetails
        detailsId={detailsId}
        showDetails={showDetails}
        errorKind={errorKind}
        diagnosticId={fetchError.diagnostic_id}
      />
    </section>
  );
}

function ProposalDetailActivity({
  demoRow,
  isRefetching,
  showReload,
  onReload,
}: {
  demoRow: DemoRow;
  isRefetching: boolean;
  showReload: boolean;
  onReload: () => void;
}) {
  const headingId = useId();
  const { row, metrics } = demoRow;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-xs font-semibold text-foreground">
          Latest activity
        </h3>
        {showReload && !isRefetching ? (
          <Button type="button" variant="ghost" size="sm" className="-mr-2 text-foreground-soft" onClick={onReload}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Reload feed
          </Button>
        ) : null}
      </div>
      {isRefetching ? (
        <p role="status" className="flex items-center gap-2 text-xs text-foreground-soft">
          <RefreshCw className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          Refetching latest articles…
        </p>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div>
          <dt className="text-xs text-foreground-soft">Latest article</dt>
          <dd className="mt-0.5 text-sm font-medium text-foreground">{formatLatestArticleValue(demoRow)}</dd>
        </div>
        <div>
          <dt className="text-xs text-foreground-soft">Update frequency</dt>
          <dd className="mt-0.5 text-sm font-medium text-foreground">
            {formatDemoUpdateFrequencyValue(metrics.recentArticleCount)}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-foreground-soft">
        Unread {row.feed.unread_count} · Starred {metrics.starredCount}
      </p>
    </section>
  );
}

function ProposalSettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-x-3">
      <dt className="pt-0.5 text-xs text-foreground-soft">{label}</dt>
      <dd className="min-w-0 text-xs leading-5 text-foreground">{value}</dd>
    </div>
  );
}

function DemoShortenedUrlRow({ label, url, icon: Icon }: { label: string; url: string; icon: LucideIcon }) {
  const [expanded, setExpanded] = useState(false);
  const { status, copy } = useCopyFeedback();
  const href = resolveDemoUrlHref(url);
  const shortUrl = shortenDemoUrl(url);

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
            aria-label={expanded ? `Show shortened ${label}` : `Show full ${label}`}
            aria-expanded={expanded}
            title={expanded ? "Show shortened URL" : "Show full URL"}
            onClick={() => setExpanded((current) => !current)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-soft transition-colors duration-150 hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none"
          >
            {expanded ? (
              <EyeOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Eye className="size-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label={`Copy ${label}`}
            title="Copy full URL"
            onClick={() => copy(url)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-soft transition-colors duration-150 hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none"
          >
            {status === "copied" ? (
              <Check className="size-3.5 text-state-success-foreground" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
        {expanded ? <p className="mt-1 break-all text-xs leading-relaxed text-foreground-soft">{url}</p> : null}
        <span
          role="status"
          className={cn(
            "mt-1 block text-[0.7rem]",
            status === "failed" ? "text-state-danger-foreground" : "text-foreground-soft",
          )}
        >
          {status === "copied" ? `${label} copied` : status === "failed" ? `Could not copy ${label}` : ""}
        </span>
      </dd>
    </div>
  );
}

function ProposalDetailSettings({ demoRow }: { demoRow: DemoRow }) {
  const headingId = useId();
  const { feed, folderName } = demoRow.row;

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <h3 id={headingId} className="text-xs font-semibold text-foreground">
        Settings &amp; links
      </h3>
      <dl className="space-y-2.5">
        <ProposalSettingRow label="Folder" value={folderName ?? "No folder"} />
        <ProposalSettingRow label="Display mode" value="Default" />
        {feed.site_url.trim().length > 0 ? (
          <DemoShortenedUrlRow key={`${feed.id}-site`} label="Website URL" url={feed.site_url} icon={Globe} />
        ) : null}
        <DemoShortenedUrlRow key={`${feed.id}-feed`} label="Feed URL" url={feed.url} icon={Rss} />
      </dl>
    </section>
  );
}

export type SubscriptionTwoPaneProposalDetailProps = {
  demoRow: DemoRow | null;
  isRefetching?: boolean;
  hidden?: boolean;
  onEdit?: () => void;
  onUnsubscribe?: () => void;
  onReload?: () => void;
  onBack?: () => void;
  backLabel?: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  className?: string;
};

export function SubscriptionTwoPaneProposalDetail({
  demoRow,
  isRefetching = false,
  hidden = false,
  onEdit,
  onUnsubscribe,
  onReload,
  onBack,
  backLabel = "Back to list",
  headingRef,
  className,
}: SubscriptionTwoPaneProposalDetailProps) {
  const fallbackHeadingRef = useRef<HTMLHeadingElement>(null);
  const resolvedHeadingRef = headingRef ?? fallbackHeadingRef;
  const hasError = Boolean(demoRow?.row.fetchError?.error_kind);

  return (
    <section
      aria-label="Subscription details"
      data-testid="subscription-two-pane-detail"
      className={cn(
        "flex min-h-0 min-w-0 flex-col bg-[color:var(--subscriptions-detail-surface)]",
        hidden && "hidden",
        className,
      )}
      {...(hidden ? { inert: true, "aria-hidden": "true" } : {})}
    >
      {onBack ? (
        <div className="shrink-0 px-4 pt-4 sm:px-5">
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {backLabel}
          </Button>
        </div>
      ) : null}
      {demoRow ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            <div className="flex flex-col gap-5 pb-2">
              <ProposalDetailHeader
                demoRow={demoRow}
                headingRef={resolvedHeadingRef}
                onEdit={onEdit ?? (() => undefined)}
              />
              {hasError ? (
                <ProposalFetchErrorCard
                  key={demoRow.row.feed.id}
                  demoRow={demoRow}
                  isRefetching={isRefetching}
                  onRetry={onReload ?? (() => undefined)}
                />
              ) : null}
              <ProposalDetailActivity
                demoRow={demoRow}
                isRefetching={isRefetching}
                showReload={!hasError}
                onReload={onReload ?? (() => undefined)}
              />
              {!hasError && demoRow.row.status.labelKey !== "normal" && demoRow.detailCandidate.reasonBoxBody ? (
                <div className="rounded-md border border-border/60 bg-surface-1/40 px-3 py-2">
                  <h3 className="text-xs font-semibold text-foreground">Why it stands out</h3>
                  <p className="mt-1 text-xs leading-relaxed text-foreground-soft">
                    {demoRow.detailCandidate.reasonBoxBody}
                  </p>
                </div>
              ) : null}
              <ProposalDetailSettings demoRow={demoRow} />
            </div>
          </div>
          <div className="flex shrink-0 items-center border-t border-[color:var(--subscriptions-pane-divider)] px-4 py-3 sm:px-5">
            <DeleteButton variant="ghost" size="sm" onClick={onUnsubscribe ?? (() => undefined)}>
              Unsubscribe
            </DeleteButton>
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 items-center px-4 py-6 sm:px-5">
          <p className="w-full rounded-md border border-dashed border-[var(--workspace-low-wire-section-border)] bg-[var(--workspace-low-wire-group-surface)] px-5 py-6 text-sm text-foreground-soft">
            Select a subscription to view details.
          </p>
        </div>
      )}
    </section>
  );
}
