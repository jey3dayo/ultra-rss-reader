import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto } from "@/api/tauri-commands";
import { useCreateTagAndAssignArticle } from "@/hooks/use-tags";
import { RenameTagDialogView } from "./rename-tag-dialog-view";

export function ArticleTagCreateDialog({ article, close }: { article: ArticleDto; close: () => void }) {
  const { t } = useTranslation("reader");
  const mutation = useCreateTagAndAssignArticle();
  const [name, setName] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submitting = useRef(false);

  const onOpenChange = (open: boolean) => {
    if (!open && !submitting.current) close();
  };

  const submit = async () => {
    if (submitting.current) return;
    const nameToSave = name.trim();
    if (!nameToSave) return;
    submitting.current = true;
    setErrorMessage(null);
    try {
      await mutation.mutateAsync({ articleId: article.id, name: nameToSave });
      close();
    } catch {
      setErrorMessage(t("article_tags.create_failed"));
    } finally {
      submitting.current = false;
    }
  };

  return (
    <RenameTagDialogView
      open={true}
      name={name}
      title={t("article_tags.create_title")}
      loading={mutation.isPending}
      submitDisabled={!name.trim()}
      errorMessage={errorMessage}
      onOpenChange={onOpenChange}
      onNameChange={setName}
      onSubmit={() => void submit()}
    />
  );
}
