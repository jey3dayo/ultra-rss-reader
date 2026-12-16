import { useTranslation } from "react-i18next";
import { useArticleTags, useTags } from "@/hooks/use-tags";
import { ArticleTagChipList } from "./article-tag-chip-list";
import { resolveLegacyArticleTags } from "./article-tag-chips-model";

type ArticleTagChipsProps = {
  articleId: string;
};

export function ArticleTagChips({ articleId }: ArticleTagChipsProps) {
  const { t } = useTranslation("reader");
  const { data: articleTags } = useArticleTags(articleId);
  const { data: allTags } = useTags();
  return (
    <ArticleTagChipList label={t("tags_section_title")} assignedTags={resolveLegacyArticleTags(articleTags, allTags)} />
  );
}
