import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagDto } from "@/api/tauri-commands";
import { useChangeFeedTags } from "@/hooks/use-feed-tags";
import { useI18nResourceNamespace } from "@/lib/i18n/use-i18n-resource-namespace";
import { hasDuplicateTagName } from "@/lib/tag/tag-name";
import { useUiStore } from "@/stores/ui-store";
import { DeleteTagDialogView } from "./delete-tag-dialog-view";
import { RenameTagDialogView } from "./rename-tag-dialog-view";

export function SidebarFeedTagDialog({
  action,
  tag,
  tags,
  writable,
  close,
}: {
  action: "rename" | "delete";
  tag: FeedTagDto;
  tags: readonly FeedTagDto[];
  writable: boolean;
  close: () => void;
}) {
  const settingsReady = useI18nResourceNamespace("settings");
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const mutation = useChangeFeedTags();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const name = nameDraft ?? tag.name;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submitting = useRef(false);
  const onOpenChange = (open: boolean) => {
    if (!open && !submitting.current) close();
  };
  const submit = async () => {
    if (!writable || submitting.current) return;
    const nameToSave = name.trim();
    if (action === "rename" && (!nameToSave || hasDuplicateTagName(tags, nameToSave, tag.id))) {
      setErrorMessage(
        nameToSave ? t("tag_manage.duplicate", { noun: tc("terms.label") }) : t("tag_manage.name_required"),
      );
      return;
    }
    if (action === "rename" && nameToSave === tag.name) {
      close();
      return;
    }

    submitting.current = true;
    setErrorMessage(null);
    try {
      await mutation.mutateAsync({ kind: action, accountId: tag.account_id, tagId: tag.id, name: nameToSave });
      const store = useUiStore.getState();
      if (action === "delete") store.handleFeedTagDeleted(tag.account_id, tag.id);
      store.showToast(t(action === "rename" ? "labels.rename_success" : "labels.delete_success"));
      close();
    } catch {
      setErrorMessage(t("labels.mutation_failed"));
    } finally {
      submitting.current = false;
    }
  };

  if (!settingsReady) return null;

  return action === "rename" ? (
    <RenameTagDialogView
      open
      title={t("labels.rename_name_title")}
      name={name}
      allowEmptySubmit
      loading={mutation.isPending}
      submitDisabled={!writable}
      errorMessage={writable ? errorMessage : t("labels.load_failed")}
      onOpenChange={onOpenChange}
      onNameChange={(value) => {
        setNameDraft(value);
        setErrorMessage(null);
      }}
      onSubmit={() => void submit()}
    />
  ) : (
    <DeleteTagDialogView
      open
      tagName={tag.name}
      title={t("labels.delete_title")}
      description={t("labels.confirm_delete", { name: tag.name })}
      confirmAccessibleLabel={t("labels.delete_aria_label", { name: tag.name })}
      confirmDisabled={!writable}
      confirmDisabledReason={t("labels.delete_target_unavailable")}
      loading={mutation.isPending}
      errorMessage={errorMessage}
      onOpenChange={onOpenChange}
      onConfirm={() => void submit()}
    />
  );
}
