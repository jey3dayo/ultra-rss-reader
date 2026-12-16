import { useLayoutEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { normalizeTagColorForCommand, normalizeTagColorForView } from "@/api/schemas/commands";
import type { TagDto } from "@/api/tauri-commands";
import { DeleteTagDialogView } from "@/components/reader/delete-tag-dialog-view";
import { RenameTagDialogView } from "@/components/reader/rename-tag-dialog-view";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { TagsSettingsView } from "@/components/settings/tags-settings-view";
import { TAG_COLOR_PRESETS } from "@/design-system";
import { useDeleteTag, useRenameTag, useTags } from "@/hooks/use-tags";
import { getErrorMessage } from "@/lib/ui/errors";
import { useUiStore } from "@/stores/ui-store";

const DEFAULT_TAG_EDIT_COLOR = TAG_COLOR_PRESETS[0] ?? null;

function getEditableTagColor(color: string | null | undefined): string | null {
  return normalizeTagColorForView(color) ?? DEFAULT_TAG_EDIT_COLOR;
}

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
        renameColor: getEditableTagColor(action.tag?.color),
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
    case "set-delete-error":
      return { ...state, deleteError: action.message };
    default:
      return state;
  }
}

export function TagsSettings() {
  const { t } = useTranslation("settings");
  const { t: tr } = useTranslation("reader");
  const tagsQuery = useTags();
  const tags = tagsQuery.data ?? [];
  const renameTag = useRenameTag();
  const deleteTag = useDeleteTag();
  const showToast = useUiStore((state) => state.showToast);
  const [state, dispatch] = useReducer(tagsSettingsReducer, initialTagsSettingsState);
  const nestedDialogPortalRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  const tagsRef = useRef(tags);

  useLayoutEffect(() => {
    stateRef.current = state;
    tagsRef.current = tags;
  });
  const { editingTag, editRevision, deletingTag, renameName, renameColor, renameError, deleteError } = state;
  const editDirty =
    editingTag !== null &&
    (renameName.trim() !== editingTag.name || renameColor !== getEditableTagColor(editingTag.color));
  const tagPending = renameTag.isPending || deleteTag.isPending;
  const deleteTargetKnown = deletingTag === null || tags.some((tag) => tag.id === deletingTag.id);
  useRegisterSettingsDirtyState({
    owner: "tag",
    dirty: editDirty,
    pending: tagPending,
    blockingReason: tagPending ? "tag-save-pending" : editDirty ? "tag-form-dirty" : null,
  });

  const handleRename = async () => {
    if (!editingTag) {
      return;
    }

    if (!tagsRef.current.some((tag) => tag.id === editingTag.id)) {
      dispatch({ type: "close-edit" });
      showToast({ message: t("tags.rename_failed", { message: t("tags.deleted_resource_noop") }), severity: "error" });
      return;
    }

    const trimmed = renameName.trim();
    const nameChanged = trimmed !== editingTag.name;
    const nextColor = normalizeTagColorForCommand(renameColor);
    const currentColor = getEditableTagColor(editingTag.color);
    const colorChanged = nextColor !== currentColor;
    if (!trimmed || (!nameChanged && !colorChanged)) {
      dispatch({ type: "close-edit" });
      return;
    }

    const requestTagId = editingTag.id;
    const requestRevision = editRevision;
    dispatch({ type: "set-rename-error", message: null });
    try {
      await renameTag.mutateAsync({
        tagId: requestTagId,
        name: trimmed,
        color: nextColor,
      });
      if (stateRef.current.editingTag?.id !== requestTagId || stateRef.current.editRevision !== requestRevision) {
        return;
      }
      dispatch({ type: "close-edit" });
      showToast(t("tags.rename_success"));
    } catch (error) {
      if (stateRef.current.editingTag?.id !== requestTagId || stateRef.current.editRevision !== requestRevision) {
        return;
      }
      const message = t("tags.rename_failed", { message: getErrorMessage(error) });
      dispatch({ type: "set-rename-error", message });
      showToast({ message, severity: "error" });
    }
  };

  const handleDelete = async () => {
    if (!deletingTag) {
      return;
    }

    if (!tagsRef.current.some((tag) => tag.id === deletingTag.id)) {
      dispatch({ type: "close-delete" });
      showToast({ message: t("tags.delete_failed", { message: t("tags.deleted_resource_noop") }), severity: "error" });
      return;
    }

    dispatch({ type: "set-delete-error", message: null });
    try {
      await deleteTag.mutateAsync({ tagId: deletingTag.id });
      dispatch({ type: "close-delete" });
      showToast(t("tags.delete_success"));
    } catch (error) {
      const message = t("tags.delete_failed", { message: getErrorMessage(error) });
      dispatch({ type: "set-delete-error", message });
      showToast({ message, severity: "error" });
    }
  };

  return (
    <div ref={nestedDialogPortalRef} className="contents">
      <TagsSettingsView
        title={t("tags.heading")}
        feedTagsHint={t("tags.feed_tags_hint")}
        savedHeading={t("tags.saved")}
        emptyState={t("tags.empty_state")}
        loadFailureState={tagsQuery.isError ? t("tags.load_failed", { defaultValue: "Tags unavailable." }) : null}
        tags={tags}
        editAriaLabel={(tagName) => t("tags.edit_aria_label", { name: tagName })}
        deleteAriaLabel={(tagName) => t("tags.delete_aria_label", { name: tagName })}
        onEdit={(tagId) =>
          dispatch({
            type: "start-edit",
            tag: tags.find((tag) => tag.id === tagId) ?? null,
          })
        }
        onDelete={(tagId) =>
          dispatch({
            type: "start-delete",
            tag: tags.find((tag) => tag.id === tagId) ?? null,
          })
        }
      />
      <RenameTagDialogView
        open={editingTag !== null}
        modal={false}
        portalContainer={nestedDialogPortalRef}
        name={renameName}
        color={renameColor}
        loading={renameTag.isPending}
        onOpenChange={(open) => !open && dispatch({ type: "close-edit" })}
        onNameChange={(value) => dispatch({ type: "set-rename-name", value })}
        onColorChange={(value) => dispatch({ type: "set-rename-color", value })}
        colorOptions={[...TAG_COLOR_PRESETS]}
        noColorLabel={tr("no_color")}
        errorMessage={renameError}
        onSubmit={() => void handleRename()}
      />
      <DeleteTagDialogView
        open={deletingTag !== null}
        modal={false}
        portalContainer={nestedDialogPortalRef}
        tagName={deletingTag?.name ?? ""}
        loading={deleteTag.isPending}
        confirmDisabled={!deleteTargetKnown}
        confirmDisabledReason={t("tags.delete_target_unavailable")}
        errorMessage={deleteError}
        onOpenChange={(open) => !open && dispatch({ type: "close-delete" })}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
