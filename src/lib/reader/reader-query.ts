import type { FeedTaggedArticleScope } from "@/api/tauri-commands";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import type { SmartViewKind } from "@/lib/sidebar/smart-view.types";

export type ReaderFilter = ViewMode;

export type ReaderQuerySelection =
  | { type: "feed"; feedId: string }
  | { type: "folder"; folderId: string; feedTagIds?: string[] }
  | { type: "smart"; kind: SmartViewKind }
  | { type: "tag"; tagId: string }
  | { type: "all"; feedTagIds?: string[] };

export function canonicalFeedTagIds(ids: readonly string[]) {
  return Array.from(new Set(ids)).sort();
}

export function standaloneFeedTagId(selection: ReaderQuerySelection) {
  return selection.type === "all" && selection.feedTagIds?.length === 1 ? selection.feedTagIds[0] : null;
}

export function hasFeedTagFilter(selection: ReaderQuerySelection) {
  return (selection.type === "all" || selection.type === "folder") && Boolean(selection.feedTagIds?.length);
}

function resolveFeedTagScope(selection: ReaderQuerySelection, accountId: string): FeedTaggedArticleScope | undefined {
  if ((selection.type !== "all" && selection.type !== "folder") || !selection.feedTagIds?.length) return undefined;
  const tagIds = canonicalFeedTagIds(selection.feedTagIds);
  return selection.type === "all"
    ? { kind: "account", accountId, tagIds }
    : { kind: "folder", accountId, folderId: selection.folderId.trim(), tagIds };
}

type AccountReaderScope = { type: "account"; accountId: string };
type ArticleReaderScope =
  | AccountReaderScope
  | { type: "feed"; feedId: string }
  | { type: "folder"; folderId: string }
  | { type: "tag"; tagId: string };

export type ReaderQuery =
  | { source: "articles"; scope: ArticleReaderScope; filter: ReaderFilter; feedTagScope?: FeedTaggedArticleScope }
  | { source: "recent"; scope: AccountReaderScope; filter: ReaderFilter };

type DisabledReaderQueryReason = "missing_account" | "invalid_selection";
type DisabledReaderQuery = {
  source: "disabled";
  reason: DisabledReaderQueryReason;
};
type ReaderQueryResult = ReaderQuery | DisabledReaderQuery;

export type ReaderSourceKind = "none" | "account" | "folder" | "feed" | "tag" | "recent";

export type ReaderSourcePlan = {
  query: ReaderQuery | null;
  sourceKind: ReaderSourceKind;
  sourceKey: string;
  feedTagScope?: FeedTaggedArticleScope;
  accountId: string | null;
  folderId: string | null;
  feedId: string | null;
  tagId: string | null;
  accountMode: ReaderFilter;
  folderMode: ReaderFilter;
  feedMode: ReaderFilter;
  tagMode: ReaderFilter;
  recentMode: ReaderFilter;
  effectiveViewMode: ReaderFilter;
  preservesRecentOrder: boolean;
};

export type ReaderSelectionAvailability = {
  feedIds?: ReadonlySet<string>;
  folderIds?: ReadonlySet<string>;
  tagIds?: ReadonlySet<string>;
};

export function shouldRecoverUnavailableReaderSelection(
  selection: ReaderQuerySelection,
  availability: ReaderSelectionAvailability,
): boolean {
  if (selection.type === "feed") {
    return availability.feedIds !== undefined && !availability.feedIds.has(selection.feedId);
  }

  if (selection.type === "folder") {
    return (
      !hasFeedTagFilter(selection) &&
      availability.folderIds !== undefined &&
      !availability.folderIds.has(selection.folderId)
    );
  }

  if (selection.type === "tag") {
    return availability.tagIds !== undefined && !availability.tagIds.has(selection.tagId);
  }

  return false;
}

function resolveEffectiveViewMode(
  selection: ReaderQuerySelection,
  viewMode: ReaderFilter,
  query: ReaderQuery,
): ReaderFilter {
  if (selection.type === "smart" && selection.kind === "unread") {
    return "unread";
  }

  if (selection.type === "smart" && selection.kind === "starred") {
    return viewMode === "unread" ? "unread" : "all";
  }

  return query.filter;
}

function normalizeReaderScopeId(value: string | null): string | null {
  if (value === null) {
    return null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length === 0 ? null : trimmedValue;
}

// ReaderQuery represents only the user's reader intent. Paging, sorting, API
// choice, labels, and focus handling stay in their own layers.
export function resolveReaderQuery(
  selection: ReaderQuerySelection,
  viewMode: ReaderFilter,
  selectedAccountId: string | null,
): ReaderQueryResult {
  const accountId = normalizeReaderScopeId(selectedAccountId);
  if (accountId === null) {
    return { source: "disabled", reason: "missing_account" };
  }

  if (selection.type === "smart") {
    if (selection.kind === "recent") {
      return {
        source: "recent",
        scope: { type: "account", accountId },
        filter: viewMode,
      };
    }

    return {
      source: "articles",
      scope: { type: "account", accountId },
      filter: selection.kind,
    };
  }

  if (selection.type === "feed") {
    const feedId = normalizeReaderScopeId(selection.feedId);
    if (feedId === null) {
      return { source: "disabled", reason: "invalid_selection" };
    }

    return {
      source: "articles",
      scope: { type: "feed", feedId },
      filter: viewMode,
    };
  }

  const feedTagScope = resolveFeedTagScope(selection, accountId);
  if (selection.type === "folder") {
    const folderId = normalizeReaderScopeId(selection.folderId);
    if (folderId === null) {
      return { source: "disabled", reason: "invalid_selection" };
    }

    return {
      source: "articles",
      scope: { type: "folder", folderId },
      ...(feedTagScope && { feedTagScope }),
      filter: viewMode,
    };
  }

  if (selection.type === "tag") {
    const tagId = normalizeReaderScopeId(selection.tagId);
    if (tagId === null) {
      return { source: "disabled", reason: "invalid_selection" };
    }

    return {
      source: "articles",
      scope: { type: "tag", tagId },
      filter: viewMode,
    };
  }

  return {
    source: "articles",
    scope: { type: "account", accountId },
    ...(feedTagScope && { feedTagScope }),
    filter: viewMode,
  };
}

function buildDisabledReaderSourcePlan(viewMode: ReaderFilter): ReaderSourcePlan {
  return {
    query: null,
    sourceKind: "none",
    sourceKey: "none",
    accountId: null,
    folderId: null,
    feedId: null,
    tagId: null,
    accountMode: "all",
    folderMode: "all",
    feedMode: "all",
    tagMode: "all",
    recentMode: "all",
    effectiveViewMode: viewMode,
    preservesRecentOrder: false,
  };
}

export function resolveReaderSourcePlan(
  selection: ReaderQuerySelection,
  viewMode: ReaderFilter,
  selectedAccountId: string | null,
): ReaderSourcePlan {
  const query = resolveReaderQuery(selection, viewMode, selectedAccountId);
  if (query.source === "disabled") {
    return buildDisabledReaderSourcePlan(viewMode);
  }
  const effectiveViewMode = resolveEffectiveViewMode(selection, viewMode, query);

  if (query.source === "recent") {
    return {
      query,
      sourceKind: "recent",
      sourceKey: `recent:${query.scope.accountId}:${query.filter}`,
      accountId: query.scope.accountId,
      folderId: null,
      feedId: null,
      tagId: null,
      accountMode: "all",
      folderMode: "all",
      feedMode: "all",
      tagMode: "all",
      recentMode: query.filter,
      effectiveViewMode,
      preservesRecentOrder: true,
    };
  }

  const taggedSource = query.feedTagScope && {
    feedTagScope: query.feedTagScope,
    sourceKey: JSON.stringify(["feedTagged", query.feedTagScope, query.filter]),
  };

  if (query.scope.type === "account") {
    return {
      query,
      sourceKind: "account",
      sourceKey: `account:${query.scope.accountId}:articles:${query.filter}`,
      ...taggedSource,
      accountId: query.scope.accountId,
      folderId: null,
      feedId: null,
      tagId: null,
      accountMode: query.filter,
      folderMode: "all",
      feedMode: "all",
      tagMode: "all",
      recentMode: "all",
      effectiveViewMode,
      preservesRecentOrder: false,
    };
  }

  if (query.scope.type === "folder") {
    return {
      query,
      sourceKind: "folder",
      sourceKey: `folder:${query.scope.folderId}:${query.filter}`,
      ...taggedSource,
      accountId: null,
      folderId: query.scope.folderId,
      feedId: null,
      tagId: null,
      accountMode: "all",
      folderMode: query.filter,
      feedMode: "all",
      tagMode: "all",
      recentMode: "all",
      effectiveViewMode,
      preservesRecentOrder: false,
    };
  }

  if (query.scope.type === "feed") {
    return {
      query,
      sourceKind: "feed",
      sourceKey: `feed:${query.scope.feedId}:${query.filter}`,
      accountId: null,
      folderId: null,
      feedId: query.scope.feedId,
      tagId: null,
      accountMode: "all",
      folderMode: "all",
      feedMode: query.filter,
      tagMode: "all",
      recentMode: "all",
      effectiveViewMode,
      preservesRecentOrder: false,
    };
  }

  return {
    query,
    sourceKind: "tag",
    sourceKey: `tag:${query.scope.tagId}:${query.filter}`,
    accountId: null,
    folderId: null,
    feedId: null,
    tagId: query.scope.tagId,
    accountMode: "all",
    folderMode: "all",
    feedMode: "all",
    tagMode: query.filter,
    recentMode: "all",
    effectiveViewMode,
    preservesRecentOrder: false,
  };
}
