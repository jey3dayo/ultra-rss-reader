import { cn } from "cn";
import { useArticleListController } from "@/components/reader/hooks/article-list/use-article-list-controller";
import { ARTICLE_LIST_PANE_WIDTH_PX } from "@/constants/ui-layout";
import { ArticleListBody } from "./article-list-body";
import { ArticleListFooter } from "./article-list-footer";
import { ArticleListHeader } from "./article-list-header";
import { FeedEditDialog } from "./feed-edit-dialog";
import { ReaderFeedTagFilter } from "./reader-feed-tags";

export function ArticleList() {
  const { layoutMode, headerProps, bodyProps, footerProps, feedEditDialogProps } = useArticleListController();

  return (
    <div
      data-article-list-pane="true"
      className={cn(
        "flex h-full flex-col border-r border-[var(--subscriptions-pane-divider)] bg-[image:var(--reader-list-pane-surface)]",
        layoutMode === "mobile" ? "w-full" : undefined,
      )}
      style={layoutMode === "mobile" ? undefined : { width: `${ARTICLE_LIST_PANE_WIDTH_PX}px` }}
    >
      <ArticleListHeader {...headerProps} />
      <ReaderFeedTagFilter />
      <ArticleListBody {...bodyProps} />
      <ArticleListFooter {...footerProps} />
      {feedEditDialogProps ? <FeedEditDialog key={feedEditDialogProps.feed.id} {...feedEditDialogProps} /> : null}
    </div>
  );
}
