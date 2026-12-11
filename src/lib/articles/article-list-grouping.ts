import type { ArticleDto, FeedDto } from "@/api/tauri-commands";
import {
  addLocalDays,
  compareDateInputsAsc,
  formatLocalHourMinute,
  formatLongDate,
  getCurrentDate,
  getLocalTimeZone,
  getStartOfLocalDay,
  parseDateInput,
  resolveDateTimeZone,
} from "@/lib/datetime";
import type { SmartViewKind } from "@/lib/sidebar/smart-view.types";

export type GroupArticlesParams = {
  articles: ArticleDto[];
  groupBy: string;
  feedNameMap: Map<string, string>;
  dateGroupingDay?: number | undefined;
  timeZone?: string | undefined;
};

export type ArticleGroupLabelToken = "today" | "yesterday" | "unknown_feed" | null;

type ArticleListMarkAllReadSelection =
  | { type: "feed"; feedId: string }
  | { type: "folder"; folderId: string }
  | { type: "smart"; kind: SmartViewKind }
  | { type: "tag"; tagId: string }
  | { type: "all" };

export type ArticleListMarkAllReadCountParams = {
  selection: ArticleListMarkAllReadSelection;
  selectedFeedUnreadCount: number;
  folderUnreadCount: number;
};

export type BuildArticleGroupItemsParams = {
  articles: ArticleDto[];
  feedNameMap: Map<string, string>;
  selectedArticleId: string | null;
  recentlyReadIds: ReadonlySet<string>;
};

function getDateGroup(dateStr: string, today: Date, yesterday: Date, timeZone: string | undefined): string {
  const date = parseDateInput(dateStr);
  if (date === null) {
    return formatArticleDateGroupInvalidFallback(dateStr);
  }

  const articleDate = getStartOfLocalDay(date);

  if (compareDateInputsAsc(articleDate, today) >= 0) return "TODAY";
  if (compareDateInputsAsc(articleDate, yesterday) >= 0) return "YESTERDAY";
  return formatLongDate(date, undefined, timeZone) ?? dateStr;
}

export function formatArticleTime(dateStr: string): string {
  return formatLocalHourMinute(dateStr) ?? formatArticleTimeInvalidFallback(dateStr);
}

function formatArticleDateGroupInvalidFallback(value: string): string {
  return value;
}

function formatArticleTimeInvalidFallback(value: string): string {
  return value;
}

export function resolveArticleListMarkAllReadCount(params: ArticleListMarkAllReadCountParams): number {
  const { selection, selectedFeedUnreadCount, folderUnreadCount } = params;

  if (selection.type === "feed") {
    return selectedFeedUnreadCount;
  }

  if (selection.type === "folder") {
    return folderUnreadCount;
  }

  return 0;
}

export function canMarkArticleListSelectionRead(selection: ArticleListMarkAllReadSelection): boolean {
  return selection.type === "feed" || selection.type === "folder";
}

export function resolveArticleListDateGrouping(groupBy: string) {
  if (groupBy === "feed" || groupBy === "none") {
    return { dateGroupingDay: undefined, timeZone: undefined };
  }
  return {
    dateGroupingDay: getStartOfLocalDay(getCurrentDate()).getTime(),
    timeZone: getLocalTimeZone(),
  };
}

export function groupArticles(params: GroupArticlesParams): Record<string, ArticleDto[]> {
  const { articles, groupBy, feedNameMap, dateGroupingDay, timeZone } = params;

  if (groupBy === "none") {
    return { "": articles };
  }

  const today = dateGroupingDay === undefined ? getStartOfLocalDay(getCurrentDate()) : new Date(dateGroupingDay);
  const yesterday = addLocalDays(today, -1);
  const formattingTimeZone = resolveDateTimeZone(timeZone);
  const groups: Record<string, ArticleDto[]> = {};
  for (const article of articles) {
    const group =
      groupBy === "feed"
        ? (feedNameMap.get(article.feed_id) ?? "__unknown_feed__")
        : getDateGroup(article.published_at, today, yesterday, formattingTimeZone);
    if (!groups[group]) groups[group] = [];
    groups[group].push(article);
  }
  return groups;
}

export function resolveArticleGroupLabelToken(groupLabel: string): ArticleGroupLabelToken {
  if (groupLabel === "TODAY") {
    return "today";
  }

  if (groupLabel === "YESTERDAY") {
    return "yesterday";
  }

  if (groupLabel === "__unknown_feed__") {
    return "unknown_feed";
  }

  return null;
}

export function buildArticleGroupItems(params: BuildArticleGroupItemsParams) {
  const { articles, feedNameMap, selectedArticleId, recentlyReadIds } = params;

  return articles.map((article) => ({
    article,
    feedName: feedNameMap.get(article.feed_id),
    isSelected: selectedArticleId === article.id,
    isRecentlyRead: recentlyReadIds.has(article.id),
  }));
}

export function buildArticleListFeedNameMap(feeds: FeedDto[] | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const feed of feeds ?? []) {
    map.set(feed.id, feed.title);
  }
  return map;
}

export function buildFolderFeedIdSet(feeds: FeedDto[] | undefined, folderId: string | null): Set<string> | null {
  if (!folderId) {
    return null;
  }

  const feedIds = new Set<string>();
  for (const feed of feeds ?? []) {
    if (feed.folder_id === folderId) {
      feedIds.add(feed.id);
    }
  }
  return feedIds;
}
