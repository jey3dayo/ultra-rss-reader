import { cn } from "cn";
import { ArrowLeft } from "lucide-react";
import { type ReactNode, type RefObject, useRef } from "react";
import type { LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import { MOTION_CONTENT_SWAP_CLASS_NAME, MOTION_DATA_PHASE_ATTRIBUTE, MOTION_PHASE_ENTERING } from "@/constants/motion";
import { Button } from "@/design-system";
import type { FeedRetryOutcomeKind } from "@/hooks/use-local-feed-sync-statuses";
import type { SubscriptionActionRail as SubscriptionActionRailModel } from "@/lib/subscriptions/subscriptions-index";
import type {
  SubscriptionDetailCandidate,
  SubscriptionDetailMetrics,
  SubscriptionListRow,
} from "@/lib/subscriptions/subscriptions-index.types";
import enSubscriptions from "@/locales/en/subscriptions.json";
import { SubscriptionActionRail, type SubscriptionRailFocusHandoff } from "./subscription-action-rail";
import {
  buildRecentArticles,
  formatOptionalDateTime,
  resolveBadgeChipTone,
  resolveBadgeLabel,
  resolveReasonBox,
  resolveShowReviewContext,
} from "./subscription-detail-builders";
import {
  type FetchErrorLabels,
  SubscriptionFeedReloadAction,
  SubscriptionFetchStatusCard,
} from "./subscription-detail-fetch-status-card";
import {
  SubscriptionDetailActivity,
  SubscriptionDetailHeader,
  SubscriptionDetailReasonBox,
  SubscriptionDetailRecentArticles,
  SubscriptionDetailSettings,
  type SubscriptionDetailUrlLabelSet,
} from "./subscription-detail-sections";

const DEFAULT_URL_LABELS: SubscriptionDetailUrlLabelSet = {
  showFull: (label) => `Show full ${label}`,
  showShort: (label) => `Show shortened ${label}`,
  website: {
    copy: "Copy website URL",
    copied: "Website URL copied",
    copyFailed: "Could not copy the website URL",
  },
  feed: {
    copy: "Copy feed URL",
    copied: "Feed URL copied",
    copyFailed: "Could not copy the feed URL",
  },
};

type SubscriptionDetailPaneProps = {
  heading: string;
  emptyLabel: string;
  row: SubscriptionListRow | null;
  metrics: SubscriptionDetailMetrics | null;
  detailCandidate: SubscriptionDetailCandidate | null;
  folderLabel: string;
  folderNoneLabel: string;
  folderControl?: ReactNode;
  latestArticleLabel: string;
  latestArticleEmptyLabel?: string;
  updateFrequencyLabel: string;
  formatUpdateFrequencyValue: (recentArticleCount: number) => string;
  overloadedBadgeLabel: string;
  unreadCountLabel: string;
  starredCountLabel: string;
  reasonHeading: string;
  recentArticlesHeading: string;
  feedUrlLabel: string;
  contentUrlLabel: string;
  displayModeLabel: string;
  displayModeValue: string;
  dateLocale: string;
  actionRail: SubscriptionActionRailModel | null;
  reloadFeedLabel?: string;
  fetchError?: LocalFeedSyncStatusDto | null;
  fetchErrorLabels?: FetchErrorLabels;
  remoteFetchFailure?: { lastSuccessAt: string } | null;
  remoteFetchFailureLabels?: {
    heading: string;
    body: string;
    lastSuccess: string;
    guidance: string;
  };
  retryOutcome?: FeedRetryOutcomeKind | null;
  onRetryFeed?: (feedId: string) => void;
  onEditFeed?: () => void;
  isRetryingFeed?: (feedId: string) => boolean;
  onCopyDiagnosticId?: (diagnosticId: string) => void;
  backToListLabel?: string;
  onBackToList?: () => void;
  hidden?: boolean;
  paneRef?: RefObject<HTMLElement | null>;
  detailHeadingRef?: RefObject<HTMLHeadingElement | null>;
  activityHeading?: string;
  settingsHeading?: string;
  urlLabels?: SubscriptionDetailUrlLabelSet;
};

function SubscriptionDetailBackToList({ label, onBackToList }: { label: string; onBackToList: () => void }) {
  return (
    <div className="shrink-0 px-4 pt-4 sm:px-5 lg:hidden">
      <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onBackToList}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {label}
      </Button>
    </div>
  );
}

function SubscriptionEmptyState({ emptyLabel }: { emptyLabel: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-center px-4 py-6 sm:px-5">
      <p
        {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
        className={`${MOTION_CONTENT_SWAP_CLASS_NAME} w-full rounded-md border border-dashed border-[var(--workspace-low-wire-section-border)] bg-[var(--workspace-low-wire-group-surface)] px-5 py-6 text-sm text-foreground-soft shadow-none`}
      >
        {emptyLabel}
      </p>
    </div>
  );
}

export function SubscriptionDetailPane({
  heading,
  emptyLabel,
  row,
  metrics,
  detailCandidate,
  folderLabel,
  folderNoneLabel,
  folderControl,
  latestArticleLabel,
  latestArticleEmptyLabel = "—",
  updateFrequencyLabel,
  formatUpdateFrequencyValue,
  overloadedBadgeLabel,
  unreadCountLabel,
  starredCountLabel,
  reasonHeading,
  recentArticlesHeading,
  feedUrlLabel,
  contentUrlLabel,
  displayModeLabel,
  displayModeValue,
  dateLocale,
  actionRail,
  reloadFeedLabel,
  fetchError,
  remoteFetchFailure = null,
  remoteFetchFailureLabels = {
    heading: "Fetch failed",
    body: "",
    lastSuccess: "Last succeeded",
    guidance: "",
  },
  fetchErrorLabels = {
    heading: "Fetch error",
    lastAttempt: "Last attempt",
    lastSuccess: "Last succeeded",
    errorCount: (count: number) => `${count} consecutive failures`,
    copyDiagnosticId: "Copy diagnostic number",
    recovery: {
      details: enSubscriptions.detail_fetch_error_details,
      hideDetails: enSubscriptions.detail_fetch_error_hide_details,
      later: enSubscriptions.detail_fetch_error_later,
      resume: enSubscriptions.detail_fetch_error_resume,
      supportCode: enSubscriptions.detail_fetch_error_support_code,
      articlesUnchanged: enSubscriptions.detail_fetch_error_articles_unchanged,
      changeUnknown: enSubscriptions.detail_fetch_error_change_unknown,
    },
    retry: "Retry",
    retrying: "Retrying",
    editFeedUrl: "Check feed settings",
    urlChangeGuidance:
      "The feed URL can't be changed in the app. To use a different URL, unsubscribe from the bottom of these details, then add the feed again with the correct URL.",
    reason: (kind) => kind,
    retryOutcome: (kind) => kind,
  },
  retryOutcome = null,
  onRetryFeed = () => undefined,
  onEditFeed = () => undefined,
  isRetryingFeed = () => false,
  onCopyDiagnosticId = () => undefined,
  backToListLabel,
  onBackToList,
  hidden = false,
  paneRef,
  detailHeadingRef,
  activityHeading = "Latest activity",
  settingsHeading = "Settings & links",
  urlLabels = DEFAULT_URL_LABELS,
}: SubscriptionDetailPaneProps) {
  // Lives in the pane, which survives selection changes, so a decision click
  // in one row's rail can hand focus to the rail mounted for the next row.
  const railFocusHandoffRef = useRef<SubscriptionRailFocusHandoff | null>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const fallbackHeadingRef = useRef<HTMLHeadingElement>(null);
  const resolvedHeadingRef = detailHeadingRef ?? fallbackHeadingRef;
  const hasFetchError = Boolean(fetchError?.error_kind);
  const hasRemoteFetchFailure = !hasFetchError && remoteFetchFailure !== null;
  const hasAnyFetchFailure = hasFetchError || hasRemoteFetchFailure;
  const fetchFailureHeading = hasRemoteFetchFailure ? remoteFetchFailureLabels.heading : fetchErrorLabels.heading;
  const showReviewContext = resolveShowReviewContext(hasFetchError, hasRemoteFetchFailure, row);
  const formattedLastAttempt = formatOptionalDateTime(fetchError?.last_attempt_at, dateLocale);
  const formattedLastSuccess = formatOptionalDateTime(fetchError?.last_success_at, dateLocale);

  return (
    <section
      ref={paneRef}
      data-testid="subscriptions-detail-pane"
      aria-label={heading}
      hidden={hidden}
      inert={hidden ? true : undefined}
      aria-hidden={hidden ? "true" : undefined}
      className={cn(
        "min-h-0 min-w-0 flex-col bg-[color:var(--subscriptions-detail-surface)] lg:border-l lg:border-[color:var(--subscriptions-pane-divider)]",
        hidden ? "hidden" : "flex flex-1",
      )}
      style={{
        backgroundColor: "var(--subscriptions-detail-surface)",
      }}
    >
      {onBackToList && backToListLabel ? (
        <SubscriptionDetailBackToList label={backToListLabel} onBackToList={onBackToList} />
      ) : null}
      {!row || !metrics ? (
        <SubscriptionEmptyState emptyLabel={emptyLabel} />
      ) : (
        <>
          <div
            data-testid="subscriptions-detail-scroll-region"
            key={row.feed.id}
            {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
            className={`${MOTION_CONTENT_SWAP_CLASS_NAME} min-h-0 flex-1 overflow-y-auto`}
          >
            <div className="flex flex-col gap-5 px-4 py-4 sm:px-5">
              <SubscriptionDetailHeader
                row={row}
                statusLabel={resolveBadgeLabel(hasAnyFetchFailure, fetchFailureHeading, detailCandidate)}
                statusTone={resolveBadgeChipTone(hasAnyFetchFailure, detailCandidate)}
                headingRef={resolvedHeadingRef}
                editButtonRef={editButtonRef}
                actionRail={actionRail}
              />
              <SubscriptionFetchStatusCard
                fetchError={fetchError}
                fetchErrorLabels={fetchErrorLabels}
                remoteFetchFailure={remoteFetchFailure}
                remoteFetchFailureLabels={remoteFetchFailureLabels}
                retryOutcome={retryOutcome}
                formattedLastAttempt={formattedLastAttempt}
                formattedLastSuccess={formattedLastSuccess}
                dateLocale={dateLocale}
                feedId={row.feed.id}
                onRetryFeed={onRetryFeed}
                onEditFeed={onEditFeed}
                isRetryingFeed={isRetryingFeed}
                onCopyDiagnosticId={onCopyDiagnosticId}
              />
              <SubscriptionDetailActivity
                row={row}
                metrics={metrics}
                activityHeading={activityHeading}
                latestArticleLabel={latestArticleLabel}
                latestArticleEmptyLabel={latestArticleEmptyLabel}
                updateFrequencyLabel={updateFrequencyLabel}
                formatUpdateFrequencyValue={formatUpdateFrequencyValue}
                overloadedBadgeLabel={overloadedBadgeLabel}
                unreadCountLabel={unreadCountLabel}
                starredCountLabel={starredCountLabel}
                dateLocale={dateLocale}
                reloadAction={
                  <SubscriptionFeedReloadAction
                    feedId={row.feed.id}
                    label={reloadFeedLabel}
                    isRetrying={isRetryingFeed(row.feed.id)}
                    hasFetchError={hasFetchError}
                    retryOutcome={retryOutcome}
                    retryOutcomeLabel={fetchErrorLabels.retryOutcome}
                    onRetryFeed={onRetryFeed}
                  />
                }
              />
              <SubscriptionDetailReasonBox
                reasonBox={resolveReasonBox(showReviewContext, detailCandidate, reasonHeading, hasAnyFetchFailure)}
              />
              <SubscriptionDetailSettings
                row={row}
                settingsHeading={settingsHeading}
                folderLabel={folderLabel}
                folderNoneLabel={folderNoneLabel}
                folderControl={folderControl}
                displayModeLabel={displayModeLabel}
                displayModeValue={displayModeValue}
                feedUrlLabel={feedUrlLabel}
                contentUrlLabel={contentUrlLabel}
                urlLabels={urlLabels}
              />
              <SubscriptionDetailRecentArticles
                recentArticlesHeading={recentArticlesHeading}
                recentArticles={buildRecentArticles(metrics.previewArticles, dateLocale)}
              />
            </div>
          </div>

          {actionRail ? (
            <SubscriptionActionRail
              key={`${row.feed.id}-action-rail`}
              actionRail={actionRail}
              feedId={row.feed.id}
              focusHandoffRef={railFocusHandoffRef}
              editButtonRef={editButtonRef}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
