import type { ComponentType } from "react";
import type { SyncProgressEventDto } from "@/api/schemas/sync-progress";
import type { ConfirmDialogVariant } from "@/design-system";
import type { AccountSetupSession, AccountSetupSessionOwner } from "@/lib/account/account-setup-session.types";
import type { AddAccountProviderKind } from "@/lib/account/add-account-form";
import type { WebPreviewSessionMode } from "@/lib/articles/article-display";
import type {
  ArticleNavigationDirection,
  BrowserNavigationState,
  ContentMode,
  FocusedPane,
  LayoutMode,
  PendingBrowserCloseAction,
} from "@/lib/layout/layout-state.types";
import type { ReaderQuerySelection } from "@/lib/reader/reader-query";
import type { SelectionHistory } from "@/lib/reader/selection-history";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import type { SettingsCategory } from "@/lib/settings/settings-category.types";
import type { SettingsControlFocusRequest, SettingsSearchTarget } from "@/lib/settings/settings-search-catalog";
import type { SmartViewKind } from "@/lib/sidebar/smart-view.types";
import type { SubscriptionSummaryFilterKey } from "@/lib/subscriptions/subscriptions-index.types";
import type { ShowToastOptions, ToastData } from "@/lib/ui/toast.types";
import type { ReadingPosition } from "@/schemas/reading-position";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";

export type UiStoreReaderSelection = ReaderQuerySelection;

export type ArticleEngagement = "preview" | "reading";

type SettingsFirstRunDestination = "url" | "opml";

export type SettingsFirstRunIntent =
  | { phase: "create"; destination: SettingsFirstRunDestination }
  | { phase: "sync"; destination: SettingsFirstRunDestination; accountId: string }
  | { phase: "focus-opml"; accountId: string };

type ToastAnnouncement = {
  id: number;
  message: string;
};

type SubscriptionsIndexNavigationRequest = Readonly<{
  accountId: string | null;
  summaryFilter: SubscriptionSummaryFilterKey;
  feedId?: string;
  retryAction?: import("@/lib/ui/toast.types").ToastAction;
}>;

type SubscriptionsWorkspace = {
  kind: "index";
  accountId: string | null;
  returnState?: SubscriptionsWorkspaceReturnState;
  navigationRequest?: SubscriptionsIndexNavigationRequest;
};

export type { SyncProgressEventDto } from "@/api/schemas/sync-progress";

type SyncProgressStage = "started" | "account_started" | "account_finished" | "finished";
type SyncProgressKind = "manual_all" | "manual_account" | "automatic";

export type SyncProgressUiState = {
  active: boolean;
  sessionId: number | null;
  currentAccountName: string | null;
  activeAccountIds: Set<string>;
  kind: SyncProgressKind | null;
  stage: SyncProgressStage | null;
  total: number;
  completed: number;
  lastSettledSessionId: number;
};

export type UiState = {
  layoutMode: LayoutMode;
  focusedPane: FocusedPane;
  sidebarOpen: boolean;
  accountPaneOpen: boolean;
  contentMode: ContentMode;
  selectedAccountId: string | null;
  selection: UiStoreReaderSelection;
  selectionHistory: SelectionHistory;
  selectedArticleId: string | null;
  articleEngagement: ArticleEngagement;
  viewMode: ViewMode;
  browserUrl: string | null;
  browserRequestId: number;
  browserArticleId: string | null;
  webPreviewSessionMode: WebPreviewSessionMode;
  browserNavigationState: BrowserNavigationState | null;
  browserCloseInFlight: boolean;
  pendingBrowserCloseAction: PendingBrowserCloseAction | null;
  pendingBrowserCloseActionQueue: PendingBrowserCloseAction[];
  articleNavigationDirection: ArticleNavigationDirection | null;
  // Published by the article list pane, which owns the navigable list (search results
  // included). The content pane must not re-derive it from its own source-agnostic list.
  hasNextArticle: boolean;
  expandedFolderIds: Set<string>;
  isFeedsSectionOpen: boolean;
  isTagsSectionOpen: boolean;
  settingsOpen: boolean;
  settingsSearchRequest: SettingsControlFocusRequest | null;
  settingsCategory: SettingsCategory;
  settingsAccountId: string | null;
  settingsAddAccount: boolean;
  settingsAddAccountInitialKind: AddAccountProviderKind | null;
  settingsFirstRunIntent: SettingsFirstRunIntent | null;
  settingsLoading: boolean;
  subscriptionsWorkspace: SubscriptionsWorkspace | null;
  subscriptionsIndexReturnStates: Map<string | null, SubscriptionsWorkspaceReturnState>;
  syncProgress: SyncProgressUiState;
  accountSetupSession: AccountSetupSession | null;
  commandPaletteOpen: boolean;
  shortcutsHelpOpen: boolean;
  isAddFeedDialogOpen: boolean;
  toastMessage: ToastData | null;
  operationToast: ToastData | null;
  companionToast: ToastData | null;
  toastAnnouncements: ToastAnnouncement[];
  recentlyReadIds: Set<string>;
  retainedArticleIds: Set<string>;
  readingResume: ReadingPosition | null;
  articleReaderScrollPositions: Map<string, number>;
  confirmDialog: {
    open: boolean;
    message: string;
    actionLabel: string | null;
    actionAccessibleLabel: string | null;
    variant: ConfirmDialogVariant;
    icon: ComponentType<{ className?: string }> | null;
    onConfirm: (() => void | Promise<void>) | null;
  };
};

export type UiActions = {
  setLayoutMode: (mode: LayoutMode) => void;
  setFocusedPane: (pane: FocusedPane) => void;
  openSidebar: () => void;
  closeSidebar: () => void;
  toggleSidebar: () => void;
  openAccountPane: () => void;
  closeAccountPane: () => void;
  toggleAccountPane: () => void;
  selectAccount: (id: string) => void;
  handleAccountDeleted: (deletedAccountId: string, remainingAccountIds: readonly string[]) => void;
  restoreAccountSelection: (id: string, options?: { focusedPane?: FocusedPane }) => void;
  clearSelectedAccount: () => void;
  selectFeed: (feedId: string) => void;
  openAddedFeed: (accountId: string, feedId: string) => void;
  selectFeedFromCurrentContext: (feedId: string) => void;
  selectFolder: (folderId: string) => void;
  selectFolderFromCurrentContext: (folderId: string) => void;
  selectSmartView: (kind: SmartViewKind) => void;
  selectFeedTag: (accountId: string, tagId: string) => void;
  setFeedTagFilter: (accountId: string, owner: UiStoreReaderSelection, ids: string[]) => void;
  selectTag: (tagId: string) => void;
  selectTagFromCurrentContext: (tagId: string) => void;
  handleTagDeleted: (deletedTagId: string) => void;
  selectAll: () => void;
  restoreSelectionFromHistory: (index: number, options?: { expandFolderId?: string | null }) => void;
  resumeReading: (position: ReadingPosition, folderId: string | null) => void;
  selectArticle: (
    id: string,
    options?: {
      engagement?: ArticleEngagement;
      navigationDirection?: ArticleNavigationDirection | null;
    },
  ) => void;
  clearArticle: () => void;
  openBrowser: (url: string) => void;
  closeBrowser: () => void;
  setWebPreviewSessionMode: (mode: WebPreviewSessionMode) => void;
  setBrowserNavigationState: (state: BrowserNavigationState | null) => void;
  setBrowserCloseInFlight: (inFlight: boolean) => void;
  setPendingBrowserCloseAction: (action: PendingBrowserCloseAction | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setHasNextArticle: (hasNext: boolean) => void;
  toggleFolder: (folderId: string) => void;
  setExpandedFolders: (folderIds: Iterable<string>) => void;
  setIsFeedsSectionOpen: (open: boolean | ((current: boolean) => boolean)) => void;
  setIsTagsSectionOpen: (open: boolean | ((current: boolean) => boolean)) => void;
  openSettings: (tab?: SettingsCategory) => void;
  openSettingsSearchTarget: (target: SettingsSearchTarget) => void;
  closeSettings: () => void;
  openAddFeedDialog: () => void;
  closeAddFeedDialog: () => void;
  setSettingsCategory: (cat: SettingsCategory) => void;
  openSettingsAccount: (id: string) => void;
  openSettingsAddAccount: (initialKind?: AddAccountProviderKind, destination?: SettingsFirstRunDestination) => void;
  setSettingsAccountId: (id: string | null) => void;
  setSettingsAddAccount: (show: boolean, initialKind?: AddAccountProviderKind) => void;
  setSettingsAccountsView: (
    accountId: string | null,
    addAccount: boolean,
    initialKind?: AddAccountProviderKind,
  ) => void;
  setSettingsLoading: (loading: boolean) => void;
  openSubscriptionsIndex: (
    state?: SubscriptionsWorkspaceReturnState,
    navigationRequest?: SubscriptionsIndexNavigationRequest,
    accountId?: string | null,
  ) => void;
  closeSubscriptionsWorkspace: (returnState?: SubscriptionsWorkspaceReturnState) => void;
  switchSubscriptionsAccount: (
    accountId: string | null,
    returnState: SubscriptionsWorkspaceReturnState,
    preserveRequest?: boolean,
  ) => void;
  retainSubscriptionsIndexState: (returnState: SubscriptionsWorkspaceReturnState) => void;
  consumeSubscriptionsNavigationRequest: (request: SubscriptionsIndexNavigationRequest) => void;
  applySyncProgress: (event: SyncProgressEventDto) => void;
  clearSyncProgress: () => void;
  startAccountSetupVerification: () => void;
  startAccountSetup: (accountId: string, options?: { owner?: AccountSetupSessionOwner }) => void;
  markAccountSetupFailed: (accountId: string, errorMessage?: string) => void;
  markAccountSetupSucceeded: (accountId: string) => void;
  clearAccountSetup: () => void;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  toggleCommandPalette: () => void;
  openShortcutsHelp: () => void;
  closeShortcutsHelp: () => void;
  showToast: (message: string | ToastData, options?: ShowToastOptions) => void;
  clearToast: () => void;
  clearOperationToast: (slot?: OperationToastSlot) => void;
  clearToastAnnouncement: (id: number) => void;
  addRecentlyRead: (id: string) => void;
  removeRecentlyRead: (id: string) => void;
  clearRecentlyRead: () => void;
  retainArticle: (id: string) => void;
  retainArticles: (ids: readonly string[]) => void;
  clearRetainedArticles: () => void;
  setArticleReaderScrollPosition: (articleId: string, scrollTop: number) => void;
  showConfirm: (
    message: string,
    onConfirm: () => void | Promise<void>,
    options?: {
      actionLabel?: string;
      actionAccessibleLabel?: string;
      variant?: ConfirmDialogVariant;
      icon?: ComponentType<{ className?: string }>;
    },
  ) => void;
  closeConfirm: () => void;
};

export type UiStoreState = UiState & UiActions;

export type UiStoreShellState = Pick<
  UiStoreState,
  "layoutMode" | "focusedPane" | "sidebarOpen" | "accountPaneOpen" | "commandPaletteOpen" | "shortcutsHelpOpen"
>;

export type UiStoreLayoutState = Pick<
  UiStoreState,
  "layoutMode" | "focusedPane" | "sidebarOpen" | "accountPaneOpen" | "subscriptionsWorkspace"
>;

export type UiStoreReaderState = Pick<
  UiStoreState,
  | "selectedAccountId"
  | "selection"
  | "selectionHistory"
  | "selectedArticleId"
  | "articleEngagement"
  | "viewMode"
  | "contentMode"
  | "browserUrl"
  | "browserArticleId"
  | "webPreviewSessionMode"
  | "browserNavigationState"
  | "browserCloseInFlight"
  | "pendingBrowserCloseAction"
  | "pendingBrowserCloseActionQueue"
  | "articleNavigationDirection"
  | "expandedFolderIds"
  | "isFeedsSectionOpen"
  | "isTagsSectionOpen"
  | "recentlyReadIds"
  | "retainedArticleIds"
  | "readingResume"
  | "articleReaderScrollPositions"
>;

export type UiStoreReaderSelectionState = UiStoreReaderState;

export type UiStoreSettingsState = Pick<
  UiStoreState,
  | "settingsOpen"
  | "settingsCategory"
  | "settingsAccountId"
  | "settingsAddAccount"
  | "settingsAddAccountInitialKind"
  | "settingsLoading"
>;

export type UiStoreSettingsModalState = UiStoreSettingsState;

export type UiStoreDialogState = Pick<
  UiStoreState,
  "isAddFeedDialogOpen" | "toastMessage" | "confirmDialog" | "accountSetupSession"
>;

export type OperationToastSlot = "operationToast" | "companionToast";
export type UiStoreToastState = Pick<UiStoreState, "toastMessage" | OperationToastSlot | "toastAnnouncements">;

export type UiStoreSyncProgressState = Pick<UiStoreState, "syncProgress">;

export type UiStoreAccountSetupState = Pick<UiStoreState, "accountSetupSession">;

export type UiStoreLayoutActions = Pick<
  UiStoreState,
  | "setLayoutMode"
  | "setFocusedPane"
  | "openSidebar"
  | "closeSidebar"
  | "toggleSidebar"
  | "openAccountPane"
  | "closeAccountPane"
  | "toggleAccountPane"
  | "openSubscriptionsIndex"
  | "closeSubscriptionsWorkspace"
  | "openCommandPalette"
  | "closeCommandPalette"
  | "toggleCommandPalette"
  | "openShortcutsHelp"
  | "closeShortcutsHelp"
>;

export type UiStoreReaderActions = Pick<
  UiStoreState,
  | "selectAccount"
  | "handleAccountDeleted"
  | "restoreAccountSelection"
  | "clearSelectedAccount"
  | "selectFeed"
  | "openAddedFeed"
  | "selectFeedFromCurrentContext"
  | "selectFolder"
  | "selectFolderFromCurrentContext"
  | "selectSmartView"
  | "selectFeedTag"
  | "setFeedTagFilter"
  | "selectTag"
  | "selectTagFromCurrentContext"
  | "handleTagDeleted"
  | "selectAll"
  | "restoreSelectionFromHistory"
  | "resumeReading"
  | "selectArticle"
  | "clearArticle"
  | "openBrowser"
  | "closeBrowser"
  | "setWebPreviewSessionMode"
  | "setBrowserNavigationState"
  | "setBrowserCloseInFlight"
  | "setPendingBrowserCloseAction"
  | "setViewMode"
  | "toggleFolder"
  | "setExpandedFolders"
  | "setIsFeedsSectionOpen"
  | "setIsTagsSectionOpen"
  | "openSubscriptionsIndex"
  | "closeSubscriptionsWorkspace"
  | "switchSubscriptionsAccount"
  | "retainSubscriptionsIndexState"
  | "consumeSubscriptionsNavigationRequest"
  | "addRecentlyRead"
  | "removeRecentlyRead"
  | "clearRecentlyRead"
  | "retainArticle"
  | "retainArticles"
  | "clearRetainedArticles"
  | "setArticleReaderScrollPosition"
>;

export type UiStoreReaderSelectionActions = Pick<
  UiStoreState,
  | "selectAccount"
  | "handleAccountDeleted"
  | "restoreAccountSelection"
  | "clearSelectedAccount"
  | "selectFeed"
  | "selectFeedFromCurrentContext"
  | "selectFolder"
  | "selectFolderFromCurrentContext"
  | "selectSmartView"
  | "selectFeedTag"
  | "setFeedTagFilter"
  | "selectTag"
  | "selectTagFromCurrentContext"
  | "handleTagDeleted"
  | "selectAll"
  | "restoreSelectionFromHistory"
  | "resumeReading"
  | "selectArticle"
  | "clearArticle"
  | "openBrowser"
  | "closeBrowser"
  | "setWebPreviewSessionMode"
  | "setBrowserNavigationState"
  | "setBrowserCloseInFlight"
  | "setPendingBrowserCloseAction"
  | "setViewMode"
  | "toggleFolder"
  | "setExpandedFolders"
  | "setIsFeedsSectionOpen"
  | "setIsTagsSectionOpen"
  | "addRecentlyRead"
  | "removeRecentlyRead"
  | "clearRecentlyRead"
  | "retainArticle"
  | "retainArticles"
  | "clearRetainedArticles"
  | "setArticleReaderScrollPosition"
>;

export type UiStoreSettingsActions = Pick<
  UiStoreState,
  | "openSettings"
  | "openSettingsSearchTarget"
  | "closeSettings"
  | "setSettingsCategory"
  | "openSettingsAccount"
  | "openSettingsAddAccount"
  | "setSettingsAccountId"
  | "setSettingsAddAccount"
  | "setSettingsAccountsView"
  | "setSettingsLoading"
>;

export type UiStoreSettingsModalActions = UiStoreSettingsActions;

export type UiStoreDialogActions = Pick<
  UiStoreState,
  | "openAddFeedDialog"
  | "closeAddFeedDialog"
  | "showToast"
  | "clearToast"
  | "startAccountSetupVerification"
  | "startAccountSetup"
  | "markAccountSetupFailed"
  | "markAccountSetupSucceeded"
  | "clearAccountSetup"
  | "showConfirm"
  | "closeConfirm"
>;

export type UiStoreToastActions = Pick<
  UiStoreState,
  "showToast" | "clearToast" | "clearOperationToast" | "clearToastAnnouncement"
>;

export type UiStoreSyncProgressActions = Pick<UiStoreState, "applySyncProgress" | "clearSyncProgress">;

export type UiStoreAccountSetupActions = Pick<
  UiStoreState,
  | "startAccountSetupVerification"
  | "startAccountSetup"
  | "markAccountSetupFailed"
  | "markAccountSetupSucceeded"
  | "clearAccountSetup"
>;
