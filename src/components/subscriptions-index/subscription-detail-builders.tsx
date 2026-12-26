import type { ReactNode } from "react";
import { LabelChip } from "@/design-system";
import { formatShortDateTime } from "@/lib/datetime";
import { resolveFeedDetailTone } from "@/lib/subscriptions/subscription-status-tone";
import { isOverloaded } from "@/lib/subscriptions/subscription-update-frequency";
import { formatSubscriptionDate } from "@/lib/subscriptions/subscriptions-index";
import type {
  SubscriptionDetailCandidate,
  SubscriptionDetailMetrics,
  SubscriptionListRow,
} from "@/lib/subscriptions/subscriptions-index.types";

type FeedDetailTone = "neutral" | "low" | "medium" | "high";
type DetailBadgeChipTone = "neutral" | "warning" | "danger" | "success";

export function formatOptionalDateTime(value: string | null | undefined, locale: string): string | null {
  return value ? formatShortDateTime(value, locale) : null;
}

export function resolveShowReviewContext(
  hasFetchError: boolean,
  hasRemoteFetchFailure: boolean,
  row: SubscriptionListRow | null,
): boolean {
  return !(hasFetchError || hasRemoteFetchFailure) || (row !== null && row.status.labelKey !== "normal");
}

export function formatLatestArticleValue(
  metrics: SubscriptionDetailMetrics,
  locale: string,
  emptyLabel: string,
): string {
  const formatted = formatSubscriptionDate(metrics.latestArticleAt, locale);
  return formatted === "—" ? emptyLabel : formatted;
}

export function buildUpdateFrequencyValue(params: {
  metrics: SubscriptionDetailMetrics;
  unreadCount: number;
  formatUpdateFrequencyValue: (recentArticleCount: number) => string;
  overloadedBadgeLabel: string;
}): ReactNode {
  const { metrics, unreadCount, formatUpdateFrequencyValue, overloadedBadgeLabel } = params;
  const overloaded = isOverloaded({
    postsLast30Days: metrics.recentArticleCount,
    unreadCount,
  });
  if (!overloaded) {
    return formatUpdateFrequencyValue(metrics.recentArticleCount);
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5 whitespace-normal">
      {formatUpdateFrequencyValue(metrics.recentArticleCount)}
      <LabelChip data-testid="subscriptions-detail-overloaded-badge" tone="warning" size="compact">
        {overloadedBadgeLabel}
      </LabelChip>
    </span>
  );
}

export function buildRecentArticles(previewArticles: SubscriptionDetailMetrics["previewArticles"], dateLocale: string) {
  return previewArticles.map((article) => ({
    id: article.id,
    title: article.title,
    publishedAt: formatSubscriptionDate(article.published_at, dateLocale),
    url: article.url,
  }));
}

export function resolveBadgeLabel(
  hasFetchError: boolean,
  fetchErrorHeading: string,
  detailCandidate: SubscriptionDetailCandidate | null,
): string | undefined {
  return hasFetchError ? fetchErrorHeading : detailCandidate?.statusLabel;
}

export function resolveBadgeTone(
  hasFetchError: boolean,
  detailCandidate: SubscriptionDetailCandidate | null,
): FeedDetailTone {
  return resolveFeedDetailTone(hasFetchError ? "danger" : (detailCandidate?.tone ?? "neutral"));
}

export function resolveBadgeChipTone(
  hasFetchError: boolean,
  detailCandidate: SubscriptionDetailCandidate | null,
): DetailBadgeChipTone {
  switch (resolveBadgeTone(hasFetchError, detailCandidate)) {
    case "high":
      return "danger";
    case "medium":
      return "warning";
    case "low":
      return "success";
    default:
      return "neutral";
  }
}

export function resolveReasonBox(
  showReviewContext: boolean,
  detailCandidate: SubscriptionDetailCandidate | null,
  reasonHeading: string,
  subordinate: boolean,
) {
  if (!showReviewContext || !detailCandidate?.reasonBoxBody) {
    return null;
  }

  return {
    title: reasonHeading,
    body: detailCandidate.reasonBoxBody,
    // A fetch failure card above the panel carries the primary explanation, so
    // the review reason steps back to a neutral tone when both are shown.
    tone: subordinate ? ("neutral" as const) : resolveFeedDetailTone(detailCandidate.tone),
  };
}
