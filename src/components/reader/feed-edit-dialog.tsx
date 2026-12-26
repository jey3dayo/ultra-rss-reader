import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { useFeedEditDialogController } from "@/components/reader/hooks/feed-dialogs/use-feed-edit-dialog-controller";
import { useFeedEditDialogViewProps } from "@/components/reader/hooks/feed-dialogs/use-feed-edit-dialog-view-props";
import { useAccounts } from "@/hooks/use-accounts";
import { useDeleteFeed } from "@/hooks/use-delete-feed";
import { useChangeFeedTags } from "@/hooks/use-feed-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";
import type { FeedEditDialogProps } from "./feed-edit-dialog.types";
import { FeedEditDialogView } from "./feed-edit-dialog-view";
import { FeedSiteDomainApprovalRow } from "./feed-site-domain-approval-row";
import { UnsubscribeDialog } from "./unsubscribe-feed-dialog";

export function FeedEditDialog({ feed, open, onOpenChange, accountScope }: FeedEditDialogProps) {
  const folderLabelId = useId();
  const [unsubscribeOpen, setUnsubscribeOpen] = useState(false);
  const [tagWritePending, setTagWritePending] = useState(false);
  const tagBusy = useRef(false);
  const queryClient = useQueryClient();
  const deleteFeedMutation = useDeleteFeed();
  const changeTags = useChangeFeedTags();
  const selectedAccountId = useUiStore((s) =>
    accountScope === "subscriptions" ? (s.subscriptionsWorkspace?.accountId ?? null) : s.selectedAccountId,
  );
  const isStale = feed.account_id !== selectedAccountId;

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
    if (operationActiveRef.current || tagBusy.current) {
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
    if (!isStale || operationActive || tagWritePending) {
      return;
    }

    // The unsubscribe confirmation is a sibling driven by local state, so closing the outer
    // dialog does not dismiss it. Owners such as FeedContextMenuContent keep this component
    // mounted with open={false}, which would leave the confirmation for the departed account
    // on screen — and confirming it would silently no-op, because claimOperation() rejects a
    // stale account. Reset it here, and do so independently of `open`: once the outer dialog
    // has closed this effect would otherwise never run again.
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (account-change reset), .claude/rules/react-doctor-triage.md "Adjust State On Prop Change Findings"
    setUnsubscribeOpen(false);

    if (open) {
      // react-doctor-disable-next-line react-doctor/no-prop-callback-in-effect -- accepted risk (owner-close request), .claude/rules/react-doctor-triage.md "Prop Callback In Effect Findings"
      onOpenChange(false);
    }
  }, [open, isStale, operationActive, tagWritePending, onOpenChange]);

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
          setUnsubscribeOpen(false);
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
        siteDomainRow={
          <FeedSiteDomainApprovalRow feedId={feed.id} enabled={open} disabled={isStale || operationActive} />
        }
        tagRow={{
          accountId: feed.account_id,
          feedId: feed.id,
          disabled: isStale || operationActive,
          pending: tagWritePending,
          setLabel: async (tagId, assigned) => {
            if (operationActiveRef.current || tagBusy.current || !isTagTargetActive(feed)) return;
            tagBusy.current = true;
            setTagWritePending(true);
            try {
              await changeTags.mutateAsync({
                accountId: feed.account_id,
                kind: assigned ? "add" : "remove",
                tagIds: [tagId],
                feedIds: [feed.id],
              });
            } finally {
              tagBusy.current = false;
              setTagWritePending(false);
            }
          },
        }}
        onRequestUnsubscribe={() => {
          if (isStale || tagBusy.current) {
            return;
          }
          setUnsubscribeOpen(true);
        }}
      />
      <UnsubscribeDialog
        feed={feed}
        open={unsubscribeOpen}
        pending={operationActive || deleteFeedMutation.isPending}
        onOpenChange={setUnsubscribeOpen}
        onConfirm={handleConfirmUnsubscribe}
      />
    </>
  );
}
