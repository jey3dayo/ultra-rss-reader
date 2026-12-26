import { useEffect } from "react";
import type { SidebarVisibilityFallbackParams } from "../../sidebar-feed-section.types";

type SidebarVisibilityFallbackDecisionParams = Pick<
  SidebarVisibilityFallbackParams,
  | "firstFeedId"
  | "selection"
  | "tags"
  | "viewMode"
  | "showSidebarUnread"
  | "showSidebarStarred"
  | "showSidebarRecentArticles"
  | "showSidebarTags"
> & {
  feedsReady?: boolean;
};

type SidebarVisibilityFallbackDecision =
  | { type: "none" }
  | { type: "select-all" }
  | { type: "select-feed"; feedId: string }
  | { type: "select-smart-view"; kind: "unread" }
  | { type: "set-view-mode"; mode: "all" };

function resolveFeedOrAllFallback(params: {
  firstFeedId: string | null;
  feedsReady?: boolean;
}): SidebarVisibilityFallbackDecision {
  if (params.firstFeedId) {
    return { type: "select-feed", feedId: params.firstFeedId };
  }

  return params.feedsReady === false ? { type: "none" } : { type: "select-all" };
}

function isSmartSelection(
  selection: SidebarVisibilityFallbackDecisionParams["selection"],
  kind: "unread" | "starred" | "recent",
): boolean {
  return selection.type === "smart" && selection.kind === kind;
}

function isFilterOnlyMode(
  params: Pick<SidebarVisibilityFallbackDecisionParams, "viewMode" | "selection">,
  mode: "unread" | "starred",
): boolean {
  return params.viewMode === mode && !isSmartSelection(params.selection, mode);
}

function isHiddenSmartSelection(
  params: Pick<
    SidebarVisibilityFallbackDecisionParams,
    "selection" | "showSidebarStarred" | "showSidebarRecentArticles"
  >,
): boolean {
  if (params.selection.type !== "smart") {
    return false;
  }

  if (params.selection.kind === "starred") {
    return !params.showSidebarStarred;
  }

  if (params.selection.kind === "recent") {
    return !params.showSidebarRecentArticles;
  }

  return false;
}

function isHiddenTagSelection(
  params: Pick<SidebarVisibilityFallbackDecisionParams, "selection" | "tags" | "showSidebarTags">,
): boolean {
  if (params.selection.type !== "tag") {
    return false;
  }

  if (!params.showSidebarTags) {
    return true;
  }

  if (params.tags === undefined) {
    return false;
  }

  const selectedTagId = params.selection.tagId;
  return !params.tags.some((tag) => tag.id === selectedTagId);
}

function resolveHiddenSelectionFallback(
  params: Pick<SidebarVisibilityFallbackDecisionParams, "firstFeedId" | "feedsReady" | "showSidebarUnread">,
): SidebarVisibilityFallbackDecision {
  if (params.showSidebarUnread) {
    return { type: "select-smart-view", kind: "unread" };
  }

  return resolveFeedOrAllFallback({ firstFeedId: params.firstFeedId, feedsReady: params.feedsReady });
}

export function resolveSidebarVisibilityFallback(
  params: SidebarVisibilityFallbackDecisionParams,
): SidebarVisibilityFallbackDecision {
  const { firstFeedId, feedsReady, selection, showSidebarUnread } = params;

  if (isFilterOnlyMode(params, "starred") && !params.showSidebarStarred) {
    return { type: "set-view-mode", mode: "all" };
  }

  if (isHiddenSmartSelection(params) || isHiddenTagSelection(params)) {
    return resolveHiddenSelectionFallback({ firstFeedId, feedsReady, showSidebarUnread });
  }

  if (isFilterOnlyMode(params, "unread") && !showSidebarUnread) {
    return { type: "set-view-mode", mode: "all" };
  }

  if (isSmartSelection(selection, "unread") && !showSidebarUnread) {
    return resolveFeedOrAllFallback({ firstFeedId, feedsReady });
  }

  return { type: "none" };
}

export function useSidebarVisibilityFallback({
  firstFeedId,
  feedsReady,
  selection,
  tags,
  viewMode,
  showSidebarUnread,
  showSidebarStarred,
  showSidebarRecentArticles,
  showSidebarTags,
  selectFeed,
  selectAll,
  selectSmartView,
  setViewMode,
}: SidebarVisibilityFallbackParams & { feedsReady?: boolean }) {
  useEffect(() => {
    const decision = resolveSidebarVisibilityFallback({
      firstFeedId,
      feedsReady,
      selection,
      tags,
      viewMode,
      showSidebarUnread,
      showSidebarStarred,
      showSidebarRecentArticles,
      showSidebarTags,
    });

    switch (decision.type) {
      case "select-all":
        selectAll();
        return;
      case "select-feed":
        // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent -- accepted risk (external store convergent correction), docs/react-doctor-warning-classification-300.md#external-store-convergence-effect
        selectFeed(decision.feedId);
        return;
      case "select-smart-view":
        // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent -- accepted risk (external store convergent correction), docs/react-doctor-warning-classification-300.md#external-store-convergence-effect
        selectSmartView(decision.kind);
        return;
      case "set-view-mode":
        // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent -- accepted risk (external store convergent correction), docs/react-doctor-warning-classification-300.md#external-store-convergence-effect
        // react-doctor-disable-next-line react-doctor/no-pass-live-state-to-parent -- accepted risk (external store convergent correction), docs/react-doctor-warning-classification-300.md#external-store-convergence-effect
        setViewMode(decision.mode);
        return;
      case "none":
        return;
    }
  }, [
    feedsReady,
    firstFeedId,
    selectAll,
    selectFeed,
    selectSmartView,
    selection,
    setViewMode,
    showSidebarStarred,
    showSidebarRecentArticles,
    showSidebarTags,
    showSidebarUnread,
    tags,
    viewMode,
  ]);
}
