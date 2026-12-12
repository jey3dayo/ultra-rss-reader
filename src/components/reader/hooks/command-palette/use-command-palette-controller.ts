import { useEffect, useRef, useState } from "react";
import { useCommandPaletteActions } from "@/components/reader/hooks/command-palette/use-command-palette-actions";
import { useCommandPaletteData } from "@/components/reader/hooks/command-palette/use-command-palette-data";
import { useCommandPaletteHandlers } from "@/components/reader/hooks/command-palette/use-command-palette-handlers";
import { useCommandPaletteRuntime } from "@/components/reader/hooks/command-palette/use-command-palette-runtime";
import { useCommandPaletteUiState } from "@/components/reader/hooks/command-palette/use-command-palette-ui-state";
import { useCommandPaletteViewProps } from "@/components/reader/hooks/command-palette/use-command-palette-view-props";
import { useCachedReaderAccountId } from "@/hooks/use-accounts";
import { useFeedLanding } from "@/hooks/use-feed-landing";
import { useStableOpenTranslation } from "@/lib/i18n/use-stable-open-translation";
import type { CommandPaletteControllerResult } from "../../command-palette.types";

export function useCommandPaletteController(): CommandPaletteControllerResult {
  const {
    open,
    closeCommandPalette,
    openShortcutsHelp,
    showToast,
    selectedAccountId: storedAccountId,
    selectFeedFromCurrentContext,
    selectFolderFromCurrentContext,
    selectTagFromCurrentContext,
    selectArticle,
    platformKind,
    manualUpdateCheckAvailable,
    manualUpdateCheckAvailabilityKnown,
    shortcutPrefs,
  } = useCommandPaletteUiState();
  const t = useStableOpenTranslation("reader", open);
  const selectedAccountId = useCachedReaderAccountId(storedAccountId);
  const openFeedLanding = useFeedLanding(selectedAccountId);
  const selectedAccountIdRef = useRef(selectedAccountId);
  // paletteSessionId must be visible to useCommandPaletteHandlers within the
  // same render that flips `open`, so it is derived with React's documented
  // "adjust state during render" pattern (see
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders)
  // rather than mirrored into a ref via useEffect (which would lag one paint
  // behind and let the previous session's submitted-selection guard survive
  // into the reopened palette).
  const [paletteSessionId, setPaletteSessionId] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPaletteSessionId((id) => id + 1);
    }
  }
  const { input, setInput, devScenarios, prefix, query, deferredQuery } = useCommandPaletteRuntime({ open });
  const actions = useCommandPaletteActions({
    open,
    platformKind,
    manualUpdateCheckAvailable,
    shortcutPrefs,
    selectedAccountId,
  });
  const closePalette = () => {
    closeCommandPalette();
  };

  useEffect(() => {
    if (selectedAccountIdRef.current === selectedAccountId) {
      return;
    }

    selectedAccountIdRef.current = selectedAccountId;
    if (open) {
      closeCommandPalette();
    }
  }, [closeCommandPalette, open, selectedAccountId]);

  const {
    articles,
    filteredActions,
    filteredDevScenarios,
    filteredFeeds,
    filteredFolders,
    filteredTags,
    recentFeeds,
    recentFolders,
    recentTags,
    recentArticles,
    recentActions,
    selectableArticleFeedIds,
    selectableArticleIds,
    selectableTagIds,
    selectableFolderIds,
    showRecentActions,
    showRecentResources,
    showActions,
    showDevScenarios,
    showFeeds,
    showFolders,
    showTags,
    showArticles,
    hasVisibleResults,
  } = useCommandPaletteData({
    actions,
    preserveManualUpdateCheckHistory: !manualUpdateCheckAvailabilityKnown,
    deferredQuery,
    devScenarios,
    prefix,
    query,
    selectedAccountId,
  });
  const {
    handleActionSelect,
    handleFeedSelect,
    handleFolderSelect,
    handleTagSelect,
    handleArticleSelect,
    handleDevScenarioSelect,
  } = useCommandPaletteHandlers({
    closePalette,
    openShortcutsHelp,
    showToast,
    selectedAccountId,
    selectFeedFromCurrentContext,
    selectFolderFromCurrentContext,
    selectTagFromCurrentContext,
    selectArticle,
    openFeedLanding,
    paletteSessionId,
    commandPaletteOpen: open,
    manualUpdateCheckAvailable,
    canSelectArticle: (feedId, articleId) =>
      selectableArticleFeedIds.has(feedId) && selectableArticleIds.has(articleId),
    canSelectTag: (tagId) => selectableTagIds.has(tagId),
    canSelectFolder: (folderId) => selectableFolderIds.has(folderId),
  });

  return {
    open,
    input,
    setInput,
    closePalette,
    ...useCommandPaletteViewProps({
      title: t("shortcuts.open_command_palette"),
      description: t("command_palette.placeholder"),
      placeholder: t("command_palette.placeholder"),
      noResultsLabel: t("command_palette.no_results"),
      resultsLabel: t("command_palette.results_label"),
      recentActionsHeading: t("command_palette.recent_actions"),
      actionsHeading: t("command_palette.actions"),
      devScenariosHeading: t("command_palette.dev_scenarios"),
      feedsHeading: t("command_palette.feeds"),
      foldersHeading: t("command_palette.folders"),
      tagsHeading: t("command_palette.tags"),
      articlesHeading: t("command_palette.articles"),
      recentActions,
      filteredActions,
      filteredDevScenarios,
      filteredFeeds,
      filteredFolders,
      filteredTags,
      articles,
      recentFeeds,
      recentFolders,
      recentTags,
      recentArticles,
      showRecentActions,
      showRecentResources,
      showActions,
      showDevScenarios,
      showFeeds,
      showFolders,
      showTags,
      showArticles,
      hasVisibleResults,
      onActionSelect: handleActionSelect,
      onDevScenarioSelect: handleDevScenarioSelect,
      onFeedSelect: handleFeedSelect,
      onFolderSelect: handleFolderSelect,
      onTagSelect: handleTagSelect,
      onArticleSelect: handleArticleSelect,
      prefixHintActions: t("command_palette.prefix_hint_actions"),
      prefixHintFeeds: t("command_palette.prefix_hint_feeds"),
      prefixHintTags: t("command_palette.prefix_hint_tags"),
    }),
  };
}
