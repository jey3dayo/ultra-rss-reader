import type { TFunction } from "i18next";
import type { ComponentProps } from "react";
import type { LocalFeedSyncStatusDto, RemoteFeedSyncStatusDto } from "@/api/tauri-commands";
import {
  SUBSCRIPTION_OVERLOADED_RECENT_ARTICLE_THRESHOLD,
  SUBSCRIPTION_OVERLOADED_UNREAD_THRESHOLD,
  SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
} from "@/lib/subscriptions/subscription-update-frequency";
import { resolveSubscriptionsInventoryHeading } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionListRow, SubscriptionSummaryFilterKey } from "@/lib/subscriptions/subscriptions-index.types";
import type { SubscriptionsFilterBarModel } from "../subscriptions-filter-bar";
import type { SubscriptionsIndexPageView } from "../subscriptions-index-page-view";
import {
  buildSubscriptionsEmptyLabel,
  resolveSubscriptionsEmptyExceptionLabel,
} from "./subscriptions-index-fetch-error-summary";
import {
  buildSubscriptionsFilterBarModel,
  resolveSubscriptionsFetchStatuses,
} from "./subscriptions-index-filter-options";
import { isQueryUnavailable, type QueryLoadState, resolveListLoadState } from "./subscriptions-index-load-state";

type SubscriptionsIndexPageViewProps = ComponentProps<typeof SubscriptionsIndexPageView>;

type BuildSubscriptionsIndexListFilterPropsParams = {
  rows: SubscriptionListRow[];
  keptFeedIds: ReadonlySet<string>;
  activeSummaryFilter: SubscriptionSummaryFilterKey;
  selectedAccountId: string | null;
  isLocalAccount: boolean;
  isFreshRssAccount: boolean;
  feedSyncStatuses: LocalFeedSyncStatusDto[] | undefined;
  feedSyncStatusesPending: boolean;
  feedSyncStatusesError: boolean;
  remoteFeedSyncStatuses: RemoteFeedSyncStatusDto[] | undefined;
  remoteFeedSyncStatusesPending: boolean;
  remoteFeedSyncStatusesError: boolean;
  feedLoad: QueryLoadState;
  summaryLoad: QueryLoadState;
  t: TFunction<"subscriptions">;
};

export function buildSubscriptionsIndexListFilterProps({
  rows,
  keptFeedIds,
  activeSummaryFilter,
  selectedAccountId,
  isLocalAccount,
  isFreshRssAccount,
  feedSyncStatuses,
  feedSyncStatusesPending,
  feedSyncStatusesError,
  remoteFeedSyncStatuses,
  remoteFeedSyncStatusesPending,
  remoteFeedSyncStatusesError,
  feedLoad,
  summaryLoad,
  t,
}: BuildSubscriptionsIndexListFilterPropsParams) {
  const filterBar = buildSubscriptionsFilterBarModel({
    rows,
    keptFeedIds,
    activeSummaryFilter,
    accountSelected: selectedAccountId !== null,
    feeds: feedLoad,
    summaries: summaryLoad,
    fetchStatuses: resolveSubscriptionsFetchStatuses({
      isLocalAccount,
      local: {
        hasData: feedSyncStatuses !== undefined,
        pending: feedSyncStatusesPending,
        error: feedSyncStatusesError,
      },
      isFreshRssAccount,
      remote: {
        hasData: remoteFeedSyncStatuses !== undefined,
        pending: remoteFeedSyncStatusesPending,
        error: remoteFeedSyncStatusesError,
      },
    }),
    labels: {
      group: t("summary_region_label"),
      all: t("summary_total"),
      stale: t("summary_stale"),
      frequent: t("summary_frequent"),
      frequentCriteria: t("summary_frequent_criteria", {
        days: SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
        threshold: SUBSCRIPTION_OVERLOADED_RECENT_ARTICLE_THRESHOLD,
        unread: SUBSCRIPTION_OVERLOADED_UNREAD_THRESHOLD,
      }),
      fetchErrors: t("summary_fetch_errors"),
    },
  });

  return {
    filterBar,
    inventoryHeading: resolveSubscriptionsInventoryHeading({
      activeSummaryFilter,
      filterOptions: filterBar.options,
      defaultHeading: t("inventory_heading"),
    }),
  } satisfies Pick<SubscriptionsIndexPageViewProps, "filterBar" | "inventoryHeading">;
}

type BuildSubscriptionsIndexListViewPropsParams = {
  filterBar: SubscriptionsFilterBarModel;
  activeSummaryFilter: SubscriptionSummaryFilterKey;
  searchQuery: string;
  selectedAccountId: string | null;
  rowsPending: boolean;
  feedLoad: QueryLoadState;
  summaryLoad: QueryLoadState;
  dateLocale: string;
  t: TFunction<"subscriptions">;
  tr: TFunction<"reader">;
};

export function buildSubscriptionsIndexListViewProps({
  filterBar,
  activeSummaryFilter,
  searchQuery,
  selectedAccountId,
  rowsPending,
  feedLoad,
  summaryLoad,
  dateLocale,
  t,
  tr,
}: BuildSubscriptionsIndexListViewPropsParams) {
  return {
    listLoadState: resolveListLoadState({
      accountSelected: selectedAccountId !== null,
      rowsPending,
      feeds: feedLoad,
      labels: { loading: t("list_loading"), failure: t("list_load_failed"), retry: t("load_retry") },
    }),
    summaryLoadFailure: summaryLoad.error
      ? {
          message: t("summary_load_failed"),
          retryLabel: t("load_retry"),
          retrying: summaryLoad.fetching,
          onRetry: summaryLoad.retry,
        }
      : null,
    emptyLabel: buildSubscriptionsEmptyLabel({
      exceptionLabel: resolveSubscriptionsEmptyExceptionLabel(
        activeSummaryFilter,
        filterBar.options.find((option) => option.filterKey === "fetch_errors")?.count ?? null,
        isQueryUnavailable(summaryLoad),
        {
          fetchErrorsUnknown: t("summary_fetch_errors_unknown"),
          fetchErrorsEmpty: t("summary_fetch_errors_empty"),
          summariesUnavailable: t("empty_summary_unavailable"),
        },
      ),
      activeSummaryFilter,
      filterLabel: filterBar.options.find((option) => option.isActive)?.label ?? "",
      searchQuery,
      labels: {
        default: t("empty"),
        filterAndSearch: (filter, query) => t("empty_for_filter_and_search", { filter, query }),
        searchOnly: (query) => t("empty_for_search", { query }),
        filterOnly: (filter) => t("empty_for_filter", { filter }),
      },
    }),
    emptyShowAllLabel: t("empty_show_all"),
    searchLabel: t("search_label"),
    searchPlaceholder: t("search_placeholder"),
    searchClearLabel: t("search_clear"),
    addFeedLabel: tr("add_feed"),
    statusLabels: {
      attention_30d: t("status_attention_30d"),
      stale_90d: t("status_stale_90d"),
      quiet_no_unread: t("status_quiet_no_unread"),
      no_articles: t("status_no_articles"),
    },
    reasonTooltipLabels: {
      no_articles_yet: t("tooltip_reason_no_articles_yet"),
      no_articles: t("tooltip_reason_no_articles"),
      attention_30d: t("tooltip_reason_attention_30d"),
      stale_90d: t("tooltip_reason_stale_90d"),
      quiet_no_unread: t("tooltip_reason_quiet_no_unread"),
      fetch_error: t("status_fetch_error"),
      remote_fetch_error: t("status_remote_fetch_error"),
    },
    fetchErrorLabel: t("status_fetch_error"),
    remoteFetchFailureLabel: t("status_remote_fetch_error"),
    formatUnreadCountLabel: (count: number) => t("meta_unread_count", { count }),
    latestArticleLabels: {
      srPrefix: t("meta_latest_article_label"),
      none: t("meta_latest_article_none"),
      formatDaysAgo: (days: number) =>
        days === 0 ? t("meta_latest_article_today") : t("meta_latest_article_days_ago", { count: days }),
    },
    dateLocale,
  } satisfies Partial<SubscriptionsIndexPageViewProps>;
}
