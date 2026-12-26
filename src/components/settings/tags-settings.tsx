import { type Dispatch, type ReactNode, type RefObject, useLayoutEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { normalizeTagColorForCommand, normalizeTagColorForView } from "@/api/schemas/commands";
import type { TagDto } from "@/api/tauri-commands";
import { DeleteTagDialogView } from "@/components/reader/delete-tag-dialog-view";
import { RenameTagDialogView } from "@/components/reader/rename-tag-dialog-view";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { TagsSettingsView } from "@/components/settings/tags-settings-view";
import { TAG_COLOR_PRESETS } from "@/design-system";
import { useCreateTag, useDeleteTag, useRenameTag, useReorderTags, useTags } from "@/hooks/use-tags";
import { hasDuplicateTagName } from "@/lib/tag/tag-name";
import { getErrorMessage } from "@/lib/ui/errors";
import { useUiStore } from "@/stores/ui-store";
import { TagNameCreateForm } from "./tag-name-create-form";

const DEFAULT_TAG_EDIT_COLOR = TAG_COLOR_PRESETS[0] ?? null;

function getEditableTagColor(color: string | null | undefined): string | null {
  return normalizeTagColorForView(color) ?? DEFAULT_TAG_EDIT_COLOR;
}

type ManagedTag = TagDto & { countLabel?: string; subscriptionCount?: number };

type TagsSettingsState = {
  editingTag: TagDto | null;
  editRevision: number;
  deletingTag: TagDto | null;
  renameName: string;
  renameColor: string | null;
  renameError: string | null;
  deleteError: string | null;
};

type TagsSettingsAction =
  | { type: "start-edit"; tag: TagDto | null }
  | { type: "close-edit" }
  | { type: "set-rename-name"; value: string }
  | { type: "set-rename-color"; value: string | null }
  | { type: "start-delete"; tag: TagDto | null }
  | { type: "close-delete" }
  | { type: "set-rename-error"; message: string | null }
  | { type: "color-save-failed"; savedName: string; message: string }
  | { type: "set-delete-error"; message: string | null };

const initialTagsSettingsState: TagsSettingsState = {
  editingTag: null,
  editRevision: 0,
  deletingTag: null,
  renameName: "",
  renameColor: null,
  renameError: null,
  deleteError: null,
};

function tagsSettingsReducer(state: TagsSettingsState, action: TagsSettingsAction): TagsSettingsState {
  switch (action.type) {
    case "start-edit":
      return {
        ...state,
        editingTag: action.tag,
        editRevision: state.editRevision + 1,
        renameName: action.tag?.name ?? "",
        renameColor: action.tag?.color ?? null,
        renameError: null,
      };
    case "close-edit":
      return {
        ...state,
        editingTag: null,
        editRevision: state.editRevision + 1,
        renameName: "",
        renameColor: null,
        renameError: null,
      };
    case "set-rename-name":
      return {
        ...state,
        renameName: action.value,
        editRevision: state.editRevision + 1,
        renameError: null,
      };
    case "set-rename-color":
      return {
        ...state,
        renameColor: action.value,
        editRevision: state.editRevision + 1,
        renameError: null,
      };
    case "start-delete":
      return { ...state, deletingTag: action.tag, deleteError: null };
    case "close-delete":
      return { ...state, deletingTag: null, deleteError: null };
    case "set-rename-error":
      return { ...state, renameError: action.message };
    case "color-save-failed":
      return {
        ...state,
        editingTag: state.editingTag && { ...state.editingTag, name: action.savedName },
        renameError: action.message,
      };
    case "set-delete-error":
      return { ...state, deleteError: action.message };
    default:
      return state;
  }
}

function getTagEditState(
  { editingTag, renameName, renameColor }: TagsSettingsState,
  article: boolean,
  writable: boolean,
) {
  const trimmed = renameName.trim();
  const nameChanged = editingTag !== null && trimmed !== editingTag.name;
  const editDirty = editingTag !== null && (nameChanged || renameColor !== editingTag.color);
  const editDisabled = !writable && (article || nameChanged);
  return { trimmed, nameChanged, editDirty, editDisabled };
}

type RenameDecision =
  | { kind: "missing" }
  | { kind: "invalid"; message: string }
  | { kind: "noop" }
  | {
      kind: "submit";
      tagId: string;
      revision: number;
      currentName: string;
      trimmed: string;
      nextColor: string | null;
      nameChanged: boolean;
      colorChanged: boolean;
    };

function planRename({
  editingTag,
  revision,
  tags,
  trimmed,
  renameColor,
  nameChanged,
  messages,
}: {
  editingTag: TagDto;
  revision: number;
  tags: readonly ManagedTag[];
  trimmed: string;
  renameColor: string | null;
  nameChanged: boolean;
  messages: { nameRequired: string; duplicate: string };
}): RenameDecision {
  const current = tags.find((tag) => tag.id === editingTag.id);
  if (!current) {
    return { kind: "missing" };
  }
  if (!trimmed || hasDuplicateTagName(tags, trimmed, editingTag.id)) {
    return { kind: "invalid", message: trimmed ? messages.duplicate : messages.nameRequired };
  }
  const nextColor = normalizeTagColorForCommand(renameColor);
  const colorChanged = nextColor !== editingTag.color;
  if (!nameChanged && !colorChanged) {
    return { kind: "noop" };
  }
  return {
    kind: "submit",
    tagId: editingTag.id,
    revision,
    currentName: current.name,
    trimmed,
    nextColor,
    nameChanged,
    colorChanged,
  };
}

function isStaleRenameRequest(state: TagsSettingsState, tagId: string, revision: number): boolean {
  return state.editingTag?.id !== tagId || state.editRevision !== revision;
}

type NamedTagSettingsProps = {
  kind: "label" | "tag";
  tags: ManagedTag[];
  writable: boolean;
  loadPending?: boolean;
  loadFailureState?: string | null;
  retryLoad?: () => Promise<boolean> | undefined;
  draft?: { name: string; setName: (name: string) => void };
  labelAccount?: { name: string; canSync: boolean };
  creating: boolean;
  renaming: boolean;
  deleting: boolean;
  create: (name: string) => Promise<unknown>;
  rename: (tagId: string, name: string, color: string | null) => Promise<unknown>;
  saveLocalColor?: (tagId: string, color: string | null) => boolean;
  remove: (tagId: string) => Promise<unknown>;
  before?: (disabled: boolean) => ReactNode;
  onOpenSubscriptions?: (tagId: string) => void;
  subscriptionCountAriaLabel?: (tag: ManagedTag) => string;
  onReorder?: (orderedIds: readonly string[]) => Promise<boolean>;
  reordering?: boolean;
  reorderFailure?: { message: string; orderedIds: readonly string[] } | null;
  onRetryReorder?: (orderedIds: readonly string[]) => void;
};

export function NamedTagSettings({
  kind,
  tags,
  writable,
  loadPending,
  loadFailureState,
  retryLoad,
  draft,
  labelAccount,
  creating,
  renaming,
  deleting,
  create,
  rename,
  saveLocalColor,
  remove,
  before,
  onOpenSubscriptions,
  subscriptionCountAriaLabel,
  onReorder,
  reordering = false,
  reorderFailure = null,
  onRetryReorder,
}: NamedTagSettingsProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const section = kind === "label" ? "labels" : "tags";
  const article = kind === "tag";
  const noun = tc(article ? "terms.tag" : "terms.label");
  const nameRequired = t("tag_manage.name_required");
  const duplicate = t("tag_manage.duplicate", { noun });
  const showToast = useUiStore((state) => state.showToast);
  const [state, dispatch] = useReducer(tagsSettingsReducer, initialTagsSettingsState);
  const nestedDialogPortalRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  const tagsRef = useRef(tags);
  const returnAfterDelete = useRef<{ deletedId: string; neighborId?: string } | null>(null);

  useLayoutEffect(() => {
    stateRef.current = state;
    tagsRef.current = tags;
  });
  const { editingTag, editRevision, deletingTag, renameColor } = state;
  const { trimmed, nameChanged, editDirty, editDisabled } = getTagEditState(state, article, writable);
  const tagPending = creating || renaming || deleting || reordering;

  useLayoutEffect(() => {
    if (deletingTag || tagPending || returnAfterDelete.current === null) return;
    const focusNeighbor = () => {
      const target = returnAfterDelete.current;
      returnAfterDelete.current = null;
      const root = nestedDialogPortalRef.current;
      if (!root || !target) return;
      const opener = Array.from(root.querySelectorAll<HTMLElement>("[data-managed-tag-delete]")).find(
        (item) => item.dataset.managedTagDelete === target.deletedId,
      );
      const active = document.activeElement;
      const owner = root.closest('[data-slot="dialog-content"]');
      const closingDialog = active?.closest('[data-slot="dialog-content"][data-closed]');
      if (active !== document.body && active !== owner && active !== opener && !root.contains(closingDialog ?? null)) {
        return;
      }
      const next = Array.from(root.querySelectorAll<HTMLElement>("[data-managed-tag-focus]")).find(
        (item) => item.dataset.managedTagFocus === target.neighborId,
      );
      (next ?? root.querySelector<HTMLElement>("[data-tag-create-input]"))?.focus();
    };
    let focusFrame = 0;
    const restoreFrame = requestAnimationFrame(() => {
      focusFrame = requestAnimationFrame(focusNeighbor);
    });
    return () => {
      cancelAnimationFrame(restoreFrame);
      cancelAnimationFrame(focusFrame);
    };
  }, [deletingTag, tagPending]);
  useRegisterSettingsDirtyState({
    owner: "tag",
    dirty: editDirty,
    pending: tagPending,
    blockingReason: tagPending ? "tag-save-pending" : editDirty ? "tag-form-dirty" : null,
  });

  const submitRename = async (decision: Extract<RenameDecision, { kind: "submit" }>) => {
    const { tagId, revision, currentName, trimmed: nextName, nextColor, nameChanged, colorChanged } = decision;
    dispatch({ type: "set-rename-error", message: null });
    try {
      if (article || (nameChanged && currentName !== nextName)) {
        await rename(tagId, nextName, nextColor);
      }
      const colorFailed = colorChanged && saveLocalColor && !saveLocalColor(tagId, nextColor);
      if (isStaleRenameRequest(stateRef.current, tagId, revision)) {
        return;
      }
      if (colorFailed) {
        dispatch({ type: "color-save-failed", savedName: nextName, message: t("labels.color_failed") });
        return;
      }
      dispatch({ type: "close-edit" });
      showToast(t(`${section}.rename_success`));
    } catch (error) {
      if (isStaleRenameRequest(stateRef.current, tagId, revision)) {
        return;
      }
      const message = article
        ? t("tags.rename_failed", { message: getErrorMessage(error) })
        : t("labels.mutation_failed");
      dispatch({ type: "set-rename-error", message });
      showToast({ message, severity: "error" });
    }
  };

  const handleRename = async () => {
    if (!editingTag || editDisabled) {
      return;
    }
    const decision = planRename({
      editingTag,
      revision: editRevision,
      tags: tagsRef.current,
      trimmed,
      renameColor,
      nameChanged,
      messages: { nameRequired, duplicate },
    });
    if (decision.kind === "missing") {
      dispatch({ type: "close-edit" });
      showToast({
        message: t(`${section}.rename_failed`, { message: t(`${section}.deleted_resource_noop`) }),
        severity: "error",
      });
      return;
    }
    if (decision.kind === "invalid") {
      dispatch({ type: "set-rename-error", message: decision.message });
      return;
    }
    if (decision.kind === "noop") {
      dispatch({ type: "close-edit" });
      return;
    }
    await submitRename(decision);
  };

  const handleDelete = async () => {
    if (!deletingTag || !writable) {
      return;
    }

    if (!tagsRef.current.some((tag) => tag.id === deletingTag.id)) {
      dispatch({ type: "close-delete" });
      showToast({
        message: t(`${section}.delete_failed`, { message: t(`${section}.deleted_resource_noop`) }),
        severity: "error",
      });
      return;
    }

    dispatch({ type: "set-delete-error", message: null });
    const index = tagsRef.current.findIndex(({ id }) => id === deletingTag.id);
    const neighbor = tagsRef.current[index + 1] ?? tagsRef.current[index - 1];
    try {
      await remove(deletingTag.id);
      returnAfterDelete.current = { deletedId: deletingTag.id, neighborId: neighbor?.id };
      dispatch({ type: "close-delete" });
      showToast(t(`${section}.delete_success`));
    } catch (error) {
      const message = article
        ? t("tags.delete_failed", { message: getErrorMessage(error) })
        : t("labels.mutation_failed");
      dispatch({ type: "set-delete-error", message });
      showToast({ message, severity: "error" });
    }
  };

  return (
    <div ref={nestedDialogPortalRef} className="contents">
      <TagsSettingsView
        title={t(`${section}.heading`)}
        feedTagsHint={t(`${section}.feed_tags_hint`)}
        savedHeading={t(`${section}.saved`)}
        emptyState={t(`${section}.empty_state`)}
        loadPending={loadPending}
        loadFailureState={loadFailureState}
        retryLoad={retryLoad}
        before={before?.(tagPending || editingTag !== null || deletingTag !== null)}
        actionsDisabled={!writable || tagPending}
        createForm={
          <TagNameCreateForm
            label={t(`${section}.new_name`)}
            pending={creating}
            disabled={!writable || renaming || deleting || reordering}
            validate={(name) => (!name ? nameRequired : hasDuplicateTagName(tagsRef.current, name) ? duplicate : null)}
            onCreate={create}
            draft={draft}
          />
        }
        tags={tags}
        editAriaLabel={(tagName) => t(`${section}.edit_aria_label`, { name: tagName })}
        deleteAriaLabel={(tagName) => t(`${section}.delete_aria_label`, { name: tagName })}
        onEdit={(tagId) => {
          const tag = tags.find((item) => item.id === tagId);
          if (tag) {
            dispatch({ type: "start-edit", tag: article ? { ...tag, color: getEditableTagColor(tag.color) } : tag });
          }
        }}
        onDelete={(tagId) =>
          dispatch({
            type: "start-delete",
            tag: tags.find((tag) => tag.id === tagId) ?? null,
          })
        }
        onOpenSubscriptions={onOpenSubscriptions}
        subscriptionCountAriaLabel={subscriptionCountAriaLabel}
        onReorder={onReorder}
        reordering={reordering}
        reorderFailure={reorderFailure}
        onRetryReorder={onRetryReorder}
      />
      <ManagedTagDialogs
        state={state}
        dispatch={dispatch}
        section={section}
        portalContainer={nestedDialogPortalRef}
        tags={tags}
        writable={writable}
        editDisabled={editDisabled}
        renaming={renaming}
        deleting={deleting}
        onRename={handleRename}
        onDelete={handleDelete}
        labelAccount={labelAccount}
      />
    </div>
  );
}

function ManagedTagDialogs({
  state,
  dispatch,
  section,
  portalContainer,
  tags,
  writable,
  editDisabled,
  renaming,
  deleting,
  onRename,
  onDelete,
  labelAccount,
}: {
  state: TagsSettingsState;
  dispatch: Dispatch<TagsSettingsAction>;
  section: "tags" | "labels";
  portalContainer: RefObject<HTMLDivElement | null>;
  tags: readonly ManagedTag[];
  writable: boolean;
  editDisabled: boolean;
  renaming: boolean;
  deleting: boolean;
  onRename: () => Promise<void>;
  onDelete: () => Promise<void>;
  labelAccount?: { name: string; canSync: boolean };
}) {
  const { t } = useTranslation("settings");
  const { t: tr } = useTranslation("reader");
  const article = section === "tags";
  const { editingTag, deletingTag, renameName, renameColor, renameError, deleteError } = state;
  const deleteTarget = tags.find((tag) => tag.id === deletingTag?.id);
  const deleteTargetKnown = deletingTag === null || deleteTarget !== undefined;
  const deleteDescription = article ? (
    t("tags.confirm_delete", { name: deletingTag?.name ?? "" })
  ) : labelAccount ? (
    <span className="block space-y-2">
      <span className="block">
        {t("labels.confirm_delete_account", {
          name: deletingTag?.name ?? "",
          account: labelAccount.name,
          count: deleteTarget?.subscriptionCount ?? 0,
        })}
      </span>
      {labelAccount.canSync && <span className="block">{t("labels.confirm_delete_sync")}</span>}
    </span>
  ) : undefined;
  return (
    <>
      <RenameTagDialogView
        open={editingTag !== null}
        modal={false}
        portalContainer={portalContainer}
        name={renameName}
        color={renameColor}
        loading={renaming}
        title={article ? undefined : t("labels.rename_title")}
        allowEmptySubmit
        onOpenChange={(open) => !open && dispatch({ type: "close-edit" })}
        onNameChange={(value) => dispatch({ type: "set-rename-name", value })}
        onColorChange={(value) => dispatch({ type: "set-rename-color", value })}
        colorOptions={[...TAG_COLOR_PRESETS]}
        showNoColorOption={!article}
        noColorLabel={tr("no_color")}
        submitDisabled={editDisabled}
        errorMessage={editDisabled ? t(`${section}.load_failed`) : renameError}
        onSubmit={() => void onRename()}
      />
      <DeleteTagDialogView
        open={deletingTag !== null}
        modal={false}
        portalContainer={portalContainer}
        tagName={deletingTag?.name ?? ""}
        loading={deleting}
        title={article ? undefined : t("labels.delete_title")}
        description={deleteDescription}
        confirmAccessibleLabel={article ? undefined : t("labels.delete_aria_label", { name: deletingTag?.name ?? "" })}
        confirmDisabled={!writable || !deleteTargetKnown}
        confirmDisabledReason={t(`${section}.delete_target_unavailable`)}
        errorMessage={deleteError}
        onOpenChange={(open) => !open && dispatch({ type: "close-delete" })}
        onConfirm={() => void onDelete()}
      />
    </>
  );
}

export function TagsSettings() {
  const { t } = useTranslation("settings");
  const tags = useTags();
  const create = useCreateTag();
  const rename = useRenameTag();
  const remove = useDeleteTag();
  const reorder = useReorderTags();
  return (
    <NamedTagSettings
      kind="tag"
      tags={tags.data ?? []}
      writable={tags.data !== undefined && !tags.isError}
      loadPending={tags.isPending}
      loadFailureState={tags.isError ? t("tags.load_failed") : null}
      retryLoad={async () => {
        const failedVersion = reorder.failure?.version;
        const result = await tags.refetch();
        if (result.isError) return false;
        if (failedVersion !== undefined) reorder.clearFailure(failedVersion);
        return true;
      }}
      creating={create.isPending}
      renaming={rename.isPending}
      deleting={remove.isPending}
      reordering={reorder.isPending}
      reorderFailure={reorder.failure}
      onRetryReorder={(orderedIds) => reorder.mutate({ orderedIds: [...orderedIds] })}
      create={(name) => create.mutateAsync({ name })}
      rename={(tagId, name, color) => rename.mutateAsync({ tagId, name, color })}
      remove={(tagId) => remove.mutateAsync({ tagId })}
      onReorder={async (orderedIds) => {
        try {
          await reorder.mutateAsync({ orderedIds: [...orderedIds] });
          return true;
        } catch {
          return false;
        }
      }}
    />
  );
}
