import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAddFeedDialogActions } from "@/components/reader/hooks/feed-dialogs/use-add-feed-dialog-actions";
import { buildFolderOptions, useFolderSelection } from "@/components/reader/hooks/feed-dialogs/use-folder-selection";
import { scheduleAnimationFrame } from "@/lib/dom/animation-frame";
import { useUiStore } from "@/stores/ui-store";
import type { AddFeedDialogController, AddFeedDialogControllerParams } from "../../add-feed-dialog.types";
import {
  addFeedDialogReducer,
  createInitialAddFeedDialogState,
  resolveAddFeedDialogDerived,
} from "../../add-feed-dialog-state";

export function useAddFeedDialogController({
  open,
  onOpenChange,
  fromSubscriptionsWorkspace,
  accountId,
  folders,
  noFolderLabel,
}: AddFeedDialogControllerParams): AddFeedDialogController {
  const { t } = useTranslation("reader");
  const [state, dispatch] = useReducer(addFeedDialogReducer, undefined, createInitialAddFeedDialogState);
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    selectedFolderId,
    newFolderName,
    isCreatingFolder,
    newFolderInputRef,
    folderSelectValue,
    handleFolderChange,
    resetFolderSelection,
    setNewFolderName,
  } = useFolderSelection(null);
  const qc = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);

  useEffect(() => {
    if (!open) {
      return;
    }

    dispatch({ type: "reset" });
    resetFolderSelection(null);
    scheduleAnimationFrame(() => inputRef.current?.focus());
  }, [open, resetFolderSelection]);

  const trimmedUrl = state.url.trim();
  const folderSelection = {
    selectedFolderId,
    isCreatingFolder,
    newFolderName,
  };
  const folderOptions = buildFolderOptions(folders, noFolderLabel);
  const availableFolderIds = folderOptions.flatMap((option) => (option.value === "" ? [] : [option.value]));
  const derived = resolveAddFeedDialogDerived({
    state,
    folderSelection,
    invalidUrlHint: t("feed_url_help_invalid"),
    exampleUrlHint: t("feed_url_help_example"),
  });

  const { handleDiscover, handleSubmit } = useAddFeedDialogActions({
    accountId,
    open,
    state,
    dispatch,
    derived,
    trimmedUrl,
    folderSelection,
    availableFolderIds,
    queryClient: qc,
    onOpenChange,
    fromSubscriptionsWorkspace,
    showToast,
    t,
  });

  return {
    inputRef,
    url: state.url,
    error: state.error === null || typeof state.error === "string" ? state.error : t(state.error.messageKey),
    successMessage: state.successMessage ? t(state.successMessage) : null,
    loading: state.loading,
    discovering: state.discovering,
    discoveredFeeds: state.discoveredFeeds,
    selectedFeedUrl: state.selectedFeedUrl,
    setUrl: (url: string) => dispatch({ type: "set-url", url }),
    setSelectedFeedUrl: (url: string | null) => dispatch({ type: "set-selected-feed-url", url }),
    handleDiscover,
    handleSubmit,
    folderSelectProps: {
      folderSelectValue,
      folderOptions,
      isCreatingFolder,
      newFolderName,
      newFolderInputRef,
      handleFolderChange,
      setNewFolderName,
    },
    derived,
  };
}
