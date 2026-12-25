import { useMemo } from "react";
import type { TagDto } from "@/api/tauri-commands";
import type { SidebarSelection } from "../../sidebar-feed-tree.types";

export type SidebarTagItem = {
  id: string;
  name: string;
  color: string | null;
  articleCount: number;
  isSelected: boolean;
};

export type SidebarTagItemsParams = {
  tags: TagDto[] | undefined;
  tagArticleCounts: Record<string, number> | undefined;
  isTagArticleCountsError?: boolean;
  isTagArticleCountsFetching?: boolean;
  selection: SidebarSelection;
  hideEmpty?: boolean;
};

export type SidebarTagItemsResult = SidebarTagItem[];

export function useSidebarTagItems({
  tags,
  tagArticleCounts,
  isTagArticleCountsError,
  isTagArticleCountsFetching,
  selection,
  hideEmpty,
}: SidebarTagItemsParams): SidebarTagItemsResult {
  return useMemo(() => {
    const canHideEmpty =
      hideEmpty === true &&
      tagArticleCounts !== undefined &&
      isTagArticleCountsError !== true &&
      isTagArticleCountsFetching !== true;

    return (tags ?? [])
      .map(
        (tag): SidebarTagItem => ({
          id: tag.id,
          name: tag.name,
          color: tag.color,
          articleCount: tagArticleCounts?.[tag.id] ?? 0,
          isSelected: selection.type === "tag" && selection.tagId === tag.id,
        }),
      )
      .filter((item) => !canHideEmpty || item.isSelected || item.articleCount > 0);
  }, [isTagArticleCountsError, isTagArticleCountsFetching, selection, tagArticleCounts, tags, hideEmpty]);
}
