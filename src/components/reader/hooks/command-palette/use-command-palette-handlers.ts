import { useLayoutEffect, useRef } from "react";
import {
  getFeedLandingFailureMessage,
  translateCommandPaletteMessage,
} from "@/components/reader/hooks/feed-landing-message";

export { translateCommandPaletteFallbackMessage } from "@/components/reader/hooks/feed-landing-message";

import { type RuntimeDevScenario, runRuntimeDevScenario } from "@/dev/scenario-runtime";
import type { FeedLandingResult } from "@/hooks/use-feed-landing";
import { executeAction } from "@/lib/actions";
import { type AppAction, isAppAction, isAppActionAvailable } from "@/lib/app-actions";
import { createCommandPaletteHistoryValue } from "@/lib/command-palette/command-history";
import { addToHistory } from "@/lib/command-palette/command-history-storage";
import { hasFeedTagFilter, standaloneFeedTagId } from "@/lib/reader/reader-query";
import { getSettingsSearchActionTarget } from "@/lib/settings/settings-search-catalog";
import { getErrorMessage } from "@/lib/ui/errors";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";
import type { PaletteAction } from "../../command-palette.types";

type UseCommandPaletteHandlersParams = {
  closePalette: () => void;
  openShortcutsHelp: () => void;
  showToast: (message: string | ToastData) => void;
  selectedAccountId: string | null;
  manualUpdateCheckAvailable?: boolean;
  selectFeedFromCurrentContext: (feedId: string) => void;
  selectTagFromCurrentContext: (tagId: string) => void;
  selectArticle: (articleId: string) => void;
  openFeedLanding: (feedId: string) => Promise<FeedLandingResult>;
  paletteSessionId: number;
  commandPaletteOpen?: boolean;
  canSelectArticle: (feedId: string, articleId: string) => boolean;
  canSelectTag?: (tagId: string) => boolean;
  canSelectFolder?: (folderId: string) => boolean;
  selectFolderFromCurrentContext: (folderId: string) => void;
};

type UseCommandPaletteHandlersResult = {
  handleActionSelect: (action: PaletteAction["id"]) => void;
  handleFeedSelect: (feedId: string) => void;
  handleFolderSelect: (folderId: string) => void;
  handleTagSelect: (tagId: string) => void;
  handleArticleSelect: (feedId: string, articleId: string) => void;
  handleDevScenarioSelect: (scenarioId: RuntimeDevScenario["id"]) => void;
};

type UiState = ReturnType<typeof useUiStore.getState>;
type SettingsSearchTarget = NonNullable<ReturnType<typeof getSettingsSearchActionTarget>>;
type SmartViewAction = "show-smart-all" | "show-smart-unread" | "show-smart-starred" | "show-smart-recent";

function isSmartViewAction(action: PaletteAction["id"]): action is SmartViewAction {
  return (
    action === "show-smart-unread" ||
    action === "show-smart-starred" ||
    action === "show-smart-recent" ||
    action === "show-smart-all"
  );
}

function applySmartViewAction(action: SmartViewAction) {
  const uiStore = useUiStore.getState();
  switch (action) {
    case "show-smart-all":
      uiStore.selectAll();
      break;
    case "show-smart-unread":
      uiStore.selectSmartView("unread");
      break;
    case "show-smart-starred":
      uiStore.selectSmartView("starred");
      break;
    case "show-smart-recent":
      uiStore.selectSmartView("recent");
      break;
  }
}

function isAccountScopedAction(action: AppAction): boolean {
  return action === "open-add-feed" || action === "sync-all" || action === "mark-all-read";
}

export function useCommandPaletteHandlers({
  closePalette,
  openShortcutsHelp,
  showToast,
  selectedAccountId,
  manualUpdateCheckAvailable,
  selectFeedFromCurrentContext,
  selectTagFromCurrentContext,
  selectArticle,
  openFeedLanding,
  paletteSessionId,
  commandPaletteOpen = true,
  canSelectArticle,
  canSelectTag = () => true,
  canSelectFolder = () => true,
  selectFolderFromCurrentContext,
}: UseCommandPaletteHandlersParams): UseCommandPaletteHandlersResult {
  const feedLandingRequestIdRef = useRef(0);
  const devScenarioRequestIdRef = useRef(0);
  const selectedAccountIdRef = useRef(selectedAccountId);
  const paletteSessionIdRef = useRef(paletteSessionId);
  const commandPaletteOpenRef = useRef(commandPaletteOpen);
  const submittedPaletteSelectionRef = useRef<string | null>(null);
  // These refs are read-only inside handler closures invoked from user events
  // (never during this hook's own render output), so syncing them outside
  // render is safe. They use useLayoutEffect rather than useEffect because
  // they are stale-async guards (feed-landing/dev-scenario request ids,
  // submitted-selection claims): a passive effect is scheduled as a macrotask
  // and would leave a window, after commit but before the effect runs, where
  // an in-flight promise's microtask continuation (e.g. openFeedLanding().then())
  // could read the pre-switch ref value and apply a stale completion. Layout
  // effects run synchronously in the commit phase, before any microtask can
  // observe the old ref value.
  useLayoutEffect(() => {
    selectedAccountIdRef.current = selectedAccountId;
    feedLandingRequestIdRef.current += 1;
    devScenarioRequestIdRef.current += 1;
  }, [selectedAccountId]);
  useLayoutEffect(() => {
    paletteSessionIdRef.current = paletteSessionId;
    submittedPaletteSelectionRef.current = null;
    devScenarioRequestIdRef.current += 1;
  }, [paletteSessionId]);
  useLayoutEffect(() => {
    commandPaletteOpenRef.current = commandPaletteOpen;
  }, [commandPaletteOpen]);

  function tryClaimPaletteSubmit(selectionKey: string) {
    const submitKey = `${paletteSessionIdRef.current}:${selectionKey}`;
    if (!commandPaletteOpenRef.current || submittedPaletteSelectionRef.current === submitKey) {
      return false;
    }

    submittedPaletteSelectionRef.current = submitKey;
    return true;
  }

  function handleShortcutsHelpAction() {
    if (!tryClaimPaletteSubmit("action:open-shortcuts-help")) {
      return;
    }

    openShortcutsHelp();
    closePalette();
  }

  function handleSmartViewAction(action: SmartViewAction) {
    if (!tryClaimPaletteSubmit(`action:${action}`)) {
      return;
    }

    applySmartViewAction(action);
    closePalette();
  }

  function handleSettingsSearchAction(action: PaletteAction["id"], setting: SettingsSearchTarget, uiState: UiState) {
    if (uiState.shortcutsHelpOpen || uiState.isAddFeedDialogOpen || uiState.confirmDialog.open) {
      return;
    }

    if (!tryClaimPaletteSubmit(`action:${action}`)) {
      return;
    }

    uiState.openSettingsSearchTarget(setting);
    closePalette();
  }

  function isPaletteAppActionAllowed(action: AppAction, uiState: UiState): boolean {
    if (action === "mark-all-read" && hasFeedTagFilter(uiState.selection) && !standaloneFeedTagId(uiState.selection)) {
      return false;
    }

    if (action === "check-for-updates" && manualUpdateCheckAvailable === false) {
      return false;
    }

    const available = isAppActionAvailable(action, "commandPalette", {
      selectedAccountId: selectedAccountIdRef.current,
      selectedArticleId: uiState.selectedArticleId,
      contentMode: uiState.contentMode,
      commandPaletteOpen: commandPaletteOpenRef.current,
      settingsOpen: uiState.settingsOpen,
      shortcutsHelpOpen: uiState.shortcutsHelpOpen,
      isAddFeedDialogOpen: uiState.isAddFeedDialogOpen,
    });
    if (!available) {
      return false;
    }

    return selectedAccountIdRef.current !== null || !isAccountScopedAction(action);
  }

  function handleActionSelect(action: PaletteAction["id"]) {
    if (!commandPaletteOpenRef.current) {
      return;
    }

    if (action === "open-shortcuts-help") {
      handleShortcutsHelpAction();
      return;
    }

    if (isSmartViewAction(action)) {
      handleSmartViewAction(action);
      return;
    }

    const uiState = useUiStore.getState();
    const setting = getSettingsSearchActionTarget(action);
    if (setting !== null) {
      handleSettingsSearchAction(action, setting, uiState);
      return;
    }

    if (!isAppAction(action) || !isPaletteAppActionAllowed(action, uiState)) {
      return;
    }

    if (!tryClaimPaletteSubmit(`action:${action}`)) {
      return;
    }

    addToHistory(createCommandPaletteHistoryValue({ kind: "action", id: action }));
    executeAction(action);
    closePalette();
  }

  function handleFeedSelect(feedId: string) {
    if (!tryClaimPaletteSubmit(`feed:${feedId}`)) {
      return;
    }

    const requestId = feedLandingRequestIdRef.current + 1;
    feedLandingRequestIdRef.current = requestId;
    const requestAccountId = selectedAccountIdRef.current;
    addToHistory(createCommandPaletteHistoryValue({ kind: "feed", id: feedId }));
    void openFeedLanding(feedId)
      .then((result) => {
        if (requestId !== feedLandingRequestIdRef.current || requestAccountId !== selectedAccountIdRef.current) {
          return;
        }

        const message = getFeedLandingFailureMessage(result);
        if (message !== undefined) {
          showToast({
            message: translateCommandPaletteMessage("feed_landing_failed", {
              feedId,
              message,
            }),
            severity: "error",
          });
        }
      })
      .catch((error) => {
        if (requestId !== feedLandingRequestIdRef.current || requestAccountId !== selectedAccountIdRef.current) {
          return;
        }

        showToast({
          message: translateCommandPaletteMessage("feed_landing_failed", {
            feedId,
            message: getErrorMessage(error),
          }),
          severity: "error",
        });
      });
    closePalette();
  }

  function handleFolderSelect(folderId: string) {
    if (!canSelectFolder(folderId)) {
      return;
    }

    if (!tryClaimPaletteSubmit(`folder:${folderId}`)) {
      return;
    }

    addToHistory(createCommandPaletteHistoryValue({ kind: "folder", id: folderId }));
    selectFolderFromCurrentContext(folderId);
    closePalette();
  }

  function handleTagSelect(tagId: string) {
    if (!canSelectTag(tagId)) {
      return;
    }

    if (!tryClaimPaletteSubmit(`tag:${tagId}`)) {
      return;
    }

    addToHistory(createCommandPaletteHistoryValue({ kind: "tag", id: tagId }));
    selectTagFromCurrentContext(tagId);
    closePalette();
  }

  function handleArticleSelect(feedId: string, articleId: string) {
    if (!canSelectArticle(feedId, articleId)) {
      return;
    }

    if (!tryClaimPaletteSubmit(`article:${articleId}`)) {
      return;
    }

    addToHistory(createCommandPaletteHistoryValue({ kind: "article", id: articleId }));
    selectFeedFromCurrentContext(feedId);
    selectArticle(articleId);
    closePalette();
  }

  function handleDevScenarioSelect(scenarioId: RuntimeDevScenario["id"]) {
    if (!tryClaimPaletteSubmit(`scenario:${scenarioId}`)) {
      return;
    }

    const requestId = devScenarioRequestIdRef.current + 1;
    devScenarioRequestIdRef.current = requestId;
    const requestAccountId = selectedAccountIdRef.current;
    const requestPaletteSessionId = paletteSessionIdRef.current;
    void runRuntimeDevScenario(scenarioId).catch((error) => {
      if (
        requestId !== devScenarioRequestIdRef.current ||
        requestAccountId !== selectedAccountIdRef.current ||
        requestPaletteSessionId !== paletteSessionIdRef.current
      ) {
        return;
      }

      showToast({
        message: translateCommandPaletteMessage("dev_scenario_failed", {
          scenarioId,
          message: getErrorMessage(error),
        }),
        severity: "error",
      });
    });
    closePalette();
  }

  return {
    handleActionSelect,
    handleFeedSelect,
    handleFolderSelect,
    handleTagSelect,
    handleArticleSelect,
    handleDevScenarioSelect,
  };
}
