import { Result } from "@praha/byethrow";
import { renameFeed, updateFeedUrl } from "@/api/tauri-commands";
import { normalizeRenameInput } from "@/hooks/normalize-rename-input";
import { displayPresetToTriStateModes, resolveFeedDisplayPreset } from "@/lib/articles/article-display";
import { invalidateFeedEditQueries } from "@/lib/query/query-invalidation";
import type {
  FeedEditDisplayPreset,
  FeedEditStepOutcome,
  FeedEditTagChanges,
  FeedEditTitleError,
  SubmitFeedEditsParams,
} from "./feed-edit-dialog.types";
import { createFolderIfNeededResult } from "./feed-folder-flow";

export type { SubmitFeedEditsParams } from "./feed-edit-dialog.types";

export type SubmitFeedEditsResult = {
  success: boolean;
  /**
   * Per-step outcomes, set only when some attempted steps succeeded and others
   * failed. Null when everything succeeded, everything failed, or the save
   * aborted before any step ran.
   */
  partialOutcomes: readonly FeedEditStepOutcome[] | null;
};

type FeedMutationEditorState<ExtraState extends object = object> = {
  title: string;
  displayPreset: FeedEditDisplayPreset;
  loading: boolean;
} & ExtraState;

export type FeedEditorState<ExtraState extends object = object> = FeedMutationEditorState<ExtraState>;

type FeedEditPlan = {
  rename: { title: string } | null;
  url: { url: string } | null;
  folder: { folderId: string | null } | null;
  display: { preset: FeedEditDisplayPreset } | null;
  tags: FeedEditTagChanges | null;
};

type FeedEditStepResults = Record<FeedEditStepOutcome["step"], boolean>;

const FEED_EDIT_STEPS: readonly FeedEditStepOutcome["step"][] = ["rename", "url", "folder", "display", "tags"];

export function validateFeedEditTitle(title: string): FeedEditTitleError | null {
  return normalizeRenameInput(title) === "" ? "required" : null;
}

function normalizeTagChanges(changes: FeedEditTagChanges | null): FeedEditTagChanges | null {
  if (!changes) {
    return null;
  }
  return changes.add.length > 0 || changes.remove.length > 0 ? changes : null;
}

function buildFeedEditPlan(
  feed: SubmitFeedEditsParams["feed"],
  title: string,
  feedUrl: string | null,
  displayPreset: FeedEditDisplayPreset,
  resolvedFolderId: string | null,
  tagChanges: FeedEditTagChanges | null,
): FeedEditPlan {
  const trimmedTitle = normalizeRenameInput(title);
  const trimmedFeedUrl = feedUrl?.trim() ?? null;
  const currentDisplayPreset = resolveFeedDisplayPreset(feed);
  return {
    rename: trimmedTitle !== feed.title ? { title: trimmedTitle } : null,
    url: trimmedFeedUrl !== null && trimmedFeedUrl !== feed.url ? { url: trimmedFeedUrl } : null,
    folder: resolvedFolderId !== feed.folder_id ? { folderId: resolvedFolderId } : null,
    display: displayPreset !== currentDisplayPreset ? { preset: displayPreset } : null,
    tags: normalizeTagChanges(tagChanges),
  };
}

async function runRenameStep(
  feedId: string,
  title: string,
  renameErrorMessage: SubmitFeedEditsParams["renameErrorMessage"],
  reportError: SubmitFeedEditsParams["reportError"],
): Promise<boolean> {
  const result = await renameFeed(feedId, title);
  if (Result.isFailure(result)) {
    reportError(renameErrorMessage(Result.unwrapError(result)));
    return false;
  }
  return true;
}

async function runUrlStep(
  feedId: string,
  url: string,
  updateUrlErrorMessage: SubmitFeedEditsParams["updateUrlErrorMessage"],
  reportError: SubmitFeedEditsParams["reportError"],
): Promise<boolean> {
  const result = await updateFeedUrl(feedId, url);
  if (Result.isFailure(result)) {
    reportError(updateUrlErrorMessage(Result.unwrapError(result)));
    return false;
  }
  return true;
}

async function runDisplayStep(
  feedId: string,
  displayPreset: FeedEditDisplayPreset,
  updateDisplaySettings: SubmitFeedEditsParams["updateDisplaySettings"],
): Promise<boolean> {
  const nextModes = displayPresetToTriStateModes(displayPreset);
  return updateDisplaySettings(feedId, nextModes.readerMode, nextModes.webPreviewMode);
}

function collectStepOutcomes(plan: FeedEditPlan, results: FeedEditStepResults): FeedEditStepOutcome[] {
  return FEED_EDIT_STEPS.filter((step) => plan[step] !== null).map((step) => ({
    step,
    succeeded: results[step],
  }));
}

export async function submitFeedEdits({
  feed,
  title,
  feedUrl,
  displayPreset,
  folderSelection,
  tagChanges,
  queryClient,
  reportError,
  createFolderErrorMessage,
  renameErrorMessage,
  updateUrlErrorMessage,
  updateFeedFolder,
  updateDisplaySettings,
  updateFeedTags,
}: SubmitFeedEditsParams): Promise<SubmitFeedEditsResult> {
  const folderResult = await createFolderIfNeededResult({
    accountId: feed.account_id,
    selectedFolderId: folderSelection.selectedFolderId,
    isCreatingFolder: folderSelection.isCreatingFolder,
    newFolderName: folderSelection.newFolderName,
    availableFolderIds: folderSelection.availableFolderIds,
  });

  if (Result.isFailure(folderResult)) {
    reportError(createFolderErrorMessage(Result.unwrapError(folderResult)));
    return { success: false, partialOutcomes: null };
  }

  const plan = buildFeedEditPlan(feed, title, feedUrl, displayPreset, Result.unwrap(folderResult), tagChanges);
  const results: FeedEditStepResults = {
    rename:
      plan.rename === null ? true : await runRenameStep(feed.id, plan.rename.title, renameErrorMessage, reportError),
    url: plan.url === null ? true : await runUrlStep(feed.id, plan.url.url, updateUrlErrorMessage, reportError),
    folder: plan.folder === null ? true : await updateFeedFolder({ feedId: feed.id, folderId: plan.folder.folderId }),
    display: plan.display === null ? true : await runDisplayStep(feed.id, plan.display.preset, updateDisplaySettings),
    tags: plan.tags === null ? true : await updateFeedTags(plan.tags),
  };

  const outcomes = collectStepOutcomes(plan, results);
  invalidateFeedEditQueries(
    queryClient,
    outcomes.some((outcome) => outcome.succeeded),
  );
  const success = outcomes.every((outcome) => outcome.succeeded);
  const isPartial = outcomes.some((outcome) => outcome.succeeded) && outcomes.some((outcome) => !outcome.succeeded);

  return { success, partialOutcomes: isPartial ? outcomes : null };
}
