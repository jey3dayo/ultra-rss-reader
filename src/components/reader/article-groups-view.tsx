import { cva } from "class-variance-authority";
import { type ComponentProps, type ReactNode, type RefObject, useCallback, useId } from "react";
import type { ArticleDto } from "@/api/tauri-commands";
import { ArticleListItem } from "./article-list-item";
import { useArticleListWindow } from "./hooks/article-list/use-article-list-window";

type ArticleGroupsViewItem = {
  article: ArticleDto;
  feedName: string | undefined;
  isSelected: boolean;
  isRecentlyRead: boolean;
};

export type ArticleGroupsViewGroup = {
  id: string;
  label: string;
  showLabel: boolean;
  items: ArticleGroupsViewItem[];
};

type ArticleGroupsViewProps = {
  groups: ArticleGroupsViewGroup[];
  isActivePane: boolean;
  dimArchived: string;
  textPreview: string;
  imagePreviews: string;
  selectionStyle: string;
  onSelectArticle: (articleId: string) => void;
  renderRow?: (params: { article: ArticleDto; articleId: string; content: ReactNode }) => ReactNode;
  scrollElementRef?: RefObject<HTMLElement | null>;
};

// The windowed list positions the viewport itself, so the browser must not also anchor on its rows.
const segmentVariants = cva("", { variants: { windowed: { true: "[overflow-anchor:none]", false: "" } } });

type MeasuredBlockProps = ComponentProps<"div"> & {
  measureKey: string;
  measure: (key: string, element: HTMLElement | null) => void;
};

function MeasuredBlock({ measureKey, measure, ...props }: MeasuredBlockProps) {
  const ref = useCallback((element: HTMLDivElement | null) => measure(measureKey, element), [measure, measureKey]);
  return <div ref={ref} {...props} />;
}

export function ArticleGroupsView({
  groups,
  isActivePane,
  dimArchived,
  textPreview,
  imagePreviews,
  selectionStyle,
  onSelectArticle,
  renderRow,
  scrollElementRef,
}: ArticleGroupsViewProps) {
  const groupLabelIdPrefix = useId();
  const { segments, isWindowed, itemCount, measure } = useArticleListWindow({ groups, scrollElementRef });

  const segmentClassName = segmentVariants({ windowed: isWindowed }) || undefined;

  return segments.map((segment) => {
    if (segment.kind === "spacer") {
      return (
        <div key={segment.key} aria-hidden="true" className={segmentClassName} style={{ height: segment.height }} />
      );
    }

    const group = groups[segment.groupIndex];
    return (
      <div
        key={segment.key}
        role="group"
        className={segmentClassName}
        aria-labelledby={group.showLabel ? `${groupLabelIdPrefix}-${group.id}` : undefined}
      >
        {segment.headerMeasureKey !== null && (
          <MeasuredBlock
            measureKey={segment.headerMeasureKey}
            measure={measure}
            data-group-header="true"
            className="sticky top-0 z-10 flex h-7 select-none items-center px-4"
          >
            <span id={`${groupLabelIdPrefix}-${group.id}`} className="system-micro text-foreground-soft">
              {group.label}
            </span>
          </MeasuredBlock>
        )}

        {segment.entries.map((entry) => {
          if (entry.kind === "spacer") {
            return <div key={entry.key} aria-hidden="true" style={{ height: entry.height }} />;
          }

          const item = group.items[entry.itemIndex];
          return (
            <MeasuredBlock key={entry.key} measureKey={entry.measureKey} measure={measure}>
              {(renderRow ?? (({ content }) => content))({
                article: item.article,
                articleId: item.article.id,
                content: (
                  <ArticleListItem
                    article={item.article}
                    isSelected={item.isSelected}
                    isActivePane={item.isSelected && isActivePane}
                    isRecentlyRead={item.isRecentlyRead}
                    dimArchived={dimArchived}
                    textPreview={textPreview}
                    imagePreviews={imagePreviews}
                    selectionStyle={selectionStyle}
                    feedName={item.feedName}
                    onSelect={onSelectArticle}
                    positionInSet={isWindowed ? entry.ordinal + 1 : undefined}
                    setSize={isWindowed ? itemCount : undefined}
                  />
                ),
              })}
            </MeasuredBlock>
          );
        })}
      </div>
    );
  });
}
