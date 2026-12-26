import type { TFunction } from "i18next";
import type { ComponentProps } from "react";
import { useMemo } from "react";
import type { ArticleDto, LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import type { FeedRetryOutcomeFor, FeedRetryOutcomeKind } from "@/hooks/use-local-feed-sync-statuses";
import {
  resolveSubscriptionReviewReasonFactTranslationKey,
  resolveSubscriptionReviewSummaryTranslationKey,
} from "@/lib/subscriptions/subscription-review-candidates";
import {
  resolveSubscriptionUpdatePace,
  SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
} from "@/lib/subscriptions/subscription-update-frequency";
import {
  type buildFeedArticleSummaryMap,
  buildSubscriptionDetailCandidate,
  type buildSubscriptionReviewCandidateMap,
  resolveSelectedSubscriptionCandidate,
  resolveSelectedSubscriptionDetailMetrics,
  resolveSelectedSubscriptionDisplayModeLabel,
} from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionDetailCandidate } from "@/lib/subscriptions/subscriptions-index.types";
import type { SubscriptionsIndexPageView } from "../subscriptions-index-page-view";

type SubscriptionsIndexPageViewProps = ComponentProps<typeof SubscriptionsIndexPageView>;

type UseSubscriptionsIndexSelectedDetailParams = {
  selectedRow: SubscriptionsIndexPageViewProps["selectedRow"];
  articles: ArticleDto[];
  feedArticleSummaryMap: ReturnType<typeof buildFeedArticleSummaryMap>;
  candidateMap: ReturnType<typeof buildSubscriptionReviewCandidateMap>;
  t: TFunction<"subscriptions">;
};

export function useSubscriptionsIndexSelectedDetail({
  selectedRow,
  articles,
  feedArticleSummaryMap,
  candidateMap,
  t,
}: UseSubscriptionsIndexSelectedDetailParams) {
  const selectedMetrics = resolveSelectedSubscriptionDetailMetrics({
    selectedRow,
    articles,
    feedArticleSummaryMap,
  });
  const selectedCandidate = resolveSelectedSubscriptionCandidate({ selectedRow, candidateMap });
  const selectedDetailCandidate = useMemo<SubscriptionDetailCandidate | null>(
    () =>
      buildSubscriptionDetailCandidate({
        selectedRow,
        selectedCandidate,
        labels: {
          statusLabel: (labelKey) => t(`status_${labelKey}`),
          summaryText: (summaryKey) => t(resolveSubscriptionReviewSummaryTranslationKey(summaryKey)),
          reasonFact: (fact) => t(resolveSubscriptionReviewReasonFactTranslationKey(fact.key), { count: fact.value }),
          reasonLabel: (reasonKey, staleDays) =>
            reasonKey === "no_articles" ? t("reason_no_articles") : t(`reason_${reasonKey}`, { count: staleDays ?? 0 }),
        },
      }),
    [selectedCandidate, selectedRow, t],
  );

  return { selectedMetrics, selectedDetailCandidate };
}

type BuildSubscriptionsIndexDetailViewPropsParams = {
  t: TFunction<"subscriptions">;
  tr: TFunction<"reader">;
  selectedRow: SubscriptionsIndexPageViewProps["selectedRow"];
  isLocalAccount: boolean;
  isFreshRssAccount: boolean;
  retryOutcomeFor: FeedRetryOutcomeFor;
  onRetryFeed: SubscriptionsIndexPageViewProps["onRetryFeed"];
  onEditFeed: (feedId: string) => void;
  isRetryingFeed: SubscriptionsIndexPageViewProps["isRetryingFeed"];
  onCopyDiagnosticId: SubscriptionsIndexPageViewProps["onCopyDiagnosticId"];
};

function resolveReloadFeedLabel(isLocalAccount: boolean, isFreshRssAccount: boolean, t: TFunction<"subscriptions">) {
  if (isLocalAccount) return t("detail_feed_reload");
  if (isFreshRssAccount) return t("detail_feed_reload_freshrss");
  return undefined;
}

export function buildSubscriptionsIndexDetailViewProps({
  t,
  tr,
  selectedRow,
  isLocalAccount,
  isFreshRssAccount,
  retryOutcomeFor,
  onRetryFeed,
  onEditFeed,
  isRetryingFeed,
  onCopyDiagnosticId,
}: BuildSubscriptionsIndexDetailViewPropsParams) {
  const selectedDisplayModeLabel = resolveSelectedSubscriptionDisplayModeLabel({
    selectedRow,
    labels: {
      default: tr("display_mode_default"),
      standard: tr("display_mode_standard"),
      preview: tr("display_mode_preview"),
    },
  });

  return {
    detailHeading: t("detail_heading"),
    selectedFetchError: selectedRow?.fetchError ?? null,
    selectedRemoteFetchFailure: selectedRow?.remoteFetchFailure ?? null,
    remoteFetchFailureLabels: {
      heading: t("detail_remote_fetch_error_heading"),
      body: t("detail_remote_fetch_error_body"),
      lastSuccess: t("detail_remote_fetch_error_last_success"),
      guidance: t("detail_remote_fetch_error_guidance"),
    },
    fetchErrorLabels: {
      heading: t("detail_fetch_error_heading"),
      lastAttempt: t("detail_fetch_error_last_failed"),
      lastSuccess: t("detail_fetch_error_last_success"),
      errorCount: (count: number) => t("detail_fetch_error_consecutive_failures", { count }),
      copyDiagnosticId: t("detail_fetch_error_copy_diagnostic_id"),
      recovery: {
        details: t("detail_fetch_error_details"),
        hideDetails: t("detail_fetch_error_hide_details"),
        later: t("detail_fetch_error_later"),
        resume: t("detail_fetch_error_resume"),
        supportCode: t("detail_fetch_error_support_code"),
        articlesUnchanged: t("detail_fetch_error_articles_unchanged"),
        changeUnknown: t("detail_fetch_error_change_unknown"),
      },
      retry: t("detail_fetch_error_retry"),
      retrying: t("detail_fetch_error_retrying"),
      retryOutcome: (kind: FeedRetryOutcomeKind) => {
        switch (kind) {
          case "succeeded":
            return t("fetch_error_retry_succeeded");
          case "busy":
            return t("fetch_error_retry_busy");
          case "incomplete":
          case "incomplete-current":
            return t("fetch_error_retry_incomplete");
          case "credential":
            return t("fetch_error_retry_credential");
          case "failed":
            return t("detail_fetch_error_retry_failed");
          case "refresh-failed":
            return t("fetch_error_refresh_failed");
        }
      },
      editFeedUrl: t("detail_fetch_error_edit_feed_url"),
      urlChangeGuidance: t("detail_fetch_error_url_change_guidance"),
      reason: (kind: NonNullable<LocalFeedSyncStatusDto["error_kind"]>) => t(`fetch_error_reason_${kind}`),
    },
    selectedRetryOutcome: selectedRow ? retryOutcomeFor(selectedRow.feed.id, selectedRow.fetchError) : null,
    reloadFeedLabel: resolveReloadFeedLabel(isLocalAccount, isFreshRssAccount, t),
    onRetryFeed,
    onEditFeed: () => {
      if (selectedRow) onEditFeed(selectedRow.feed.id);
    },
    isRetryingFeed,
    onCopyDiagnosticId,
    backToListLabel: t("detail_back_to_list"),
    detailEmptyLabel: t("detail_empty"),
    folderLabel: t("folder"),
    folderNoneLabel: t("meta_folder_none"),
    latestArticleLabel: t("latest_article"),
    latestArticleEmptyLabel: t("meta_latest_article_none"),
    updateFrequencyLabel: t("update_frequency"),
    formatUpdateFrequencyValue: (recentArticleCount: number) => {
      const pace = resolveSubscriptionUpdatePace(recentArticleCount);
      if (pace.unit === "none") {
        return t("update_frequency_value_none", { days: SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS });
      }
      return t(`update_frequency_value_per_${pace.unit}`, {
        count: pace.count,
        total: recentArticleCount,
        days: SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
      });
    },
    overloadedBadgeLabel: t("update_frequency_overloaded_badge"),
    unreadCountLabel: t("unread_count"),
    starredCountLabel: t("starred_count"),
    reasonHeading: t("detail_reason_heading"),
    recentArticlesHeading: t("detail_recent_articles"),
    feedUrlLabel: t("detail_feed_url"),
    contentUrlLabel: t("detail_content_url"),
    activityHeading: t("detail_activity_heading"),
    settingsHeading: t("detail_settings_heading"),
    urlLabels: {
      showFull: (label: string) => t("detail_url_show_full", { label }),
      showShort: (label: string) => t("detail_url_show_short", { label }),
      website: {
        copy: t("detail_content_url_copy"),
        copied: t("detail_content_url_copied"),
        copyFailed: t("detail_content_url_copy_failed"),
      },
      feed: {
        copy: t("detail_feed_url_copy"),
        copied: t("detail_feed_url_copied"),
        copyFailed: t("detail_feed_url_copy_failed"),
      },
    },
    displayModeLabel: tr("display_mode"),
    displayModeValue: selectedDisplayModeLabel,
  } satisfies Partial<SubscriptionsIndexPageViewProps>;
}
