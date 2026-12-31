import type {
  ArticleDto,
  FeedArticleSummaryDto,
  FeedDto,
  FeedTagDto,
  FolderDto,
  LocalFeedSyncStatusDto,
} from "@/api/tauri-commands";
import { TAG_COLOR_PRESETS } from "@/design-system";
import { formatDisplayCount } from "@/lib/i18n-count";
import {
  buildFolderNameByIdMap,
  buildSubscriptionReviewCandidates,
  type SubscriptionReviewSummaryKey,
} from "@/lib/subscriptions/subscription-review-candidates";
import { resolveSubscriptionUpdatePace } from "@/lib/subscriptions/subscription-update-frequency";
import {
  buildFeedArticleSummaryMap,
  buildSubscriptionDetailCandidate,
  buildSubscriptionDetailMetrics,
  buildSubscriptionListRows,
  buildSubscriptionReviewCandidateMap,
} from "@/lib/subscriptions/subscriptions-index";
import type {
  SubscriptionDetailCandidate,
  SubscriptionDetailMetrics,
  SubscriptionListRow,
} from "@/lib/subscriptions/subscriptions-index.types";
import type { FetchErrorLabels } from "./subscription-detail-fetch-status-card";
import type { SubscriptionsFilterBarModel } from "./subscriptions-filter-bar";
import type { SubscriptionsActionableStatusLabels, SubscriptionsLatestArticleLabels } from "./subscriptions-list-row";

type DemoTag = {
  id: string;
  name: string;
  color: string;
};

export type DemoRow = {
  row: SubscriptionListRow;
  tags: DemoTag[];
  metrics: SubscriptionDetailMetrics;
  detailCandidate: SubscriptionDetailCandidate;
};

export type DemoGroup = {
  key: string;
  folderId: string | null;
  label: string;
  rows: DemoRow[];
};

export const DEMO_ACCOUNT_ID = "demo-account";
export const DEMO_ACCOUNT_LABEL = "Local account";
export const DEMO_ACCOUNT_DETAIL = "design@example.com";
export const DEMO_SELECTED_FEED_ID = "long-form-weekly";
export const DEMO_ERROR_FEED_ID = "network-notes";
export const DEMO_DATE_LOCALE = "en-US";
const DEMO_UPDATE_FREQUENCY_DAYS = 30;

const DEMO_NOW = new Date("2026-12-26T12:00:00Z");

const TAG_DEFINITIONS = [
  { id: "tag-design", name: "Design", color: TAG_COLOR_PRESETS[0] },
  { id: "tag-accessibility", name: "Accessibility", color: TAG_COLOR_PRESETS[1] },
  { id: "tag-typography", name: "Typography", color: TAG_COLOR_PRESETS[2] },
  { id: "tag-weekly", name: "Weekly", color: TAG_COLOR_PRESETS[3] },
  { id: "tag-news", name: "News", color: TAG_COLOR_PRESETS[4] },
  { id: "tag-tech", name: "Tech", color: TAG_COLOR_PRESETS[5] },
  { id: "tag-reading", name: "Reading", color: TAG_COLOR_PRESETS[6] },
  { id: "tag-games", name: "Games", color: TAG_COLOR_PRESETS[7] },
] satisfies DemoTag[];

function escapeSvgText(value: string): string {
  return value.replace(/[<>&"']/g, "");
}

function buildDemoFaviconDataUrl(label: string): string {
  const initial = Array.from(label.trim())[0]?.toUpperCase() ?? "?";
  const color = TAG_COLOR_PRESETS[label.length % TAG_COLOR_PRESETS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="21.5" text-anchor="middle" font-family="system-ui,sans-serif" font-size="16" font-weight="700" fill="#ffffff">${escapeSvgText(initial)}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function buildFeed(overrides: Partial<FeedDto> & Pick<FeedDto, "id" | "title" | "url" | "site_url">): FeedDto {
  return {
    account_id: DEMO_ACCOUNT_ID,
    folder_id: null,
    remote_id: null,
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: "2024-03-01T00:00:00Z",
    ...overrides,
    icon_url: overrides.icon_url ?? buildDemoFaviconDataUrl(overrides.title),
  };
}

const folders = [
  { id: "folder-news", account_id: DEMO_ACCOUNT_ID, name: "News", sort_order: 0 },
  { id: "folder-design", account_id: DEMO_ACCOUNT_ID, name: "Design & Engineering", sort_order: 1 },
  { id: "folder-reading", account_id: DEMO_ACCOUNT_ID, name: "Reading list", sort_order: 2 },
] satisfies FolderDto[];

const feeds = [
  buildFeed({
    id: DEMO_SELECTED_FEED_ID,
    folder_id: "folder-design",
    title: "The Long-Form Weekly Dispatch on Typography, Accessibility, and Editorial Systems",
    url: "https://news.example.com/category/technology/engineering/editorial-systems/weekly-dispatch/feeds/latest-articles.xml?format=rss&lang=ja&edition=2026",
    site_url: "https://news.example.com/category/technology/engineering/editorial-systems/weekly-dispatch",
    unread_count: 12,
  }),
  buildFeed({
    id: "automaton",
    folder_id: "folder-news",
    title: "AUTOMATON",
    url: "https://automaton-media.com/feed/",
    site_url: "https://automaton-media.com/",
    unread_count: 3,
  }),
  buildFeed({
    id: "nhk",
    folder_id: "folder-news",
    title: "NHKニュース",
    url: "https://www3.nhk.or.jp/rss/news/cat0.xml",
    site_url: "https://www3.nhk.or.jp/news/",
    unread_count: 8,
  }),
  buildFeed({
    id: "hatena",
    folder_id: "folder-news",
    title: "はちま起稿",
    url: "https://blog.esuteru.hatena.example/feed",
    site_url: "https://blog.esuteru.hatena.example/",
    created_at: "2026-12-20T00:00:00Z",
  }),
  buildFeed({
    id: "internet-watch",
    folder_id: "folder-design",
    title: "INTERNET Watch",
    url: "https://internet.watch.impress.co.jp/feed.xml",
    site_url: "https://internet.watch.impress.co.jp/",
    unread_count: 2,
  }),
  buildFeed({
    id: "design-systems-weekly",
    folder_id: "folder-design",
    title: "Design Systems Weekly",
    url: "https://designsystems.example.org/feed.xml",
    site_url: "https://designsystems.example.org/",
    unread_count: 5,
  }),
  buildFeed({
    id: DEMO_ERROR_FEED_ID,
    folder_id: "folder-design",
    title: "Network Notes",
    url: "https://networknotes.example.org/feeds/engineering-notes.xml",
    site_url: "https://networknotes.example.org/",
  }),
  buildFeed({
    id: "quiet-quarterly",
    folder_id: "folder-reading",
    title: "Quiet Quarterly",
    url: "https://quietquarterly.example.net/rss.xml",
    site_url: "https://quietquarterly.example.net/",
  }),
  buildFeed({
    id: "slow-feed",
    folder_id: "folder-reading",
    title: "Slow Feed",
    url: "https://slowfeed.example.com/atom.xml",
    site_url: "https://slowfeed.example.com/",
    unread_count: 1,
  }),
  buildFeed({
    id: "personal-notes",
    title: "Personal Notes",
    url: "https://notes.example.com/feed.xml",
    site_url: "https://notes.example.com/",
  }),
] satisfies FeedDto[];

const summaryInputs = [
  { feedId: DEMO_SELECTED_FEED_ID, latestArticleAt: "2026-12-24T09:00:00Z", starredCount: 3, recentArticleCount: 8 },
  { feedId: "automaton", latestArticleAt: "2026-12-26T08:00:00Z", starredCount: 0, recentArticleCount: 30 },
  { feedId: "nhk", latestArticleAt: "2026-12-26T07:00:00Z", starredCount: 1, recentArticleCount: 60 },
  { feedId: "hatena", latestArticleAt: null, starredCount: 0, recentArticleCount: 0 },
  { feedId: "internet-watch", latestArticleAt: "2026-12-25T10:00:00Z", starredCount: 0, recentArticleCount: 22 },
  { feedId: "design-systems-weekly", latestArticleAt: "2026-12-22T10:00:00Z", starredCount: 2, recentArticleCount: 10 },
  { feedId: DEMO_ERROR_FEED_ID, latestArticleAt: "2026-12-10T10:00:00Z", starredCount: 0, recentArticleCount: 4 },
  { feedId: "quiet-quarterly", latestArticleAt: "2026-08-15T10:00:00Z", starredCount: 0, recentArticleCount: 0 },
  { feedId: "slow-feed", latestArticleAt: "2026-12-23T10:00:00Z", starredCount: 0, recentArticleCount: 2 },
  { feedId: "personal-notes", latestArticleAt: "2026-12-19T10:00:00Z", starredCount: 0, recentArticleCount: 4 },
] as const;

const feedArticleSummaries = summaryInputs.map((summary) => ({
  feed_id: summary.feedId,
  latest_article_at: summary.latestArticleAt,
  last_seen_article_at: null,
  last_seen_article_probe_completed: true,
  starred_count: summary.starredCount,
  recent_article_count: summary.recentArticleCount,
})) satisfies FeedArticleSummaryDto[];

function buildPreviewArticles(feed: FeedDto, latestArticleAt: string | null): ArticleDto[] {
  if (latestArticleAt === null) return [];
  const secondArticleAt = new Date(new Date(latestArticleAt).getTime() - 24 * 60 * 60 * 1000).toISOString();
  return [
    {
      id: `${feed.id}-article-2`,
      feed_id: feed.id,
      title: `Earlier dispatch from ${feed.title}`,
      content_sanitized: "<p>Earlier article preview.</p>",
      summary: null,
      url: `${feed.site_url}articles/earlier`,
      author: null,
      published_at: secondArticleAt,
      thumbnail: null,
      is_read: true,
      is_starred: false,
    },
    {
      id: `${feed.id}-article-1`,
      feed_id: feed.id,
      title: `Latest dispatch from ${feed.title}`,
      content_sanitized: "<p>Latest article preview.</p>",
      summary: null,
      url: `${feed.site_url}articles/latest`,
      author: null,
      published_at: latestArticleAt,
      thumbnail: null,
      is_read: false,
      is_starred: feed.id === DEMO_SELECTED_FEED_ID,
    },
  ];
}

const articlesByFeedId = new Map(
  feeds.map((feed) => {
    const summary = feedArticleSummaries.find((entry) => entry.feed_id === feed.id);
    return [feed.id, buildPreviewArticles(feed, summary?.latest_article_at ?? null)] as const;
  }),
);

const feedTagIdSets = new Map<string, ReadonlySet<string>>([
  [DEMO_SELECTED_FEED_ID, new Set(["tag-design", "tag-accessibility", "tag-typography", "tag-weekly"])],
  ["automaton", new Set(["tag-games", "tag-tech"])],
  ["nhk", new Set(["tag-news"])],
  ["hatena", new Set(["tag-news"])],
  ["internet-watch", new Set(["tag-tech", "tag-news"])],
  ["design-systems-weekly", new Set(["tag-design", "tag-weekly"])],
  [DEMO_ERROR_FEED_ID, new Set(["tag-tech"])],
  ["quiet-quarterly", new Set(["tag-reading", "tag-weekly"])],
  ["slow-feed", new Set(["tag-reading", "tag-weekly"])],
  ["personal-notes", new Set()],
]);

const fetchErrorsByFeedId = new Map<string, LocalFeedSyncStatusDto>([
  [
    DEMO_ERROR_FEED_ID,
    {
      feed_id: DEMO_ERROR_FEED_ID,
      last_attempt_at: "2026-12-26T02:15:00Z",
      last_success_at: "2026-12-25T02:15:00Z",
      error_kind: "network",
      error_count: 3,
      diagnostic_id: "b68d9be4-76b3-4fef-9ac5-d1decb40c9b8",
    },
  ],
]);

export const DEMO_STATUS_LABELS = {
  attention_30d: "Attention",
  stale_90d: "Long-term inactive",
  quiet_no_unread: "Dormant",
  no_articles: "No articles",
} satisfies SubscriptionsActionableStatusLabels;

const DEMO_DETAIL_STATUS_LABELS = {
  normal: "No review needed",
  ...DEMO_STATUS_LABELS,
} satisfies Record<SubscriptionListRow["status"]["labelKey"], string>;

export const DEMO_REASON_TOOLTIP_LABELS = {
  no_articles_yet: "No articles have been fetched yet, so this is not a review candidate.",
  attention_30d: "The latest RSS article is more than 30 days old, so this feed is marked for attention.",
  stale_90d: "The latest RSS article is more than 90 days old.",
  quiet_no_unread: "The latest RSS article is more than 60 days old and the feed has no unread items.",
  no_articles: "No article has ever been fetched, and the subscription is more than 90 days old.",
} satisfies Partial<Record<NonNullable<SubscriptionListRow["reasonTooltipKey"]>, string>>;

export const DEMO_LATEST_ARTICLE_LABELS = {
  srPrefix: "Latest RSS update",
  none: "No articles fetched",
  formatDaysAgo: (days: number) => {
    if (days === 0) return "Today";
    if (days === 1) return "1 day ago";
    return `${days} days ago`;
  },
} satisfies SubscriptionsLatestArticleLabels;

const reviewSummaryTexts = {
  attention_low_activity: "This RSS feed has had no updates for 30+ days. Keep an eye on it for now.",
  stale_and_inactive: "This RSS feed has been quiet for a long stretch and no unread backlog is keeping it active.",
  quiet_without_unread: "This RSS feed has had no updates for 60+ days and has no unread items.",
  stale_but_supported: "This RSS feed has had no updates for 90+ days and should be checked as long-term inactive.",
  no_articles_since_subscribed:
    "No article has ever been fetched from this feed since you subscribed 90+ days ago. It may be dead or misconfigured.",
  healthy_feed: "This subscription still looks healthy and can stay where it is.",
} satisfies Record<SubscriptionReviewSummaryKey, string>;

export const DEMO_FETCH_ERROR_LABELS = {
  heading: "Fetch error",
  lastAttempt: "Last failed",
  lastSuccess: "Last succeeded",
  errorCount: (count: number) => `Failed ${formatDisplayCount(count, "en")} times in a row`,
  copyDiagnosticId: "Copy diagnostic number",
  recovery: {
    details: "Details",
    hideDetails: "Hide details",
    later: "Later",
    resume: "Show recovery options",
    supportCode: "Support code",
    articlesUnchanged: "The failed attempt shown here did not change saved articles or subscription settings.",
    changeUnknown: "We couldn’t confirm whether this attempt changed any data.",
  },
  retry: "Retry",
  retrying: "Retrying",
  editFeedUrl: "Check feed settings",
  urlChangeGuidance: 'You can change the feed URL from "Check feed settings".',
  reason: (kind) => {
    switch (kind) {
      case "private_address_blocked":
        return "Access to a local network address was blocked for safety.";
      case "validation":
        return "Check the feed settings.";
      case "network":
        return "The request failed. Try again later.";
      case "parse":
        return "The feed format could not be read.";
      case "persistence":
        return "Saving data failed.";
      case "other":
        return "The feed could not be fetched.";
    }
  },
  retryOutcome: (kind) => {
    switch (kind) {
      case "succeeded":
        return "Feed fetched again";
      case "busy":
        return "A sync is already in progress. Retry after it finishes.";
      case "incomplete":
      case "incomplete-current":
        return "Retry did not complete. Check the result.";
      case "credential":
        return "Couldn’t verify the FreshRSS credentials. Check the credentials in account settings and reconnect.";
      case "failed":
        return "Could not retry this feed";
      case "refresh-failed":
        return "The feed was fetched again, but the screen could not be fully refreshed, so what you see may be out of date. Select Retry again.";
    }
  },
} satisfies FetchErrorLabels;

export function formatDemoUnreadCount(count: number): string {
  return `Unread ${count}`;
}

export function formatDemoUpdateFrequencyValue(recentArticleCount: number): string {
  const pace = resolveSubscriptionUpdatePace(recentArticleCount);
  if (pace.unit === "none") {
    return `None in the last ${DEMO_UPDATE_FREQUENCY_DAYS} days`;
  }
  return `About ${pace.count} per ${pace.unit} (${recentArticleCount} in ${DEMO_UPDATE_FREQUENCY_DAYS} days)`;
}

const candidateMap = buildSubscriptionReviewCandidateMap(
  buildSubscriptionReviewCandidates({
    isLocalAccount: true,
    isAccountSyncEnabled: true,
    feeds,
    folders,
    feedArticleSummaries,
    now: DEMO_NOW,
  }),
);
const summaryMap = buildFeedArticleSummaryMap(feedArticleSummaries);
const folderNameById = buildFolderNameByIdMap(folders);
const builtRows = buildSubscriptionListRows({
  feeds,
  candidateMap,
  feedArticleSummaryMap: summaryMap,
  folderNameById,
});
const rowsWithErrors = builtRows.map((row) => {
  const fetchError = fetchErrorsByFeedId.get(row.feed.id);
  return fetchError ? { ...row, fetchError } : row;
});

function buildDemoRow(row: SubscriptionListRow): DemoRow {
  const tagIds = feedTagIdSets.get(row.feed.id);
  const tags = TAG_DEFINITIONS.filter((tag) => tagIds?.has(tag.id) ?? false);
  const summary = summaryMap.get(row.feed.id) ?? null;
  const metrics = buildSubscriptionDetailMetrics({
    feed: row.feed,
    articles: articlesByFeedId.get(row.feed.id) ?? [],
    feedArticleSummary: summary,
  });
  const detailCandidate = buildSubscriptionDetailCandidate({
    selectedRow: row,
    selectedCandidate: candidateMap.get(row.feed.id) ?? null,
    labels: {
      statusLabel: (labelKey) => DEMO_DETAIL_STATUS_LABELS[labelKey],
      summaryText: (summaryKey) => reviewSummaryTexts[summaryKey],
      reasonFact: (fact) => `Unread ${fact.value}`,
      reasonLabel: (reasonKey, staleDays) =>
        reasonKey === "quiet_no_unread"
          ? `No new RSS article for ${staleDays ?? 0} days with no unread`
          : reasonKey === "no_articles"
            ? "No article has been fetched since subscribing"
            : `No new RSS article for ${staleDays ?? 0} days`,
    },
  });
  if (!detailCandidate) {
    throw new Error(`Demo fixture produced no detail candidate for ${row.feed.id}`);
  }
  return { row, tags, metrics, detailCandidate };
}

const rowsByFeedId = new Map(rowsWithErrors.map((row) => [row.feed.id, buildDemoRow(row)]));

function requireDemoRow(feedId: string): DemoRow {
  const demoRow = rowsByFeedId.get(feedId);
  if (!demoRow) {
    throw new Error(`Demo fixture is missing feed ${feedId}`);
  }
  return demoRow;
}

export const DEMO_GROUPS: DemoGroup[] = [
  {
    key: "folder-news",
    folderId: "folder-news",
    label: "News",
    rows: ["automaton", "nhk", "hatena"].map(requireDemoRow),
  },
  {
    key: "folder-design",
    folderId: "folder-design",
    label: "Design & Engineering",
    rows: [DEMO_SELECTED_FEED_ID, "internet-watch", "design-systems-weekly", DEMO_ERROR_FEED_ID].map(requireDemoRow),
  },
  {
    key: "folder-reading",
    folderId: "folder-reading",
    label: "Reading list",
    rows: ["quiet-quarterly", "slow-feed"].map(requireDemoRow),
  },
  {
    key: "ungrouped",
    folderId: null,
    label: "Unfoldered",
    rows: ["personal-notes"].map(requireDemoRow),
  },
];

const DEMO_ROWS: DemoRow[] = DEMO_GROUPS.flatMap((group) => group.rows);

const tagFeedIds = new Map<string, string[]>();
for (const [feedId, tagIds] of feedTagIdSets) {
  for (const tagId of tagIds) {
    const feedIds = tagFeedIds.get(tagId);
    if (feedIds) {
      feedIds.push(feedId);
    } else {
      tagFeedIds.set(tagId, [feedId]);
    }
  }
}

export const DEMO_FEED_TAGS: FeedTagDto[] = TAG_DEFINITIONS.map((tag) => ({
  id: tag.id,
  account_id: DEMO_ACCOUNT_ID,
  name: tag.name,
  feed_ids: tagFeedIds.get(tag.id) ?? [],
}));

export const DEMO_FILTER_BAR_MODEL: SubscriptionsFilterBarModel = {
  ariaLabel: "Subscription filters",
  activeDescription: null,
  options: [
    { filterKey: "all", label: "All", count: DEMO_ROWS.length, isActive: true },
    { filterKey: "stale", label: "90+ days", count: 1, isActive: false },
    {
      filterKey: "frequent",
      label: "High volume",
      count: 0,
      isActive: false,
      tooltip: "90+ articles in the last 30 days and 100+ unread",
    },
    { filterKey: "fetch_errors", label: "Fetch errors", count: 1, isActive: false },
  ],
};

export function findDemoRow(feedId: string | null): DemoRow | null {
  return feedId === null ? null : (rowsByFeedId.get(feedId) ?? null);
}

export function filterDemoGroups(groups: readonly DemoGroup[], query: string): DemoGroup[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [...groups];
  }
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter(({ row, tags }) => {
        const title = row.feed.title.toLowerCase();
        const folder = (row.folderName ?? "").toLowerCase();
        return (
          title.includes(needle) ||
          folder.includes(needle) ||
          tags.some((tag) => tag.name.toLowerCase().includes(needle))
        );
      }),
    }))
    .filter((group) => group.rows.length > 0);
}

export function shortenDemoUrl(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  try {
    const url = new URL(trimmed);
    const path = url.pathname === "/" ? "" : url.pathname;
    const compactPath = path.length > 30 ? `${path.slice(0, 13)}…${path.slice(-14)}` : path;
    const query = url.search;
    const compactQuery = query.length > 14 ? `${query.slice(0, 11)}…` : query;
    return `${url.host}${compactPath}${compactQuery}`;
  } catch {
    return trimmed.length > 52 ? `${trimmed.slice(0, 26)}…${trimmed.slice(-20)}` : trimmed;
  }
}

export function resolveDemoUrlHref(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
