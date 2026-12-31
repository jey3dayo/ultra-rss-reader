import { Plus } from "lucide-react";
import {
  type CSSProperties,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { AddFeedDialog } from "@/components/reader/add-feed-dialog";
import { FeedEditDialog } from "@/components/reader/feed-edit-dialog";
import { UnsubscribeDialog } from "@/components/reader/unsubscribe-feed-dialog";
import {
  MOTION_CONTENT_SWAP_CLASS_NAME,
  MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
  MOTION_CONTENT_SWAP_SLOW_OFFSET_PX,
  MOTION_DATA_PHASE_ATTRIBUTE,
  MOTION_PHASE_ENTERING,
} from "@/constants";
import { Button, WorkspaceHeader } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { useAccountArticles } from "@/hooks/use-articles";
import { useFeedArticleSummaries } from "@/hooks/use-feed-article-summaries";
import { useFeeds } from "@/hooks/use-feeds";
import { useFolders } from "@/hooks/use-folders";
import { useLocalFeedSyncStatuses } from "@/hooks/use-local-feed-sync-statuses";
import { useRemoteFeedSyncStatuses } from "@/hooks/use-remote-feed-sync-statuses";
import { copyValueToClipboard } from "@/lib/runtime/clipboard";
import type { SubscriptionSummaryFilterKey } from "@/lib/subscriptions/subscriptions-index.types";
import { registerSubscriptionsWorkspaceFeedActions } from "@/lib/subscriptions/subscriptions-workspace-feed-actions";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import { useBulkUnsubscribeStore } from "@/stores/bulk-unsubscribe-store";
import { useUiStore } from "@/stores/ui-store";
import { BulkUnsubscribeDialog } from "./bulk-unsubscribe-dialog";
import type { QueryLoadState } from "./hooks/subscriptions-index-load-state";
import { useSubscriptionsFeedDialogs } from "./hooks/use-subscriptions-feed-dialogs";
import { useSubscriptionsIndexEscape } from "./hooks/use-subscriptions-index-escape";
import { useSubscriptionsIndexViewProps } from "./hooks/use-subscriptions-index-view-props";
import { useSubscriptionsReviewClock } from "./hooks/use-subscriptions-review-clock";
import { ResetKeptDialog } from "./reset-kept-dialog";
import { SubscriptionDetailFolderMenu } from "./subscription-detail-folder-menu";
import { SubscriptionTags } from "./subscription-tags";
import { SubscriptionsIndexPageView } from "./subscriptions-index-page-view";

type IndexPageMotionStyle = CSSProperties &
  Record<"--motion-content-swap-offset" | "--motion-duration-content-swap", string>;
const INDEX_PAGE_MOTION_STYLE: IndexPageMotionStyle = {
  "--motion-content-swap-offset": MOTION_CONTENT_SWAP_SLOW_OFFSET_PX,
  "--motion-duration-content-swap": MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
};

function getViewportHeight(): number {
  return typeof window === "undefined" ? 0 : window.innerHeight;
}

function subscribeToViewport(onStoreChange: () => void): () => void {
  window.addEventListener("resize", onStoreChange);
  return () => {
    window.removeEventListener("resize", onStoreChange);
  };
}

function getViewportWidth(): number {
  return typeof window === "undefined" ? 0 : window.innerWidth;
}

function toQueryLoadState(query: {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  data: unknown;
  refetch: () => Promise<unknown>;
}): QueryLoadState {
  return {
    pending: query.isPending,
    error: query.isError,
    hasData: query.data !== undefined,
    fetching: query.isFetching,
    retry: () => {
      void query.refetch();
    },
  };
}

function resolveSubscriptionsRowsPending(params: {
  feedsPending: boolean;
  summariesPending: boolean;
  accountsPending: boolean;
  localStatusesApplicable: boolean;
  localStatusesPending: boolean;
  remoteStatusesApplicable: boolean;
  remoteStatusesPending: boolean;
}): boolean {
  return (
    params.feedsPending ||
    params.summariesPending ||
    params.accountsPending ||
    (params.localStatusesApplicable && params.localStatusesPending) ||
    (params.remoteStatusesApplicable && params.remoteStatusesPending)
  );
}

type IndexHandle = {
  captureState: () => SubscriptionsWorkspaceReturnState;
  navigate: (filter: SubscriptionSummaryFilterKey) => void;
  navigateToFeed: (feedId: string) => void;
  hasOpenDialog: boolean;
};

export function SubscriptionsIndexPage() {
  const { t } = useTranslation("subscriptions");
  const { t: tc } = useTranslation("common");
  const { t: tr } = useTranslation("reader");
  const { data: accounts = [], isSuccess, isError, isFetching } = useAccounts();
  const workspace = useUiStore((state) => state.subscriptionsWorkspace);
  const readerAccountId = useUiStore((state) => state.selectedAccountId);
  const contentRef = useRef<IndexHandle>(null);
  const viewportWidth = useSyncExternalStore(subscribeToViewport, getViewportWidth);
  const accountId = workspace?.accountId ?? null;
  const request = workspace?.navigationRequest;
  const currentAccount = accounts.find((account) => account.id === accountId);
  const onAddFeed = resolveOnAddFeed(accountId);

  const close = () => useUiStore.getState().closeSubscriptionsWorkspace(contentRef.current?.captureState());
  useLayoutEffect(
    () =>
      accountId
        ? registerSubscriptionsWorkspaceFeedActions({
            accountId,
            isBlocked: () => !contentRef.current || contentRef.current.hasOpenDialog,
            exit: () => {
              const current = contentRef.current;
              const store = useUiStore.getState();
              if (!current || current.hasOpenDialog || store.subscriptionsWorkspace?.accountId !== accountId)
                return false;
              store.closeSubscriptionsWorkspace(current.captureState());
              return true;
            },
          })
        : undefined,
    [accountId],
  );
  const switchAccount = useCallback((id: string | null, preserveRequest = false) => {
    const current = contentRef.current;
    if (current) useUiStore.getState().switchSubscriptionsAccount(id, current.captureState(), preserveRequest);
  }, []);

  useEffect(() => {
    if (!request || !contentRef.current || useUiStore.getState().subscriptionsWorkspace?.navigationRequest !== request)
      return;
    const current = contentRef.current;
    if (current.hasOpenDialog) {
      useUiStore.getState().consumeSubscriptionsNavigationRequest(request);
      useUiStore.getState().showToast({
        message: t("fetch_error_navigation_blocked_dialog"),
        severity: "warning",
        persistent: true,
        ...(request.retryAction ? { actions: [request.retryAction] } : {}),
      });
      return;
    }
    if (request.accountId !== accountId) {
      switchAccount(request.accountId, true);
      return;
    }
    // A feed deep link takes precedence over the summary filter: the landing
    // filter is decided by whether the target row is visible under it.
    if (request.feedId) {
      current.navigateToFeed(request.feedId);
    } else {
      current.navigate(request.summaryFilter);
    }
    useUiStore.getState().consumeSubscriptionsNavigationRequest(request);
  }, [request, accountId, t, switchAccount]);

  useEffect(() => {
    if (
      !isSuccess ||
      isError ||
      isFetching ||
      request ||
      !workspace ||
      accounts.some((account) => account.id === accountId)
    )
      return;
    const fallback = accounts.find((account) => account.id === readerAccountId)?.id ?? accounts[0]?.id ?? null;
    if (fallback !== accountId) switchAccount(fallback);
  }, [accounts, accountId, isSuccess, isError, isFetching, readerAccountId, request, workspace, switchAccount]);

  return (
    <div
      data-testid="subscriptions-workspace-scroll-region"
      className={`${MOTION_CONTENT_SWAP_CLASS_NAME} flex h-dvh max-h-dvh min-h-0 flex-1 flex-col overflow-hidden bg-background`}
      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
      style={INDEX_PAGE_MOTION_STYLE}
    >
      <WorkspaceHeader
        layout="single-row"
        title={t("title")}
        subtitle={currentAccount?.name}
        closeLabel={tc("close")}
        onClose={close}
        actions={
          onAddFeed ? (
            <Button type="button" variant="default" size="sm" onClick={onAddFeed}>
              <Plus aria-hidden="true" className="size-3.5" />
              {tr("add_feed")}
            </Button>
          ) : null
        }
      />
      <SubscriptionsIndexPageForAccount
        key={accountId ?? "no-account"}
        ref={contentRef}
        accountId={accountId}
        accountName={currentAccount?.name ?? ""}
        isAccountSyncEnabled={currentAccount?.sync_enabled === true}
        viewportWidth={viewportWidth}
        onClose={close}
      />
    </div>
  );
}

// Without an account the dialog cannot render, so the action stays unbound and
// both entry points hide instead of setting a dialog flag nothing can dismiss.
function resolveOnAddFeed(selectedAccountId: string | null): (() => void) | undefined {
  return selectedAccountId ? () => useUiStore.getState().openAddFeedDialog() : undefined;
}

function SubscriptionsIndexPageForAccount({
  ref,
  accountId: selectedAccountId,
  accountName,
  isAccountSyncEnabled,
  viewportWidth,
  onClose,
}: {
  ref: Ref<IndexHandle>;
  accountId: string | null;
  accountName: string;
  isAccountSyncEnabled: boolean;
  viewportWidth: number;
  onClose: () => void;
}) {
  const { t } = useTranslation("subscriptions");
  const showToast = useUiStore((state) => state.showToast);
  const isAddFeedDialogOpen = useUiStore((state) => state.isAddFeedDialogOpen);
  const subscriptionsWorkspace = useUiStore((state) => state.subscriptionsWorkspace);
  const feedQuery = useFeeds(selectedAccountId);
  const feeds = feedQuery.data ?? [];
  const { data: folders = [] } = useFolders(selectedAccountId);
  const { data: accountArticles = [] } = useAccountArticles(selectedAccountId);
  const summaryQuery = useFeedArticleSummaries(selectedAccountId);
  const feedArticleSummaries = summaryQuery.data ?? [];
  const localFeedSync = useLocalFeedSyncStatuses(selectedAccountId);
  const remoteFeedSync = useRemoteFeedSyncStatuses(selectedAccountId);
  const {
    deleteTargetFeed,
    editTargetFeed,
    setDeleteTargetFeed,
    setEditTargetFeed,
    isDeleteTargetKnown,
    confirmDelete,
    unsubscribeDialogPending,
    unsubscribeFailureMessage,
  } = useSubscriptionsFeedDialogs({ selectedAccountId, feeds });
  const indexReturnState = subscriptionsWorkspace?.kind === "index" ? subscriptionsWorkspace.returnState : null;
  const scopedIndexReturnState =
    indexReturnState && indexReturnState.accountId === selectedAccountId ? indexReturnState : null;
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [bulkDialogSession, setBulkDialogSession] = useState(0);
  const [resetKeptDialog, setResetKeptDialog] = useState({ open: false, keptCount: 0 });
  const bulkToggleRef = useRef<HTMLButtonElement>(null);
  const focusBulkToggleAfterCloseRef = useRef(false);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusListHeadingAfterResetRef = useRef(false);
  const reviewClock = useSubscriptionsReviewClock();
  const viewportHeight = useSyncExternalStore(subscribeToViewport, getViewportHeight);

  const viewProps = useSubscriptionsIndexViewProps({
    feeds,
    folders,
    accountArticles,
    feedArticleSummaries,
    reviewClock,
    viewportHeight,
    viewportWidth,
    scopedIndexReturnState,
    selectedAccountId,
    isLocalAccount: localFeedSync.isLocalAccount,
    isAccountSyncEnabled,
    feedSyncStatuses: localFeedSync.statusQuery.data,
    feedSyncStatusesPending: localFeedSync.statusQuery.isPending,
    feedSyncStatusesError: localFeedSync.statusQuery.isError,
    isFreshRssAccount: remoteFeedSync.isFreshRssAccount,
    remoteFeedSyncStatuses: remoteFeedSync.statusQuery.data,
    remoteFeedSyncStatusesPending: remoteFeedSync.statusQuery.isPending,
    remoteFeedSyncStatusesError: remoteFeedSync.statusQuery.isError,
    feedLoad: toQueryLoadState(feedQuery),
    summaryLoad: toQueryLoadState(summaryQuery),
    rowsPending: resolveSubscriptionsRowsPending({
      feedsPending: feedQuery.isPending,
      summariesPending: summaryQuery.isPending,
      accountsPending: localFeedSync.accountsPending || remoteFeedSync.accountsPending,
      localStatusesApplicable: localFeedSync.isLocalAccount,
      localStatusesPending: localFeedSync.statusQuery.isPending,
      remoteStatusesApplicable: remoteFeedSync.isFreshRssAccount,
      remoteStatusesPending: remoteFeedSync.statusQuery.isPending,
    }),
    onRetryFeed: localFeedSync.retryFeed,
    retryOutcomeFor: localFeedSync.retryOutcomeFor,
    onEditFeed: (feedId) => {
      const feed = feeds.find((item) => item.id === feedId);
      if (feed) setEditTargetFeed(feed);
    },
    isRetryingFeed: localFeedSync.isRetryingFeed,
    onCopyDiagnosticId: (diagnosticId) => {
      void copyValueToClipboard(diagnosticId, {
        onSuccess: () => showToast(t("detail_fetch_error_diagnostic_copied")),
        onError: () =>
          showToast({ message: t("detail_fetch_error_diagnostic_copy_failed"), severity: "error", persistent: true }),
      });
    },
    setDeleteTargetFeed,
    setEditTargetFeed,
    onRequestBulkUnsubscribe: () => {
      setBulkDialogSession((session) => session + 1);
      setBulkDialogOpen(true);
    },
    onShowBulkUnsubscribeRun: () => {
      setBulkDialogOpen(true);
    },
    onRequestResetKept: (keptCount) => setResetKeptDialog({ open: true, keptCount }),
    onAddFeed: resolveOnAddFeed(selectedAccountId),
    bulkToggleRef,
    listHeadingRef,
  });
  // A layout-mode switch swaps the AppLayout variant and remounts this page, so the
  // live index state is captured into the workspace return state synchronously when
  // the mode changes, before React rebuilds the tree.
  const captureStateRef = useRef(viewProps.captureState);
  useEffect(() => {
    captureStateRef.current = viewProps.captureState;
  });
  useEffect(
    () =>
      useUiStore.subscribe((state, previousState) => {
        if (state.layoutMode !== previousState.layoutMode) {
          useUiStore.getState().retainSubscriptionsIndexState(captureStateRef.current());
        }
      }),
    [],
  );
  // A finished bulk unsubscribe run publishes its result through the store, so the
  // selection cleanup lands here even when the dialog was closed or unmounted mid-run.
  const applyBulkResultRef = useRef(viewProps.bulk.applyResult);
  useEffect(() => {
    applyBulkResultRef.current = viewProps.bulk.applyResult;
  });
  useEffect(() => {
    let lastAppliedRunId = useBulkUnsubscribeStore.getState().lastSettled?.runId ?? 0;
    return useBulkUnsubscribeStore.subscribe((state) => {
      const settled = state.lastSettled;
      if (settled === null || settled.runId <= lastAppliedRunId) {
        return;
      }
      lastAppliedRunId = settled.runId;
      if (settled.accountId !== selectedAccountId) {
        return;
      }
      applyBulkResultRef.current(settled.succeededFeedIds);
    });
  }, [selectedAccountId]);

  const hasOpenDialog = [
    viewProps.tags.panel !== null,
    editTargetFeed !== null,
    deleteTargetFeed !== null,
    bulkDialogOpen,
    resetKeptDialog.open,
    isAddFeedDialogOpen,
  ].some(Boolean);

  useEffect(() => {
    if (!bulkDialogOpen && focusBulkToggleAfterCloseRef.current) {
      focusBulkToggleAfterCloseRef.current = false;
      bulkToggleRef.current?.focus();
    }
  }, [bulkDialogOpen]);

  // The banner that opened the reset dialog is gone once the reset runs, so focus moves to the list heading.
  useEffect(() => {
    if (!resetKeptDialog.open && focusListHeadingAfterResetRef.current) {
      focusListHeadingAfterResetRef.current = false;
      listHeadingRef.current?.focus();
    }
  }, [resetKeptDialog.open]);

  useImperativeHandle(ref, () => ({
    captureState: viewProps.captureState,
    navigate: viewProps.navigateToSummaryFilter,
    navigateToFeed: viewProps.navigateToFeed,
    hasOpenDialog,
  }));
  useSubscriptionsIndexEscape(
    hasOpenDialog,
    onClose,
    { active: viewProps.bulk.selectionMode, end: viewProps.bulk.endSelection },
    viewProps.search,
  );

  return (
    <>
      <SubscriptionTags
        state={viewProps.tags}
        accountId={selectedAccountId}
        onEditFeed={(feedId) => {
          const target = feeds.find((feed) => feed.id === feedId);
          if (target) setEditTargetFeed(target);
        }}
        endSelection={viewProps.bulk.endSelection}
        heading={listHeadingRef}
      >
        <SubscriptionsIndexPageView
          {...viewProps.viewProps}
          detailFolderControl={
            viewProps.viewProps.selectedRow ? (
              <SubscriptionDetailFolderMenu
                key={viewProps.viewProps.selectedRow.feed.id}
                feed={viewProps.viewProps.selectedRow.feed}
                folderName={viewProps.viewProps.selectedRow.folderName}
                folderLabel={viewProps.viewProps.folderLabel}
                folderNoneLabel={viewProps.viewProps.folderNoneLabel}
              />
            ) : undefined
          }
        />
      </SubscriptionTags>

      {selectedAccountId ? (
        <AddFeedDialog
          open={isAddFeedDialogOpen}
          onOpenChange={(open) => {
            if (open) {
              useUiStore.getState().openAddFeedDialog();
            } else {
              useUiStore.getState().closeAddFeedDialog();
            }
          }}
          accountId={selectedAccountId}
          fromSubscriptionsWorkspace
        />
      ) : null}

      {editTargetFeed ? (
        <FeedEditDialog
          feed={editTargetFeed}
          accountScope="subscriptions"
          open={true}
          onOpenChange={(open) => {
            if (!open) {
              setEditTargetFeed(null);
            }
          }}
        />
      ) : null}

      <BulkUnsubscribeDialog
        key={bulkDialogSession}
        open={bulkDialogOpen}
        accountId={selectedAccountId}
        targets={viewProps.bulk.targets}
        onClose={({ allSucceeded }) => {
          focusBulkToggleAfterCloseRef.current = allSucceeded;
          setBulkDialogOpen(false);
        }}
      />

      <ResetKeptDialog
        open={resetKeptDialog.open}
        accountId={selectedAccountId}
        accountName={accountName}
        keptCount={resetKeptDialog.keptCount}
        onOpenChange={(open) => setResetKeptDialog((current) => ({ ...current, open }))}
        onReset={() => {
          focusListHeadingAfterResetRef.current = true;
          viewProps.collapseKept();
        }}
      />

      {deleteTargetFeed ? (
        <UnsubscribeDialog
          feed={deleteTargetFeed}
          open={true}
          pending={unsubscribeDialogPending}
          confirmDisabled={!isDeleteTargetKnown}
          confirmDisabledReason={t("delete_target_unavailable")}
          retryLabel={t("load_retry")}
          retryPending={feedQuery.isFetching}
          onRetry={
            isDeleteTargetKnown
              ? undefined
              : () => {
                  void feedQuery.refetch();
                }
          }
          errorMessage={unsubscribeFailureMessage}
          onOpenChange={(open) => {
            if (!open) {
              setDeleteTargetFeed(null);
            }
          }}
          onConfirm={() => {
            void confirmDelete(viewProps.purgeUnsubscribedFeed);
          }}
        />
      ) : null}
    </>
  );
}
