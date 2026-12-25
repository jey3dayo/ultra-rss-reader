import type { StoreApi } from "zustand";
import { getPreferredAccountId } from "@/lib/account/account-selection";
import {
  addRetainedArticle,
  addRetainedArticles,
  getRetainedArticleIdsAfterSelectingArticle,
} from "@/lib/articles/article-retention";
import type { FocusedPane } from "@/lib/layout/layout-state.types";
import { clearReadingPosition } from "@/lib/reader/reading-position-storage";
import {
  createSelectionHistory,
  pushSelectionHistory,
  removeSelectionsFromHistory,
} from "@/lib/reader/selection-history";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import { useFeedTagSyncWarningStore } from "@/stores/feed-tag-sync-warning-store";
import type { UiState, UiStoreReaderActions, UiStoreReaderSelection, UiStoreState } from "@/stores/ui-store.types";
import { createUiStoreReaderBrowserActions, getResetBrowserState } from "@/stores/ui-store-reader-browser-actions";
import type { UiStoreReaderSubscriptionsRuntime as UiStoreReaderRuntime } from "@/stores/ui-store-reader-subscriptions-actions";
import { createUiStoreReaderSubscriptionsActions } from "@/stores/ui-store-reader-subscriptions-actions";
import { getSettingsAccountsViewState } from "@/stores/ui-store-settings-actions";
import { getIdleSyncProgress } from "@/stores/ui-store-sync-actions";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

const MAX_READER_SCROLL_ENTRIES = 100;
type UiStoreReaderSliceActions = UiStoreReaderActions & Pick<UiStoreState, "setHasNextArticle">;

function getResetArticleReaderScrollState() {
  return {
    readingResume: null,
    articleReaderScrollPositions: new Map<string, number>(),
  };
}

type ReaderScopeResetState = Pick<
  UiState,
  | "accountPaneOpen"
  | "selection"
  | "selectionHistory"
  | "selectedArticleId"
  | "contentMode"
  | "focusedPane"
  | "browserUrl"
  | "browserArticleId"
  | "browserNavigationState"
  | "browserCloseInFlight"
  | "pendingBrowserCloseAction"
  | "pendingBrowserCloseActionQueue"
  | "recentlyReadIds"
  | "retainedArticleIds"
  | "readingResume"
  | "articleReaderScrollPositions"
> &
  Partial<Pick<UiState, "viewMode" | "expandedFolderIds">>;

function getReaderScopeResetState(
  state: Pick<UiState, "selectionHistory">,
  selection: UiStoreReaderSelection,
  options: {
    viewMode?: ViewMode;
    expandedFolderIds?: Set<string>;
    selectionHistory?: UiState["selectionHistory"];
  } = {},
): ReaderScopeResetState {
  const nextState: ReaderScopeResetState = {
    accountPaneOpen: false,
    selection,
    selectionHistory: options.selectionHistory ?? pushSelectionHistory(state.selectionHistory, selection),
    selectedArticleId: null,
    contentMode: "empty",
    focusedPane: "list",
    ...getResetBrowserState(),
    ...getResetArticleReaderScrollState(),
    recentlyReadIds: new Set(),
    retainedArticleIds: new Set(),
  };

  if (options.viewMode !== undefined) {
    nextState.viewMode = options.viewMode;
  }
  if (options.expandedFolderIds !== undefined) {
    nextState.expandedFolderIds = options.expandedFolderIds;
  }

  return nextState;
}

type AccountSelectionResetState = Pick<
  UiState,
  | "selectedAccountId"
  | "accountPaneOpen"
  | "commandPaletteOpen"
  | "selection"
  | "selectionHistory"
  | "viewMode"
  | "selectedArticleId"
  | "contentMode"
  | "focusedPane"
  | "expandedFolderIds"
  | "browserUrl"
  | "browserArticleId"
  | "webPreviewSessionMode"
  | "browserNavigationState"
  | "browserCloseInFlight"
  | "pendingBrowserCloseAction"
  | "pendingBrowserCloseActionQueue"
  | "recentlyReadIds"
  | "retainedArticleIds"
  | "readingResume"
  | "articleReaderScrollPositions"
>;

function getAccountSelectionResetState({
  selectedAccountId,
  selection,
  focusedPane,
  viewMode = "unread",
}: {
  selectedAccountId: string | null;
  selection: UiStoreReaderSelection;
  focusedPane: FocusedPane;
  viewMode?: ViewMode;
}): AccountSelectionResetState {
  return {
    selectedAccountId,
    accountPaneOpen: false,
    commandPaletteOpen: false,
    selection,
    selectionHistory: createSelectionHistory(selection),
    viewMode,
    selectedArticleId: null,
    contentMode: "empty",
    focusedPane,
    expandedFolderIds: new Set(),
    webPreviewSessionMode: "auto",
    ...getResetBrowserState(),
    ...getResetArticleReaderScrollState(),
    recentlyReadIds: new Set(),
    retainedArticleIds: new Set(),
  };
}

function getContextAwareScopeViewMode(state: Pick<UiState, "selection" | "viewMode">): "unread" | "starred" {
  return state.viewMode === "starred" || (state.selection.type === "smart" && state.selection.kind === "starred")
    ? "starred"
    : "unread";
}

function withoutResumedArticle(state: UiStoreState) {
  if (!state.readingResume?.retained || !state.retainedArticleIds.has(state.readingResume.articleId))
    return state.retainedArticleIds;
  const retained = new Set(state.retainedArticleIds);
  retained.delete(state.readingResume.articleId);
  return retained;
}

function getSmartViewMode(kind: Extract<UiStoreReaderSelection, { type: "smart" }>["kind"]): UiState["viewMode"] {
  if (kind === "starred") {
    return "starred";
  }

  return kind === "recent" ? "all" : "unread";
}

function getRestoredSelectionViewMode(
  selection: UiStoreReaderSelection,
  state: Pick<UiState, "selection" | "viewMode">,
): ViewMode {
  if (selection.type === "smart") {
    return getSmartViewMode(selection.kind);
  }

  if (selection.type === "tag") {
    return "all";
  }

  return getContextAwareScopeViewMode(state);
}

export function createUiStoreReaderActions(set: UiStoreSet, runtime: UiStoreReaderRuntime): UiStoreReaderSliceActions {
  return {
    selectAccount: (id) =>
      set(
        getAccountSelectionResetState({
          selectedAccountId: id,
          selection: { type: "all" },
          focusedPane: "list",
        }),
      ),
    handleAccountDeleted: (deletedAccountId, remainingAccountIds) => {
      clearReadingPosition(deletedAccountId);
      useFeedTagSyncWarningStore.getState().resolve(deletedAccountId);
      set((state) => {
        const fallbackAccountCandidates: Array<{ id: string }> = [];
        for (const accountId of remainingAccountIds) {
          const normalizedAccountId = accountId.trim();
          if (normalizedAccountId.length > 0 && normalizedAccountId !== deletedAccountId) {
            fallbackAccountCandidates.push({ id: normalizedAccountId });
          }
        }
        const fallbackAccountId = getPreferredAccountId(fallbackAccountCandidates, null);
        const nextState: Partial<UiState> = {};

        if (state.selectedAccountId === deletedAccountId) {
          Object.assign(
            nextState,
            getAccountSelectionResetState({
              selectedAccountId: fallbackAccountId,
              selection: { type: "all" },
              focusedPane: fallbackAccountId ? "list" : "sidebar",
            }),
          );
        }

        if (state.settingsAccountId === deletedAccountId) {
          Object.assign(nextState, getSettingsAccountsViewState(fallbackAccountId, false));
        }

        if (
          state.accountSetupSession &&
          "accountId" in state.accountSetupSession &&
          state.accountSetupSession.accountId === deletedAccountId
        ) {
          Object.assign(nextState, { accountSetupSession: null });
        }

        if (state.syncProgress.activeAccountIds.has(deletedAccountId)) {
          const activeAccountIds = new Set(state.syncProgress.activeAccountIds);
          activeAccountIds.delete(deletedAccountId);

          Object.assign(nextState, {
            syncProgress:
              activeAccountIds.size > 0
                ? {
                    ...state.syncProgress,
                    currentAccountName: null,
                    activeAccountIds,
                  }
                : getIdleSyncProgress(),
          });
        }

        return nextState;
      });
    },
    restoreAccountSelection: (id, options) =>
      set(
        getAccountSelectionResetState({
          selectedAccountId: id,
          selection: { type: "smart", kind: "unread" },
          focusedPane: options?.focusedPane ?? "list",
        }),
      ),
    clearSelectedAccount: () =>
      set(
        getAccountSelectionResetState({
          selectedAccountId: null,
          selection: { type: "all" },
          focusedPane: "list",
        }),
      ),
    selectFeed: (feedId) =>
      set((state) =>
        state.subscriptionsWorkspace !== null ? state : getReaderScopeResetState(state, { type: "feed", feedId }),
      ),
    openAddedFeed: (accountId, feedId) =>
      set((state) => {
        if (state.subscriptionsWorkspace !== null) return state;
        const selection: UiStoreReaderSelection = { type: "feed", feedId };
        return state.selectedAccountId === accountId
          ? getReaderScopeResetState(state, selection, { viewMode: "all" })
          : getAccountSelectionResetState({
              selectedAccountId: accountId,
              selection,
              focusedPane: "list",
              viewMode: "all",
            });
      }),
    selectFeedFromCurrentContext: (feedId) =>
      set((state) =>
        state.subscriptionsWorkspace !== null
          ? state
          : getReaderScopeResetState(
              state,
              { type: "feed", feedId },
              { viewMode: getContextAwareScopeViewMode(state) },
            ),
      ),
    selectFolder: (folderId) =>
      set((state) =>
        getReaderScopeResetState(
          state,
          { type: "folder", folderId },
          { expandedFolderIds: new Set(state.expandedFolderIds).add(folderId) },
        ),
      ),
    selectFolderFromCurrentContext: (folderId) =>
      set((state) =>
        getReaderScopeResetState(
          state,
          { type: "folder", folderId },
          {
            viewMode: getContextAwareScopeViewMode(state),
            expandedFolderIds: new Set(state.expandedFolderIds).add(folderId),
          },
        ),
      ),
    selectSmartView: (kind) =>
      set((state) => getReaderScopeResetState(state, { type: "smart", kind }, { viewMode: getSmartViewMode(kind) })),
    selectFeedTag: (accountId, tagId) =>
      set((state) =>
        state.selectedAccountId !== accountId || state.subscriptionsWorkspace !== null
          ? state
          : getReaderScopeResetState(
              state,
              { type: "all", feedTagIds: [tagId] },
              { viewMode: getContextAwareScopeViewMode(state) },
            ),
      ),
    handleFeedTagDeleted: (accountId, tagId) =>
      set((state) => {
        if (state.selectedAccountId !== accountId) return state;
        const matches = (selection: UiStoreReaderSelection) =>
          selection.type === "all" && selection.feedTagIds?.length === 1 && selection.feedTagIds[0] === tagId;
        const selectionHistory = removeSelectionsFromHistory(state.selectionHistory, matches);
        if (matches(state.selection)) return getReaderScopeResetState({ selectionHistory }, { type: "all" });
        return selectionHistory === state.selectionHistory ? state : { selectionHistory };
      }),
    selectTag: (tagId) => set((state) => getReaderScopeResetState(state, { type: "tag", tagId })),
    selectTagFromCurrentContext: (tagId) =>
      set((state) => getReaderScopeResetState(state, { type: "tag", tagId }, { viewMode: "all" })),
    handleTagDeleted: (deletedTagId) =>
      set((state) => {
        const selectionHistory = removeSelectionsFromHistory(
          state.selectionHistory,
          (selection) => selection.type === "tag" && selection.tagId === deletedTagId,
        );
        if (state.selection.type !== "tag" || state.selection.tagId !== deletedTagId) {
          return selectionHistory === state.selectionHistory ? state : { selectionHistory };
        }

        return getReaderScopeResetState({ selectionHistory }, { type: "all" });
      }),
    selectAll: () => set((state) => getReaderScopeResetState(state, { type: "all" })),
    restoreSelectionFromHistory: (index, options) =>
      set((state) => {
        const selection = state.selectionHistory.entries[index];
        if (selection === undefined) {
          return state;
        }

        const expandedFolderId = selection.type === "folder" ? selection.folderId : options?.expandFolderId;
        return {
          ...getReaderScopeResetState(state, selection, {
            selectionHistory: { entries: state.selectionHistory.entries, index },
            viewMode: getRestoredSelectionViewMode(selection, state),
            ...(expandedFolderId ? { expandedFolderIds: new Set(state.expandedFolderIds).add(expandedFolderId) } : {}),
          }),
          ...(selection.type === "feed" ||
          selection.type === "folder" ||
          (selection.type === "all" && selection.feedTagIds?.length)
            ? { isFeedsSectionOpen: true }
            : {}),
          ...(selection.type === "tag" ? { isTagsSectionOpen: true } : {}),
          ...((selection.type === "all" || selection.type === "folder") && selection.feedTagIds?.length
            ? { isFeedTagsSectionOpen: true }
            : {}),
        };
      }),
    resumeReading: (position, folderId) =>
      set((state) => {
        if (
          state.selectedAccountId !== position.accountId ||
          state.subscriptionsWorkspace ||
          state.browserCloseInFlight
        ) {
          return state;
        }
        const { selection, articleId, viewMode } = position;
        return {
          ...getReaderScopeResetState(state, selection, {
            viewMode,
            ...(folderId && { expandedFolderIds: new Set(state.expandedFolderIds).add(folderId) }),
          }),
          ...(selection.type === "feed" ||
          selection.type === "folder" ||
          (selection.type === "all" && selection.feedTagIds?.length)
            ? { isFeedsSectionOpen: true }
            : {}),
          ...(selection.type === "tag" ? { isTagsSectionOpen: true } : {}),
          ...((selection.type === "all" || selection.type === "folder") && selection.feedTagIds?.length
            ? { isFeedTagsSectionOpen: true }
            : {}),
          sidebarOpen: state.layoutMode === "wide" && state.sidebarOpen,
          selectedArticleId: articleId,
          readingResume: position,
          articleEngagement: "reading",
          contentMode: "reader",
          focusedPane: "content",
          articleNavigationDirection: null,
          retainedArticleIds: getRetainedArticleIdsAfterSelectingArticle({
            articleId,
            viewMode,
            currentRetainedArticleIds: new Set(),
          }),
        };
      }),
    selectArticle: (id, options) =>
      set((state) =>
        state.subscriptionsWorkspace !== null
          ? state
          : (() => {
              const nextContentMode = state.contentMode === "browser" ? "browser" : "reader";
              return {
                accountPaneOpen: false,
                readingResume:
                  state.readingResume?.articleId === id && state.readingResume.retained ? state.readingResume : null,
                selectedArticleId: id,
                articleEngagement: options?.engagement ?? "reading",
                contentMode: nextContentMode,
                focusedPane: "content",
                articleNavigationDirection: options?.navigationDirection ?? null,
                retainedArticleIds: getRetainedArticleIdsAfterSelectingArticle({
                  articleId: id,
                  viewMode: state.viewMode,
                  currentRetainedArticleIds: withoutResumedArticle(state),
                }),
              };
            })(),
      ),
    clearArticle: () =>
      set((state) => {
        const closedArticleId = state.selectedArticleId;
        const cleared = {
          readingResume: null,
          retainedArticleIds: withoutResumedArticle(state),
          selectedArticleId: null,
          contentMode: "empty",
        } satisfies Partial<UiState>;
        if (closedArticleId === null || !state.articleReaderScrollPositions.has(closedArticleId)) {
          return cleared;
        }

        const articleReaderScrollPositions = new Map(state.articleReaderScrollPositions);
        articleReaderScrollPositions.delete(closedArticleId);
        return { ...cleared, articleReaderScrollPositions };
      }),
    ...createUiStoreReaderBrowserActions(set),
    setViewMode: (mode) =>
      set({
        viewMode: mode,
        recentlyReadIds: new Set(),
        retainedArticleIds: new Set(),
        ...getResetArticleReaderScrollState(),
      }),
    setHasNextArticle: (hasNext) => set({ hasNextArticle: hasNext }),
    toggleFolder: (folderId) =>
      set((state) => {
        const next = new Set(state.expandedFolderIds);
        if (next.has(folderId)) next.delete(folderId);
        else next.add(folderId);
        return { expandedFolderIds: next };
      }),
    setExpandedFolders: (folderIds) => set({ expandedFolderIds: new Set(folderIds) }),
    setIsFeedsSectionOpen: (open) =>
      set((state) => ({
        isFeedsSectionOpen: typeof open === "function" ? open(state.isFeedsSectionOpen) : open,
      })),
    setIsTagsSectionOpen: (open) =>
      set((state) => ({
        isTagsSectionOpen: typeof open === "function" ? open(state.isTagsSectionOpen) : open,
      })),
    setIsFeedTagsSectionOpen: (open) =>
      set((state) => ({
        isFeedTagsSectionOpen: typeof open === "function" ? open(state.isFeedTagsSectionOpen) : open,
      })),
    ...createUiStoreReaderSubscriptionsActions(set, runtime),
    addRecentlyRead: (id) =>
      set((state) => {
        const next = new Set(state.recentlyReadIds);
        next.add(id);
        return { recentlyReadIds: next };
      }),
    removeRecentlyRead: (id) =>
      set((state) => {
        if (!state.recentlyReadIds.has(id)) {
          return state;
        }

        const next = new Set(state.recentlyReadIds);
        next.delete(id);
        return { recentlyReadIds: next };
      }),
    clearRecentlyRead: () => set({ recentlyReadIds: new Set() }),
    retainArticle: (id) =>
      set((state) => ({
        retainedArticleIds: addRetainedArticle(state.retainedArticleIds, id),
      })),
    retainArticles: (ids) =>
      set((state) => ({
        retainedArticleIds: addRetainedArticles(state.retainedArticleIds, ids),
      })),
    clearRetainedArticles: () => set({ retainedArticleIds: new Set() }),
    setArticleReaderScrollPosition: (articleId, scrollTop) =>
      set((state) => {
        const normalizedScrollTop = Math.max(0, Math.round(scrollTop));
        if (state.articleReaderScrollPositions.get(articleId) === normalizedScrollTop) {
          return state;
        }

        const articleReaderScrollPositions = new Map(state.articleReaderScrollPositions);
        articleReaderScrollPositions.set(articleId, normalizedScrollTop);
        if (articleReaderScrollPositions.size > MAX_READER_SCROLL_ENTRIES) {
          const oldestArticleId = articleReaderScrollPositions.keys().next().value;
          if (oldestArticleId !== undefined) {
            articleReaderScrollPositions.delete(oldestArticleId);
          }
        }
        return { articleReaderScrollPositions };
      }),
  };
}
