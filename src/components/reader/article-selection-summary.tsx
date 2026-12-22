import { cn } from "cn";
import { Clock3, Folder, Hash, Inbox, Star } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import {
  MOTION_CONTENT_SWAP_CLASS_NAME,
  MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
  MOTION_CONTENT_SWAP_SLOW_OFFSET_PX,
} from "@/constants";
import { FeedFavicon, MotionNumber } from "@/design-system";
import {
  type ArticleViewSummaryFeed,
  type ArticleViewSummaryState,
  resolveArticleDateLocale,
  resolveArticleSummaryWebsiteHref,
  resolveArticleSummaryWebsiteLabel,
} from "@/lib/articles/article-view";
import { focusSelectedSidebarTarget, scheduleReaderFocusFrame } from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";
import { ArticleToolbar } from "./article-pane-view";
import { ArticleEmptyStateShell } from "./article-view-state";
import { FeedContextMenuTrigger } from "./feed-context-menu-trigger";
import { FeedSiteLink } from "./feed-site-link";
import { useReaderLinkRouting } from "./hooks/use-reader-link-routing";
import { useReaderPassiveLayoutBodyRef, useReaderPassiveLayoutCard } from "./hooks/use-reader-passive-layout-context";
import { readerPassiveCardClassName, readerPassiveCardPaddingClassName } from "./reader-passive-card";
import { type FeedTagShortcutTarget, SidebarFeedTagShortcut } from "./sidebar-feed-tag-shortcut";

const SUMMARY_CONTAINER_CLASS_NAME = "w-full max-w-[39rem]";

type SummaryMotionStyle = CSSProperties &
  Record<"--motion-content-swap-offset" | "--motion-duration-content-swap", string>;
const SUMMARY_MOTION_STYLE: SummaryMotionStyle = {
  "--motion-content-swap-offset": MOTION_CONTENT_SWAP_SLOW_OFFSET_PX,
  "--motion-duration-content-swap": MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
};

type SummaryIdentityProps = {
  label: string;
  value: ReactNode;
};

type SummaryWebsiteLink = {
  href: string;
  label: string;
};

type SummaryScopeProps = {
  motionKey: string;
  title: string;
  websiteLink?: SummaryWebsiteLink | null;
  subtitle: ReactNode;
  visual: ReactNode;
  metrics: SummaryIdentityProps[] | { unread: string; today: string; week: string };
  latestUpdateLabel: string;
  latestUpdateValue: string;
  recentFeeds: ArticleViewSummaryFeed[];
  accentTone?: "unread" | "starred";
};

function renderSummaryCount(value: number, locale: string) {
  const label = value.toLocaleString(locale);

  return <MotionNumber key={label} value={label} />;
}

function SummaryMetric({ label, value }: SummaryIdentityProps) {
  return (
    <div className="min-w-0">
      <p className="font-sans text-[1.55rem] font-medium leading-tight tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-[0.7rem] leading-tight text-foreground-soft">{label}</p>
    </div>
  );
}

function RecentFeedRow({
  feed,
  onSelect,
  onEditTags,
}: {
  feed: ArticleViewSummaryFeed;
  onSelect: (feedId: string) => void;
  onEditTags: (feed: FeedDto, trigger: HTMLElement | null) => void;
}) {
  const hasUnread = feed.unread_count > 0;

  return (
    <li className="min-w-0">
      <FeedContextMenuTrigger
        feed={feed}
        onSelect={() => onSelect(feed.id)}
        onEditTags={onEditTags}
        render={
          <button
            type="button"
            aria-haspopup="menu"
            className={cn(
              "flex h-11 w-full min-w-0 select-none items-center gap-2.5 rounded-md border border-border-strong bg-surface-1 px-3 text-left shadow-elevation-1",
              "transition-[background-color,border-color,transform] duration-150 ease-standard motion-reduce:transition-none",
              "hover:border-foreground/30 hover:bg-surface-2",
              "active:scale-[0.98] active:duration-100 active:ease-out motion-reduce:active:scale-100",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
              !hasUnread && "opacity-60",
            )}
          >
            <FeedFavicon
              title={feed.title}
              url={feed.url}
              siteUrl={feed.site_url}
              iconUrl={feed.icon_url}
              size="md"
              grayscale={!hasUnread}
            />
            <span className={cn("min-w-0 flex-1 truncate", !hasUnread && "text-foreground-soft")} dir="auto">
              {feed.title}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-1.5 py-0.5 text-xs tabular-nums",
                hasUnread
                  ? "bg-[var(--semantic-tone-unread-surface)] font-medium text-[var(--semantic-tone-unread-content-foreground)]"
                  : "text-foreground-soft",
              )}
            >
              {feed.unread_count.toLocaleString()}
            </span>
          </button>
        }
      />
    </li>
  );
}

function SummaryEmptyState({
  motionKey,
  title,
  websiteLink,
  subtitle,
  visual,
  metrics,
  latestUpdateLabel,
  latestUpdateValue,
  recentFeeds,
  accentTone,
}: SummaryScopeProps) {
  const { t } = useTranslation("reader");
  const selectFeedFromCurrentContext = useUiStore((s) => s.selectFeedFromCurrentContext);
  const { openReaderLink, readerLinkTitle } = useReaderLinkRouting(motionKey);
  const bodyRef = useReaderPassiveLayoutBodyRef("content");
  const passiveCard = useReaderPassiveLayoutCard("content", motionKey);
  const [tagTarget, setTagTarget] = useState<FeedTagShortcutTarget | null>(null);
  const closeTagShortcut = useCallback(() => setTagTarget(null), []);
  const openTagShortcut = useCallback((feed: FeedDto, trigger: HTMLElement | null) => {
    const { selectedAccountId, subscriptionsWorkspace } = useUiStore.getState();
    if (!trigger?.isConnected || selectedAccountId !== feed.account_id || subscriptionsWorkspace) return;
    const fallbackContainer = trigger.closest<HTMLElement>('[data-testid="article-selection-summary"]');
    setTagTarget((current) => current ?? { feed, trigger, sidebar: null, fallbackContainer });
  }, []);

  function handleSelectRecentFeed(feedId: string) {
    selectFeedFromCurrentContext(feedId);
    focusSelectedSidebarTarget();
    scheduleReaderFocusFrame(() => {
      focusSelectedSidebarTarget();
    });
  }

  const feedCounts = Array.isArray(metrics) ? null : metrics;

  return (
    <>
      <ArticleEmptyStateShell
        registerBody={false}
        toolbar={
          <ArticleToolbar
            article={null}
            isBrowserOpen={false}
            onCloseView={() => {}}
            onToggleBrowserOverlay={() => {}}
          />
        }
        body={
          <div
            ref={bodyRef}
            className={cn(
              "flex flex-1 items-start justify-start overflow-y-auto px-10",
              passiveCard.enabled ? "pb-6" : "pt-10 pb-12",
            )}
          >
            <section
              key={motionKey}
              ref={passiveCard.cardRef}
              data-testid="article-selection-summary"
              data-selection-identity=""
              data-selection-identity-accent={accentTone}
              data-passive-layout-mode={passiveCard.enabled ? passiveCard.mode : undefined}
              aria-label={title}
              tabIndex={-1}
              data-motion-phase="entering"
              className={cn(
                SUMMARY_CONTAINER_CLASS_NAME,
                readerPassiveCardClassName,
                readerPassiveCardPaddingClassName,
                MOTION_CONTENT_SWAP_CLASS_NAME,
                "focus:outline-none",
              )}
              style={{
                ...SUMMARY_MOTION_STYLE,
                ...(passiveCard.enabled
                  ? passiveCard.isMeasured
                    ? { marginTop: passiveCard.offsetPx }
                    : { visibility: "hidden" }
                  : undefined),
              }}
            >
              <div className="w-full @container">
                <div
                  className={cn(
                    "flex min-w-0 items-start justify-between gap-3",
                    feedCounts ? "mb-5 flex-wrap" : "mb-7",
                  )}
                >
                  <div className={cn("flex min-w-0 items-center gap-3", feedCounts && "flex-[1_1_12rem]")}>
                    <span
                      aria-hidden="true"
                      className="flex size-9 shrink-0 items-center justify-center rounded-md text-foreground-soft"
                    >
                      {visual}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={cn(
                          "font-sans text-xl font-semibold leading-tight text-foreground",
                          feedCounts ? "wrap-anywhere" : "truncate",
                        )}
                        dir="auto"
                      >
                        {title}
                      </p>
                      <p className="mt-1 text-xs leading-tight text-foreground-soft">
                        {websiteLink ? (
                          <FeedSiteLink
                            href={websiteLink.href}
                            title={readerLinkTitle(websiteLink.href)}
                            onOpen={openReaderLink}
                            className="inline-flex max-w-full items-center gap-1"
                          >
                            {websiteLink.label}
                          </FeedSiteLink>
                        ) : (
                          subtitle
                        )}
                      </p>
                    </div>
                  </div>
                  {feedCounts ? (
                    <MotionNumber
                      key={feedCounts.unread}
                      value={feedCounts.unread}
                      className="mt-1 wrap-anywhere text-sm font-medium text-foreground"
                    />
                  ) : (
                    <div className="shrink-0 pl-3 text-right">
                      <p className="text-[0.7rem] leading-tight text-foreground-soft">{latestUpdateLabel}</p>
                      <p className="mt-0.5 font-sans text-[0.95rem] font-medium leading-tight tracking-tight text-foreground tabular-nums">
                        {latestUpdateValue}
                      </p>
                    </div>
                  )}
                </div>
                {Array.isArray(metrics) ? (
                  <div
                    className="grid grid-cols-1 gap-x-6 gap-y-5 @[16rem]:grid-cols-3"
                    data-testid="article-selection-summary-metrics"
                  >
                    {metrics.map((metric) => (
                      <SummaryMetric key={metric.label} {...metric} />
                    ))}
                  </div>
                ) : (
                  <dl className="grid grid-cols-1 gap-x-5 gap-y-1 wrap-anywhere text-sm text-foreground @[18rem]:grid-cols-[auto_minmax(0,1fr)] @[18rem]:gap-y-2">
                    <dt className="text-foreground-soft">{latestUpdateLabel}</dt>
                    <dd className="tabular-nums">{latestUpdateValue}</dd>
                    <dt className="mt-1 text-foreground-soft @[18rem]:mt-0">{t("feed_summary_published")}</dt>
                    <dd className="flex flex-wrap gap-x-2">
                      <MotionNumber key={metrics.today} value={metrics.today} />
                      <span className="inline-flex gap-2">
                        <span aria-hidden="true">·</span>
                        <MotionNumber key={metrics.week} value={metrics.week} />
                      </span>
                    </dd>
                  </dl>
                )}
                {recentFeeds.length > 0 ? (
                  <div className="mt-8">
                    <h3 className="text-sm font-medium text-foreground">{t("recent_feeds")}</h3>
                    <ul className="mt-3 grid grid-cols-2 gap-2.5">
                      {recentFeeds.map((feed) => (
                        <RecentFeedRow
                          key={feed.id}
                          feed={feed}
                          onSelect={handleSelectRecentFeed}
                          onEditTags={openTagShortcut}
                        />
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        }
      />
      {tagTarget ? <SidebarFeedTagShortcut target={tagTarget} close={closeTagShortcut} /> : null}
    </>
  );
}

const relativeTimeFormatCache = new Map<string, Intl.RelativeTimeFormat>();

function getRelativeTimeFormat(locale: string): Intl.RelativeTimeFormat {
  const cached = relativeTimeFormatCache.get(locale);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  relativeTimeFormatCache.set(locale, formatter);
  return formatter;
}

function formatRelativeSummaryTime(value: string | null | undefined, locale: string): string {
  if (!value) {
    return "—";
  }

  const publishedTime = new Date(value).getTime();
  if (Number.isNaN(publishedTime)) {
    return "—";
  }

  const diffMs = Date.now() - publishedTime;
  if (diffMs < 0) {
    return getRelativeTimeFormat(locale).format(0, "minute");
  }

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const formatter = getRelativeTimeFormat(locale);

  if (diffMs < hour) {
    return formatter.format(-Math.max(1, Math.round(diffMs / minute)), "minute");
  }

  if (diffMs < day) {
    return formatter.format(-Math.round(diffMs / hour), "hour");
  }

  return formatter.format(-Math.round(diffMs / day), "day");
}

function buildSummaryIdentityProps(
  summary: ArticleViewSummaryState,
  locale: string,
  readerT: ReturnType<typeof useTranslation<"reader">>["t"],
  sidebarT: ReturnType<typeof useTranslation<"sidebar">>["t"],
): SummaryScopeProps {
  const latestUpdate = formatRelativeSummaryTime(summary.latestArticlePublishedAt, locale);
  const buildMetrics = (params: {
    unreadCount: number;
    todayArticleCount: number;
    weekArticleCount: number;
  }): SummaryIdentityProps[] => [
    {
      label: readerT("unread"),
      value: renderSummaryCount(params.unreadCount, locale),
    },
    {
      label: readerT("today_published"),
      value: renderSummaryCount(params.todayArticleCount, locale),
    },
    {
      label: readerT("week_new"),
      value: renderSummaryCount(params.weekArticleCount, locale),
    },
  ];
  const latestUpdateLabel = readerT("latest_update");

  if (summary.kind === "feed") {
    const websiteHref = resolveArticleSummaryWebsiteHref(summary.feed);
    const websiteLabel = resolveArticleSummaryWebsiteLabel(summary.feed);

    return {
      motionKey: `feed:${summary.feed.id}`,
      title: summary.feed.title,
      websiteLink: websiteHref && websiteLabel ? { href: websiteHref, label: websiteLabel } : null,
      subtitle: readerT("feed_or_site_url"),
      visual: (
        <FeedFavicon
          title={summary.feed.title}
          url={summary.feed.url}
          siteUrl={summary.feed.site_url}
          iconUrl={summary.feed.icon_url}
          size="md"
        />
      ),
      metrics: {
        unread: readerT("feed_summary_unread", { count: summary.feed.unread_count }),
        today: readerT("feed_summary_today", { count: summary.todayArticleCount }),
        week: readerT("feed_summary_week", { count: summary.weekArticleCount }),
      },
      latestUpdateLabel: readerT("feed_summary_latest"),
      latestUpdateValue: latestUpdate,
      recentFeeds: [],
      accentTone: "unread",
    };
  }

  if (summary.kind === "folder") {
    return {
      motionKey: `folder:${summary.folder.id}`,
      title: summary.folder.name,
      subtitle: readerT("summary_feed_count", { count: summary.feedCount }),
      visual: <Folder className="size-6" />,
      metrics: buildMetrics({
        unreadCount: summary.unreadCount,
        todayArticleCount: summary.todayArticleCount,
        weekArticleCount: summary.weekArticleCount,
      }),
      latestUpdateLabel,
      latestUpdateValue: latestUpdate,
      recentFeeds: summary.recentFeeds,
      accentTone: "unread",
    };
  }

  if (summary.kind === "tag") {
    return {
      motionKey: `tag:${summary.tag.id}`,
      title: summary.tag.name,
      subtitle: readerT("summary_feed_count", { count: summary.feedCount }),
      visual: <Hash className="size-6" />,
      metrics: buildMetrics({
        unreadCount: summary.unreadCount,
        todayArticleCount: summary.todayArticleCount,
        weekArticleCount: summary.weekArticleCount,
      }),
      latestUpdateLabel,
      latestUpdateValue: latestUpdate,
      recentFeeds: summary.recentFeeds,
    };
  }

  const smartSummaryView = {
    unread: {
      title: sidebarT("unread"),
      visual: <Inbox className="size-6" />,
      accentTone: "unread" as const,
    },
    starred: {
      title: sidebarT("starred"),
      visual: <Star className="size-6" />,
      accentTone: "starred" as const,
    },
    recent: {
      title: sidebarT("recent_articles"),
      visual: <Clock3 className="size-6" />,
      accentTone: undefined,
    },
  }[summary.smartKind];

  return {
    motionKey: `smart:${summary.smartKind}`,
    title: smartSummaryView.title,
    subtitle: readerT("summary_article_count", { count: summary.articleCount }),
    visual: smartSummaryView.visual,
    accentTone: smartSummaryView.accentTone,
    metrics: buildMetrics({
      unreadCount: summary.unreadCount,
      todayArticleCount: summary.todayArticleCount,
      weekArticleCount: summary.weekArticleCount,
    }),
    latestUpdateLabel,
    latestUpdateValue: latestUpdate,
    recentFeeds: summary.recentFeeds,
  };
}

export function SelectionSummaryEmptyState({ summary }: { summary: ArticleViewSummaryState }) {
  const { t } = useTranslation("reader");
  const { t: sidebarT } = useTranslation("sidebar");
  const { i18n } = useTranslation("reader");
  const locale = resolveArticleDateLocale(i18n.language);
  const identityProps = buildSummaryIdentityProps(summary, locale, t, sidebarT);

  return <SummaryEmptyState {...identityProps} />;
}
