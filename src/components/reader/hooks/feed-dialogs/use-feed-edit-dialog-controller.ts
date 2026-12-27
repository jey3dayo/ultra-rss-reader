import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { buildFolderOptions, useFolderSelection } from "@/components/reader/hooks/feed-dialogs/use-folder-selection";
import { useChangeFeedTags } from "@/hooks/use-feed-tags";
import { useFolders } from "@/hooks/use-folders";
import { useUpdateFeedDisplaySettings } from "@/hooks/use-update-feed-display-mode";
import { useUpdateFeedFolder } from "@/hooks/use-update-feed-folder";
import { resolveFeedDisplayPreset } from "@/lib/articles/article-display";
import { scheduleAnimationFrame } from "@/lib/dom/animation-frame";
import { focusAndSelectInput } from "@/lib/dom/input-focus";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type {
  FeedEditDialogController,
  FeedEditDialogControllerParams,
  FeedEditDisplayPreset,
  FeedEditSaveSummary,
  FeedEditTagChanges,
  FeedEditTagSelectionDraft,
  FeedEditTitleError,
} from "../../feed-edit-dialog.types";
import { type FeedEditorState, submitFeedEdits, validateFeedEditTitle } from "../../feed-edit-submit";

type FeedEditDialogState = FeedEditorState<{
  feedUrl: string;
  feedSnapshot: FeedDto;
  titleError: FeedEditTitleError | null;
  saveErrorMessages: readonly string[];
  saveSummary: FeedEditSaveSummary | null;
  tagSelection: FeedEditTagSelectionDraft | null;
}>;

type FeedEditDialogAction =
  | { type: "reset"; feed: FeedDto }
  | { type: "sync-feed-snapshot"; feed: FeedDto }
  | { type: "set-title"; value: string }
  | { type: "set-feed-url"; value: string }
  | { type: "set-display-preset"; value: FeedEditDisplayPreset }
  | { type: "set-tag-selection"; selection: FeedEditTagSelectionDraft | null }
  | { type: "reject-title"; error: FeedEditTitleError }
  | { type: "start-save" }
  | { type: "finish-save" }
  | { type: "report-save-error"; message: string }
  | { type: "report-partial-save"; summary: FeedEditSaveSummary }
  | { type: "clear-save-errors" };

function createInitialFeedEditDialogState(feed: FeedDto): FeedEditDialogState {
  return {
    title: feed.title,
    feedUrl: feed.url,
    displayPreset: resolveFeedDisplayPreset(feed),
    loading: false,
    feedSnapshot: feed,
    titleError: null,
    saveErrorMessages: [],
    saveSummary: null,
    tagSelection: null,
  };
}

function buildFeedEditTagChanges(selection: FeedEditTagSelectionDraft | null): FeedEditTagChanges | null {
  if (!selection) {
    return null;
  }
  const baseline = new Set(selection.baseline);
  const selected = new Set(selection.selected);
  return {
    add: selection.selected.filter((id) => !baseline.has(id)),
    remove: selection.baseline.filter((id) => !selected.has(id)),
  };
}

function feedEditDialogReducer(state: FeedEditDialogState, action: FeedEditDialogAction): FeedEditDialogState {
  switch (action.type) {
    case "reset":
      return createInitialFeedEditDialogState(action.feed);
    case "sync-feed-snapshot":
      return state.feedSnapshot === action.feed ? state : { ...state, feedSnapshot: action.feed };
    case "set-title":
      return { ...state, title: action.value, titleError: null, saveErrorMessages: [], saveSummary: null };
    case "set-feed-url":
      return { ...state, feedUrl: action.value, saveErrorMessages: [], saveSummary: null };
    case "set-display-preset":
      return { ...state, displayPreset: action.value, saveErrorMessages: [], saveSummary: null };
    case "set-tag-selection":
      return { ...state, tagSelection: action.selection, saveErrorMessages: [], saveSummary: null };
    case "reject-title":
      return { ...state, titleError: action.error, saveErrorMessages: [], saveSummary: null };
    case "start-save":
      return { ...state, loading: true, titleError: null, saveErrorMessages: [], saveSummary: null };
    case "finish-save":
      return { ...state, loading: false };
    case "report-save-error":
      return { ...state, saveErrorMessages: [...state.saveErrorMessages, action.message] };
    case "report-partial-save":
      return { ...state, saveSummary: action.summary };
    case "clear-save-errors":
      return state.saveErrorMessages.length === 0 && state.saveSummary === null
        ? state
        : { ...state, saveErrorMessages: [], saveSummary: null };
    default:
      return state;
  }
}

export function useFeedEditDialogController({
  feed,
  open,
  onOpenChange,
  claimOperation,
  releaseOperation,
  feedUrlEditable,
}: FeedEditDialogControllerParams): FeedEditDialogController {
  const { t } = useTranslation("reader");
  const [state, dispatch] = useReducer(feedEditDialogReducer, feed, createInitialFeedEditDialogState);
  const {
    title,
    feedUrl,
    displayPreset,
    loading,
    feedSnapshot,
    titleError,
    saveErrorMessages,
    saveSummary,
    tagSelection,
  } = state;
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
  } = useFolderSelection(feed.folder_id);
  const initializedFeedIdRef = useRef<string | null>(null);
  const qc = useQueryClient();
  const updateFeedDisplaySettings = useUpdateFeedDisplaySettings();
  const { data: folders } = useFolders(feedSnapshot.account_id);
  const updateFeedFolderMutation = useUpdateFeedFolder({ notifyOnError: false });
  const changeTagsMutation = useChangeFeedTags();

  // Only an open transition or a different feed re-initializes the form; a refetch that hands back the
  // same feed id must not discard what the user is typing, but the saved-state baseline still follows it.
  useEffect(() => {
    if (!open) {
      initializedFeedIdRef.current = null;
      return;
    }

    if (initializedFeedIdRef.current === feed.id) {
      dispatch({ type: "sync-feed-snapshot", feed });
      return;
    }

    initializedFeedIdRef.current = feed.id;
    dispatch({ type: "reset", feed });
    resetFolderSelection(feed.folder_id);
    scheduleAnimationFrame(() => {
      focusAndSelectInput(inputRef.current);
    });
  }, [open, feed, resetFolderSelection]);

  const reportSaveError = (message: string) => dispatch({ type: "report-save-error", message });

  const handleSubmit = async () => {
    if (!claimOperation()) {
      return;
    }

    try {
      const nextTitleError = validateFeedEditTitle(title);
      if (nextTitleError) {
        dispatch({ type: "reject-title", error: nextTitleError });
        focusAndSelectInput(inputRef.current);
        return;
      }

      const folderSelection = {
        selectedFolderId,
        isCreatingFolder,
        newFolderName,
        availableFolderIds: buildFolderOptions(folders, t("no_folder")).flatMap((option) =>
          option.value === "" ? [] : [option.value],
        ),
      };

      dispatch({ type: "start-save" });
      try {
        const result = await submitFeedEdits({
          feed: feedSnapshot,
          title,
          feedUrl: feedUrlEditable ? feedUrl : null,
          displayPreset,
          folderSelection,
          tagChanges: buildFeedEditTagChanges(tagSelection),
          queryClient: qc,
          reportError: reportSaveError,
          createFolderErrorMessage: (error) =>
            t("failed_to_create_folder", { message: localizeUserVisibleAppErrorMessage(error.message) }),
          renameErrorMessage: (error) => t("failed_to_rename", { message: localizeUserVisibleAppErrorMessage(error) }),
          updateUrlErrorMessage: (error) =>
            t("failed_to_update_feed_url", { message: localizeUserVisibleAppErrorMessage(error) }),
          updateFeedFolder: ({ feedId, folderId }) =>
            updateFeedFolderMutation
              .mutateAsync(
                { feedId, folderId },
                {
                  onError: (error) =>
                    reportSaveError(
                      t("failed_to_update_folder", { message: localizeUserVisibleAppErrorMessage(error) }),
                    ),
                },
              )
              .then(() => true)
              .catch(() => false),
          updateDisplaySettings: (feedId, readerMode, webPreviewMode) =>
            updateFeedDisplaySettings(feedId, readerMode, webPreviewMode, {
              onError: (error) =>
                reportSaveError(
                  t("failed_to_update_display_settings", {
                    message: localizeUserVisibleAppErrorMessage(error.message),
                  }),
                ),
            }),
          updateFeedTags: async ({ add, remove }) => {
            try {
              if (add.length > 0) {
                await changeTagsMutation.mutateAsync({
                  accountId: feedSnapshot.account_id,
                  kind: "add",
                  tagIds: add,
                  feedIds: [feedSnapshot.id],
                });
              }
              if (remove.length > 0) {
                await changeTagsMutation.mutateAsync({
                  accountId: feedSnapshot.account_id,
                  kind: "remove",
                  tagIds: remove,
                  feedIds: [feedSnapshot.id],
                });
              }
              return true;
            } catch {
              reportSaveError(t("feed_tags.assignment_failed"));
              return false;
            }
          },
        });

        if (result.partialOutcomes) {
          dispatch({
            type: "report-partial-save",
            summary: {
              saved: result.partialOutcomes.filter((outcome) => outcome.succeeded).map((outcome) => outcome.step),
              remaining: result.partialOutcomes.filter((outcome) => !outcome.succeeded).map((outcome) => outcome.step),
            },
          });
        }

        if (result.success) {
          onOpenChange(false);
        }
      } finally {
        dispatch({ type: "finish-save" });
      }
    } finally {
      releaseOperation();
    }
  };

  return {
    title,
    feedUrl,
    feedUrlEditable,
    loading,
    displayPreset,
    titleError,
    saveErrorMessages,
    saveSummary,
    inputRef,
    folders,
    setTitle: (value) => dispatch({ type: "set-title", value }),
    setFeedUrl: (value) => dispatch({ type: "set-feed-url", value }),
    setDisplayPreset: (value) => dispatch({ type: "set-display-preset", value }),
    tagSelection,
    setTagSelection: (selection) => dispatch({ type: "set-tag-selection", selection }),
    handleSubmit,
    folderSelectProps: {
      folderSelectValue,
      folderOptions: buildFolderOptions(folders, t("no_folder")),
      isCreatingFolder,
      newFolderName,
      newFolderInputRef,
      handleFolderChange: (value) => {
        dispatch({ type: "clear-save-errors" });
        handleFolderChange(value);
      },
      setNewFolderName: (value) => {
        dispatch({ type: "clear-save-errors" });
        setNewFolderName(value);
      },
    },
  };
}
