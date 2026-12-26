import { ExternalLink, Globe, Pencil, Rss } from "lucide-react";
import { type ReactNode, type RefObject, useId } from "react";
import { FeedFavicon, LabelChip, Link, SurfaceCard, WorkspaceManagementActionButton } from "@/design-system";
import { normalizeFeedWebsiteUrlCandidate } from "@/lib/feed/feed";
import type { SubscriptionActionRail as SubscriptionActionRailModel } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionDetailMetrics, SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import { buildUpdateFrequencyValue, formatLatestArticleValue } from "./subscription-detail-builders";
import { type SubscriptionDetailUrlLabels, SubscriptionDetailUrlRow } from "./subscription-detail-url-row";

export type SubscriptionDetailUrlLabelSet = {
  showFull: (label: string) => string;
  showShort: (label: string) => string;
  website: Omit<SubscriptionDetailUrlLabels, "showFull" | "showShort">;
  feed: Omit<SubscriptionDetailUrlLabels, "showFull" | "showShort">;
};

type SubscriptionDetailHeaderProps = {
  row: SubscriptionListRow;
  statusLabel?: string;
  statusTone: "neutral" | "warning" | "danger" | "success";
  headingRef?: RefObject<HTMLHeadingElement | null>;
  editButtonRef: RefObject<HTMLButtonElement | null>;
  actionRail: SubscriptionActionRailModel | null;
};

export function SubscriptionDetailHeader({
  row,
  statusLabel,
  statusTone,
  headingRef,
  editButtonRef,
  actionRail,
}: SubscriptionDetailHeaderProps) {
  const siteHref = normalizeFeedWebsiteUrlCandidate(row.feed.site_url);

  return (
    <div className="flex min-w-0 items-start gap-3">
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border/60 bg-surface-1/70 shadow-none"
        aria-hidden="true"
      >
        <FeedFavicon
          title={row.feed.title}
          url={row.feed.url}
          siteUrl={row.feed.site_url}
          iconUrl={row.feed.icon_url}
          size="lg"
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 break-words rounded-sm font-sans text-[1.18rem] font-semibold leading-snug tracking-[-0.025em] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {siteHref ? (
              <Link variant="detail" href={siteHref} target="_blank" rel="noreferrer" className="no-underline">
                {row.feed.title}
              </Link>
            ) : (
              row.feed.title
            )}
          </h2>
          {statusLabel ? (
            <LabelChip data-testid="feed-detail-status" tone={statusTone} size="compact" className="shrink-0">
              {statusLabel}
            </LabelChip>
          ) : null}
        </div>
      </div>
      {actionRail ? (
        <WorkspaceManagementActionButton
          ref={editButtonRef}
          intent="edit"
          label={actionRail.editLabel}
          onClick={actionRail.onEdit}
          className="shrink-0"
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          {actionRail.editLabel}
        </WorkspaceManagementActionButton>
      ) : null}
    </div>
  );
}

type SubscriptionDetailActivityProps = {
  row: SubscriptionListRow;
  metrics: SubscriptionDetailMetrics;
  activityHeading: string;
  latestArticleLabel: string;
  latestArticleEmptyLabel: string;
  updateFrequencyLabel: string;
  formatUpdateFrequencyValue: (recentArticleCount: number) => string;
  overloadedBadgeLabel: string;
  unreadCountLabel: string;
  starredCountLabel: string;
  dateLocale: string;
  reloadAction: ReactNode;
};

export function SubscriptionDetailActivity({
  row,
  metrics,
  activityHeading,
  latestArticleLabel,
  latestArticleEmptyLabel,
  updateFrequencyLabel,
  formatUpdateFrequencyValue,
  overloadedBadgeLabel,
  unreadCountLabel,
  starredCountLabel,
  dateLocale,
  reloadAction,
}: SubscriptionDetailActivityProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} data-testid="subscriptions-detail-activity" className="space-y-2">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-xs font-semibold text-foreground">
          {activityHeading}
        </h3>
        {reloadAction}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div>
          <dt className="text-xs text-foreground-soft">{latestArticleLabel}</dt>
          <dd className="mt-0.5 text-sm font-medium text-foreground">
            {formatLatestArticleValue(metrics, dateLocale, latestArticleEmptyLabel)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-foreground-soft">{updateFrequencyLabel}</dt>
          <dd className="mt-0.5 text-sm font-medium text-foreground">
            {buildUpdateFrequencyValue({
              metrics,
              unreadCount: row.feed.unread_count,
              formatUpdateFrequencyValue,
              overloadedBadgeLabel,
            })}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-foreground-soft">
        <span>
          {unreadCountLabel} {row.feed.unread_count}
        </span>
        <span aria-hidden="true"> · </span>
        <span>
          {starredCountLabel} {metrics.starredCount}
        </span>
      </p>
    </section>
  );
}

type SubscriptionDetailReasonBoxModel = {
  title: string;
  body: string;
  tone: "neutral" | "low" | "medium" | "high";
};

type SubscriptionDetailReasonBoxProps = {
  reasonBox: SubscriptionDetailReasonBoxModel | null;
};

function resolveReasonBoxTone(tone: SubscriptionDetailReasonBoxModel["tone"]) {
  switch (tone) {
    case "high":
      return "danger";
    case "medium":
      return "warning";
    case "low":
      return "success";
    default:
      return "subtle";
  }
}

export function SubscriptionDetailReasonBox({ reasonBox }: SubscriptionDetailReasonBoxProps) {
  if (!reasonBox) {
    return null;
  }

  return (
    <SurfaceCard
      data-testid="feed-detail-reason-box"
      variant="info"
      tone={resolveReasonBoxTone(reasonBox.tone)}
      padding="compact"
      className="rounded-md px-3.5 py-3 shadow-none"
    >
      <h3 className="text-xs font-semibold text-current">{reasonBox.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-current">{reasonBox.body}</p>
    </SurfaceCard>
  );
}

type SubscriptionDetailSettingsProps = {
  row: SubscriptionListRow;
  settingsHeading: string;
  folderLabel: string;
  folderNoneLabel: string;
  folderControl?: ReactNode;
  displayModeLabel: string;
  displayModeValue: string;
  feedUrlLabel: string;
  contentUrlLabel: string;
  urlLabels: SubscriptionDetailUrlLabelSet;
};

function SubscriptionDetailSettingRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-x-3">
      <dt className="pt-0.5 text-xs text-foreground-soft">{label}</dt>
      <dd className="min-w-0 text-xs leading-5 text-foreground">{value}</dd>
    </div>
  );
}

export function SubscriptionDetailSettings({
  row,
  settingsHeading,
  folderLabel,
  folderNoneLabel,
  folderControl,
  displayModeLabel,
  displayModeValue,
  feedUrlLabel,
  contentUrlLabel,
  urlLabels,
}: SubscriptionDetailSettingsProps) {
  const headingId = useId();
  const siteUrl = row.feed.site_url.trim();

  return (
    <section aria-labelledby={headingId} data-testid="subscriptions-detail-settings" className="space-y-2.5">
      <h3 id={headingId} className="text-xs font-semibold text-foreground">
        {settingsHeading}
      </h3>
      <dl className="space-y-2.5">
        <SubscriptionDetailSettingRow label={folderLabel} value={folderControl ?? row.folderName ?? folderNoneLabel} />
        <SubscriptionDetailSettingRow label={displayModeLabel} value={displayModeValue} />
        {siteUrl.length > 0 ? (
          <SubscriptionDetailUrlRow
            key={`${row.feed.id}-site`}
            label={contentUrlLabel}
            url={row.feed.site_url}
            icon={Globe}
            labels={{
              showFull: urlLabels.showFull(contentUrlLabel),
              showShort: urlLabels.showShort(contentUrlLabel),
              ...urlLabels.website,
            }}
          />
        ) : null}
        <SubscriptionDetailUrlRow
          key={`${row.feed.id}-feed`}
          label={feedUrlLabel}
          url={row.feed.url}
          icon={Rss}
          labels={{
            showFull: urlLabels.showFull(feedUrlLabel),
            showShort: urlLabels.showShort(feedUrlLabel),
            ...urlLabels.feed,
          }}
        />
      </dl>
    </section>
  );
}

type SubscriptionDetailRecentArticlesProps = {
  recentArticlesHeading: string;
  recentArticles: Array<{ id: string; title: string; publishedAt: string; url: string | null }>;
};

export function SubscriptionDetailRecentArticles({
  recentArticlesHeading,
  recentArticles,
}: SubscriptionDetailRecentArticlesProps) {
  if (recentArticles.length === 0) {
    return null;
  }

  return (
    <section data-testid="feed-detail-recent-articles" className="space-y-2">
      <h3 className="text-xs font-semibold text-foreground">{recentArticlesHeading}</h3>
      <div className="space-y-1.5">
        {recentArticles.map((article) => (
          <SurfaceCard
            key={article.id}
            variant="info"
            tone="subtle"
            padding="compact"
            className="rounded-md border-transparent bg-[var(--workspace-low-wire-group-surface)] px-3 py-2.5 shadow-none"
          >
            <div className="min-w-0 space-y-1">
              {article.url ? (
                <Link
                  variant="detail"
                  href={article.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full min-w-0 items-start gap-1.5 no-underline"
                >
                  <span className="line-clamp-2 min-w-0 text-[0.88rem] font-normal leading-5 text-foreground">
                    {article.title}
                  </span>
                  <ExternalLink aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                </Link>
              ) : (
                <span className="line-clamp-2 text-[0.88rem] font-normal leading-5 text-foreground">
                  {article.title}
                </span>
              )}
              <span className="block text-xs text-foreground-soft">{article.publishedAt}</span>
            </div>
          </SurfaceCard>
        ))}
      </div>
    </section>
  );
}
