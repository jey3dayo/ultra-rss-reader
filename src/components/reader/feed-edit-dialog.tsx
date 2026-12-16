import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { useFeedEditDialogController } from "@/components/reader/hooks/feed-dialogs/use-feed-edit-dialog-controller";
import { useFeedEditDialogViewProps } from "@/components/reader/hooks/feed-dialogs/use-feed-edit-dialog-view-props";
import { SingleFeedTagPanel } from "@/components/subscriptions-index/single-feed-tag-editor";
import { useAccounts } from "@/hooks/use-accounts";
import { useDeleteFeed } from "@/hooks/use-delete-feed";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { restoreFocusOnMicrotask } from "@/lib/dom/focus-restore";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";
import type { FeedEditDialogProps } from "./feed-edit-dialog.types";
import { FeedEditDialogView } from "./feed-edit-dialog-view";
import { UnsubscribeDialog } from "./unsubscribe-feed-dialog";

function FeedEditTagPane(props: Omit<ComponentProps<typeof SingleFeedTagPanel>, "query" | "closeLabel">) {
  const { t } = useTranslation("common");
  const query = useFeedTags(props.feed.account_id);
  return <SingleFeedTagPanel {...props} closeLabel={t("back")} query={query} focusHeading />;
}

type SecondaryFeedDialog = { kind: "tags"; feed: FeedDto } | { kind: "unsubscribe" } | null;

export function FeedEditDialog({ feed, open, onOpenChange, accountScope }: FeedEditDialogProps) {
  const folderLabelId = useId();
  const [secondaryDialog, setSecondaryDialog] = useState<SecondaryFeedDialog>(null);
  const [tagWritePending, setTagWritePending] = useState(false);
  if (!open && secondaryDialog?.kind === "tags") setSecondaryDialog(null);
  const unsubscribeOpen = secondaryDialog?.kind === "unsubscribe";
  const tagBusy = useRef(false);
  const restoreTagButton = useRef(false);
  const tagPopup = useRef<HTMLElement | null>(null);
  const queryClient = useQueryClient();
  const deleteFeedMutation = useDeleteFeed();
  const selectedAccountId = useUiStore((s) =>
    accountScope === "subscriptions" ? (s.subscriptionsWorkspace?.accountId ?? null) : s.selectedAccountId,
  );
  const isStale = feed.account_id !== selectedAccountId;
  const tagFeed = secondaryDialog?.kind === "tags" ? secondaryDialog.feed : null;
  const activeTagFeed = open && !isStale && tagFeed?.id === feed.id ? tagFeed : null;
  const attachTagButton = useCallback((element: HTMLButtonElement | null) => {
    if (!element) return;
    tagPopup.current = element.closest<HTMLElement>('[data-slot="dialog-content"]');
    if (restoreTagButton.current) {
      restoreTagButton.current = false;
      restoreFocusOnMicrotask(element);
    }
  }, []);
  function focusTagPopup() {
    if (tagPopup.current?.isConnected) tagPopup.current.focus({ preventScroll: true });
  }
  function leaveTagPane() {
    if (tagBusy.current) return;
    focusTagPopup();
    restoreTagButton.current = true;
    setSecondaryDialog(null);
  }
  function isTagTargetActive(target: FeedDto) {
    const current = useUiStore.getState();
    const workspace = current.subscriptionsWorkspace;
    const accountId =
      accountScope === "subscriptions" && workspace?.kind === "index"
        ? workspace.accountId
        : accountScope !== "subscriptions" && !workspace
          ? current.selectedAccountId
          : null;
    const feeds = queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount(target.account_id));
    return (
      target.account_id === accountId &&
      !!feeds?.some(({ id, account_id }) => id === target.id && account_id === accountId)
    );
  }

  // Shared claim covering both save (handleSubmit, in the controller) and unsubscribe
  // (handleConfirmUnsubscribe, below), so the two mutually exclusive operations can
  // never run at once, and a stale-account close never interrupts one in flight.
  const operationActiveRef = useRef(false);
  const [operationActive, setOperationActive] = useState(false);

  const claimOperation = (): boolean => {
    if (operationActiveRef.current) {
      return false;
    }
    // Read the store at execution time rather than relying on the `selectedAccountId`
    // captured above: a stale closure (e.g. a handler created before an account switch)
    // must still be stopped from starting a new operation against the old account.
    const current = useUiStore.getState();
    const accountId =
      accountScope === "subscriptions" ? current.subscriptionsWorkspace?.accountId : current.selectedAccountId;
    if (feed.account_id !== accountId) {
      return false;
    }
    operationActiveRef.current = true;
    setOperationActive(true);
    return true;
  };

  const releaseOperation = () => {
    operationActiveRef.current = false;
    setOperationActive(false);
  };

  const { data: accounts } = useAccounts();
  const feedUrlEditable = accounts?.find((account) => account.id === feed.account_id)?.kind === "Local";

  const controller = useFeedEditDialogController({
    feed,
    open,
    onOpenChange,
    claimOperation,
    releaseOperation,
    feedUrlEditable,
  });
  const viewProps = useFeedEditDialogViewProps({
    open,
    feedSiteUrl: feed.site_url,
    feedUrl: feed.url,
    onOpenChange,
    folderLabelId,
    controller,
  });

  // Close a stale dialog (its feed's account is no longer selected) once no operation
  // is running against it. `operationActive` is in the dependency array so this
  // re-evaluates and closes as soon as an in-flight save or unsubscribe settles.
  useEffect(() => {
    if (!isStale || operationActive) {
      return;
    }

    // The unsubscribe confirmation is a sibling driven by local state, so closing the outer
    // dialog does not dismiss it. Owners such as FeedContextMenuContent keep this component
    // mounted with open={false}, which would leave the confirmation for the departed account
    // on screen — and confirming it would silently no-op, because claimOperation() rejects a
    // stale account. Reset it here, and do so independently of `open`: once the outer dialog
    // has closed this effect would otherwise never run again.
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (account-change reset), .claude/rules/react-doctor-triage.md "Adjust State On Prop Change Findings"
    setSecondaryDialog(null);

    if (open) {
      // react-doctor-disable-next-line react-doctor/no-prop-callback-in-effect -- accepted risk (owner-close request), .claude/rules/react-doctor-triage.md "Prop Callback In Effect Findings"
      onOpenChange(false);
    }
  }, [open, isStale, operationActive, onOpenChange]);

  const handleConfirmUnsubscribe = async () => {
    if (!claimOperation()) {
      return;
    }

    try {
      await deleteFeedMutation.mutateAsync({
        feedId: feed.id,
        accountId: feed.account_id,
        title: feed.title,
        onSuccess: () => {
          setSecondaryDialog(null);
          onOpenChange(false);
        },
      });
    } catch {
      return;
    } finally {
      releaseOperation();
    }
  };

  return (
    <>
      <FeedEditDialogView
        {...viewProps}
        tagRow={{
          accountId: feed.account_id,
          feedId: feed.id,
          disabled: isStale || operationActive || tagWritePending,
          buttonRef: attachTagButton,
          edit: () => {
            if (operationActiveRef.current || tagBusy.current || !isTagTargetActive(feed)) return;
            focusTagPopup();
            setSecondaryDialog({ kind: "tags", feed });
          },
        }}
        onLeaveTagPane={leaveTagPane}
        tagPane={
          activeTagFeed ? (
            <FeedEditTagPane
              feed={activeTagFeed}
              isTargetActive={() => isTagTargetActive(activeTagFeed)}
              close={leaveTagPane}
              busy={tagBusy}
              onWritePendingChange={setTagWritePending}
            />
          ) : null
        }
        onRequestUnsubscribe={() => {
          if (isStale) {
            return;
          }
          setSecondaryDialog({ kind: "unsubscribe" });
        }}
      />
      <UnsubscribeDialog
        feed={feed}
        open={unsubscribeOpen}
        pending={operationActive || deleteFeedMutation.isPending}
        onOpenChange={(next) => {
          setSecondaryDialog((current) => {
            if (next) return { kind: "unsubscribe" };
            return current?.kind === "unsubscribe" ? null : current;
          });
        }}
        onConfirm={handleConfirmUnsubscribe}
      />
    </>
  );
}
