import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { Dispatch } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { AppError, DiscoveredFeedDto } from "@/api/tauri-commands";
import { addLocalFeed, discoverFeeds, updateFeedFolder } from "@/api/tauri-commands";
import { useAsyncCommandLifecycle } from "@/components/reader/hooks/browser/use-browser-url-effect";
import { invalidateAddFeedQueries } from "@/lib/query/query-invalidation";
import { getErrorMessage } from "@/lib/ui/errors";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import type {
  AddFeedDialogAction,
  AddFeedDialogControllerDerived,
  AddFeedDialogFolderSelectionParams,
  AddFeedDialogState,
} from "../../add-feed-dialog.types";
import { createFolderIfNeededResult } from "../../feed-folder-flow";
import { runFeedMutationWithOptimisticRollback } from "../../feed-query-cache";
import { createAddedFeedToast } from "./added-feed-toast";

type UseAddFeedDialogActionsParams = {
  accountId: string;
  open?: boolean;
  state: AddFeedDialogState;
  dispatch: Dispatch<AddFeedDialogAction>;
  derived: AddFeedDialogControllerDerived;
  trimmedUrl: string;
  folderSelection: AddFeedDialogFolderSelectionParams;
  availableFolderIds?: readonly string[];
  queryClient: QueryClient;
  onOpenChange: (open: boolean) => void;
  exitSubscriptionsWorkspace?: () => boolean;
  showToast: (message: string | ToastData) => void;
  t: TFunction<"reader">;
};

type UseAddFeedDialogActionsResult = {
  handleDiscover: () => Promise<void>;
  handleSubmit: () => Promise<void>;
};

export type AddFeedDialogRestartBlockerSnapshot = {
  dirty: boolean;
  pending: boolean;
};

const EMPTY_ADD_FEED_RESTART_BLOCKER_SNAPSHOT: AddFeedDialogRestartBlockerSnapshot = {
  dirty: false,
  pending: false,
};

let latestAddFeedRestartBlockerSnapshot = EMPTY_ADD_FEED_RESTART_BLOCKER_SNAPSHOT;

export function getAddFeedDialogRestartBlockerSnapshot(): AddFeedDialogRestartBlockerSnapshot {
  return latestAddFeedRestartBlockerSnapshot;
}

export function resolveAddFeedDiscoveryAction(
  feeds: DiscoveredFeedDto[],
  requestId: number,
): Extract<AddFeedDialogAction, { type: "discover-empty" | "discover-single" | "discover-multiple" }> {
  if (feeds.length === 0) {
    return { type: "discover-empty", requestId };
  }

  if (feeds.length === 1) {
    return { type: "discover-single", feeds, requestId };
  }

  return { type: "discover-multiple", feeds, requestId };
}

export function useAddFeedDialogActions({
  accountId,
  open = true,
  state,
  dispatch,
  derived,
  trimmedUrl,
  folderSelection,
  availableFolderIds,
  queryClient,
  onOpenChange,
  exitSubscriptionsWorkspace,
  showToast,
  t,
}: UseAddFeedDialogActionsParams): UseAddFeedDialogActionsResult {
  const discoveryLifecycle = useAsyncCommandLifecycle();
  const latestDiscoveryUrlRef = useRef(trimmedUrl);
  const openRef = useRef(open);
  const submitLifecycle = useAsyncCommandLifecycle();

  useLayoutEffect(() => {
    latestDiscoveryUrlRef.current = trimmedUrl;
    openRef.current = open;
  });

  useEffect(() => {
    if (!open) {
      latestAddFeedRestartBlockerSnapshot = EMPTY_ADD_FEED_RESTART_BLOCKER_SNAPSHOT;
      return;
    }

    latestAddFeedRestartBlockerSnapshot = {
      dirty:
        state.url.trim().length > 0 || folderSelection.isCreatingFolder || folderSelection.selectedFolderId !== null,
      pending: state.loading || state.discovering || submitLifecycle.isInFlight() || discoveryLifecycle.isInFlight(),
    };

    return () => {
      latestAddFeedRestartBlockerSnapshot = EMPTY_ADD_FEED_RESTART_BLOCKER_SNAPSHOT;
    };
  }, [
    discoveryLifecycle,
    folderSelection.isCreatingFolder,
    folderSelection.selectedFolderId,
    open,
    state.discovering,
    state.loading,
    state.url,
    submitLifecycle,
  ]);

  useEffect(() => {
    if (!open) {
      discoveryLifecycle.reset();
      submitLifecycle.reset();
      return;
    }

    return () => {
      discoveryLifecycle.reset();
      submitLifecycle.reset();
    };
  }, [discoveryLifecycle, open, submitLifecycle]);

  const handleDiscover = useCallback(async () => {
    if (!derived.hasManualUrl || !derived.isManualUrlValid) {
      dispatch({ type: "set-invalid-url-error", error: t("invalid_feed_url") });
      return;
    }

    const discoveryRun = discoveryLifecycle.start();
    const requestId = discoveryRun.requestId;
    const requestUrl = trimmedUrl;
    dispatch({ type: "start-discover", requestId });

    const isLatestDiscovery = () => discoveryRun.isLatest() && requestUrl === latestDiscoveryUrlRef.current;

    const handleDiscoveryError = (error: string | AppError) => {
      if (!isLatestDiscovery()) {
        return;
      }

      dispatch({
        type: "discover-error",
        error: t("discovery_failed", { message: localizeUserVisibleAppErrorMessage(error) }),
        requestId,
      });
    };

    let discoveryResult: Awaited<ReturnType<typeof discoverFeeds>>;
    try {
      discoveryResult = await discoverFeeds(requestUrl);
    } catch (error) {
      handleDiscoveryError(getErrorMessage(error));
      discoveryRun.finish();
      return;
    }

    Result.pipe(
      discoveryResult,
      Result.inspect((feeds) => {
        if (!isLatestDiscovery()) {
          return;
        }

        dispatch(resolveAddFeedDiscoveryAction(feeds, requestId));
      }),
      Result.inspectError((error) => {
        handleDiscoveryError(error);
      }),
    );
    discoveryRun.finish();
  }, [derived.hasManualUrl, derived.isManualUrlValid, dispatch, discoveryLifecycle, t, trimmedUrl]);

  const handleSubmit = useCallback(async () => {
    const feedUrl = state.selectedFeedUrl ?? state.url.trim();
    if (!feedUrl) {
      return;
    }

    if (!state.selectedFeedUrl && !derived.isManualUrlValid) {
      dispatch({ type: "set-submit-error", error: t("invalid_feed_url") });
      return;
    }

    if (submitLifecycle.isInFlight()) {
      return;
    }

    const submitRun = submitLifecycle.start();
    const isLatestSubmit = () => openRef.current && submitRun.isLatest();
    await runFeedMutationWithOptimisticRollback({
      rollback: () => {
        submitRun.finish();
        if (isLatestSubmit()) {
          dispatch({ type: "set-loading", loading: false });
        }
      },
      shouldRollback: () => true,
      run: async () => {
        dispatch({ type: "set-loading", loading: true });

        const folderResult = await createFolderIfNeededResult({
          accountId,
          selectedFolderId: folderSelection.selectedFolderId,
          isCreatingFolder: folderSelection.isCreatingFolder,
          newFolderName: folderSelection.newFolderName,
          availableFolderIds,
        });
        if (Result.isFailure(folderResult)) {
          const error = Result.unwrapError(folderResult);
          const message = t("failed_to_create_folder", {
            message: localizeUserVisibleAppErrorMessage(error.message),
          });
          if (isLatestSubmit()) {
            dispatch({ type: "set-submit-error", error: message });
            showToast({ message, severity: "error" });
          }
          return;
        }

        const folderId = Result.unwrap(folderResult);
        const addResult = await addLocalFeed(accountId, feedUrl);
        if (Result.isFailure(addResult)) {
          if (isLatestSubmit()) {
            dispatch({
              type: "set-submit-error",
              error: t("failed_to_add_feed", {
                message: localizeUserVisibleAppErrorMessage(Result.unwrapError(addResult)),
              }),
            });
          }
          return;
        }

        const { id: feedId } = Result.unwrap(addResult);
        let folderWarning: string | null = null;
        if (folderId) {
          Result.pipe(
            await updateFeedFolder(feedId, folderId),
            Result.inspectError((error) => {
              console.error("Failed to assign folder:", error.type);
              folderWarning = t("feed_added_folder_failed", {
                message: localizeUserVisibleAppErrorMessage(error),
              });
            }),
          );
        }

        invalidateAddFeedQueries(queryClient, { accountId });
        if (isLatestSubmit()) {
          onOpenChange(false);
          showToast(createAddedFeedToast({ accountId, feedId, exitSubscriptionsWorkspace, folderWarning, t }));
        }
        submitRun.finish();
      },
    });
  }, [
    accountId,
    availableFolderIds,
    derived.isManualUrlValid,
    dispatch,
    exitSubscriptionsWorkspace,
    folderSelection.isCreatingFolder,
    folderSelection.newFolderName,
    folderSelection.selectedFolderId,
    onOpenChange,
    queryClient,
    showToast,
    submitLifecycle,
    state.selectedFeedUrl,
    state.url,
    t,
  ]);

  return {
    handleDiscover,
    handleSubmit,
  };
}
