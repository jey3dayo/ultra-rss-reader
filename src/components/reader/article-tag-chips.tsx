import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto } from "@/api/tauri-commands";
import { useArticleTags, useTags } from "@/hooks/use-tags";
import { openReaderDialog } from "@/lib/reader/open-reader-dialog";
import { ArticleTagChipList } from "./article-tag-chip-list";
import { resolveLegacyArticleTags } from "./article-tag-chips-model";
import { ArticleTagCreateDialog } from "./article-tag-create-dialog";
import { ArticleTagPickerMenu } from "./article-tag-menu";

type ArticleTagChipsProps = {
  article: ArticleDto;
};

export function ArticleTagChips({ article }: ArticleTagChipsProps) {
  const { t } = useTranslation("reader");
  const { data: articleTags } = useArticleTags(article.id);
  const { data: allTags } = useTags();
  const [tagCreateTarget, setTagCreateTarget] = useState<ArticleDto | null>(null);
  const assignedTags = resolveLegacyArticleTags(articleTags, allTags);
  return (
    <>
      <ArticleTagChipList
        label={t("tags_section_title")}
        assignedTags={assignedTags}
        action={
          <ArticleTagPickerMenu
            article={article}
            compact={assignedTags.length > 0}
            triggerLabel={t("article_tags.add")}
            onCreateNew={() => openReaderDialog(() => setTagCreateTarget(article))}
          />
        }
      />
      {tagCreateTarget ? (
        <ArticleTagCreateDialog article={tagCreateTarget} close={() => setTagCreateTarget(null)} />
      ) : null}
    </>
  );
}
