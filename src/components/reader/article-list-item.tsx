import { cn } from "cn";
import { memo, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto } from "@/api/tauri-commands";
import { MOTION_ARTICLE_SELECTION_MARKER_CLASS_NAME, MOTION_ARTICLE_STATE_SLOT_CLASS_NAME } from "@/constants";
import { StarIcon, UnreadIcon } from "@/design-system";
import { formatArticleTime } from "@/lib/articles/article-list";
import { resolveArticleListItemPresentation } from "@/lib/articles/article-list-item-presentation";
import { focusArticleContentTarget } from "@/lib/reader-focus";

type ArticleListItemProps = {
  article: ArticleDto;
  isSelected: boolean;
  isActivePane: boolean;
  isRecentlyRead: boolean;
  dimArchived: string;
  textPreview: string;
  imagePreviews: string;
  selectionStyle: string;
  feedName: string | undefined;
  onSelect: (articleId: string) => void;
  positionInSet?: number;
  setSize?: number;
};

type ArticleRowClassNameInput = {
  selectionStyle: string;
  isSelected: boolean;
  isActivePane: boolean;
  dimmed: boolean;
};

function selectionClassName(selectionStyle: string, isSelected: boolean, isActivePane: boolean) {
  if (selectionStyle === "classic") {
    return cn(
      "border-l-2 border-transparent focus-visible:bg-[image:var(--sidebar-focus-gradient)]",
      isSelected && isActivePane && "border-primary bg-[image:var(--sidebar-selection-gradient)]",
      isSelected && !isActivePane && "border-border-strong/60 bg-[image:var(--sidebar-hover-gradient)]",
    );
  }
  return cn(
    isSelected &&
      cn(
        isActivePane
          ? "bg-surface-2/45 after:bg-border-strong focus-visible:bg-surface-2/55"
          : "bg-surface-2/28 after:bg-border-strong/70 focus-visible:bg-surface-2/38",
        MOTION_ARTICLE_SELECTION_MARKER_CLASS_NAME,
        "after:absolute after:inset-y-2 after:left-2 after:w-0.5 after:rounded-full",
      ),
  );
}

function articleRowClassName({ selectionStyle, isSelected, isActivePane, dimmed }: ArticleRowClassNameInput) {
  return cn(
    "relative isolate flex w-full cursor-pointer select-none flex-col gap-1 rounded-md px-4 py-3 text-left outline-none transition-[background-color,border-color,box-shadow,color,opacity] duration-150 motion-reduce:transition-none",
    selectionClassName(selectionStyle, isSelected, isActivePane),
    !isSelected && "hover:bg-surface-1/72 focus-visible:bg-[image:var(--sidebar-focus-gradient)]",
    dimmed && "opacity-50",
  );
}

function titleToneClassName(isSelected: boolean, isUnread: boolean) {
  if (isSelected) return "font-semibold text-foreground";
  return isUnread ? "font-medium text-foreground/92" : "text-foreground/78";
}

type ArticleListItemSecondaryRowProps = {
  isSelected: boolean;
  imagePreviews: string;
  showSummary: boolean;
  normalizedSummary: string;
  showThumbnail: boolean;
  normalizedThumbnail: string;
};

function ArticleListItemSecondaryRow({
  isSelected,
  imagePreviews,
  showSummary,
  normalizedSummary,
  showThumbnail,
  normalizedThumbnail,
}: ArticleListItemSecondaryRowProps) {
  return (
    <div className="flex items-start gap-2 pl-4">
      {showSummary && (
        <p
          className={cn(
            "line-clamp-2 flex-1 text-xs leading-relaxed text-foreground-soft transition-colors duration-150 motion-reduce:transition-none",
            isSelected && "text-foreground/68",
          )}
        >
          {normalizedSummary}
        </p>
      )}
      {showThumbnail && (
        <div
          className={cn(
            "relative shrink-0 overflow-hidden rounded",
            imagePreviews === "small" && "h-12 w-16",
            imagePreviews === "medium" && "h-16 w-20",
            imagePreviews === "large" && "h-20 w-28",
          )}
        >
          <img
            src={normalizedThumbnail}
            alt=""
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
          />
        </div>
      )}
    </div>
  );
}

export const ArticleListItem = memo(function ArticleListItem({
  article,
  isSelected,
  isActivePane,
  isRecentlyRead,
  dimArchived,
  textPreview,
  imagePreviews,
  selectionStyle,
  feedName,
  onSelect,
  positionInSet,
  setSize,
}: ArticleListItemProps) {
  const { t } = useTranslation("reader");
  const viewedAtLabel = article.viewed_at ? t("viewed_at", { time: formatArticleTime(article.viewed_at) }) : null;
  const presentation = resolveArticleListItemPresentation({
    title: article.title,
    summary: article.summary,
    thumbnail: article.thumbnail,
    feedName,
    viewedAtLabel,
    isRead: article.is_read,
    isStarred: article.is_starred,
    isRecentlyRead,
    textPreview,
    imagePreviews,
    unreadSuffix: t("unread_suffix"),
    starredSuffix: t("starred_suffix"),
    untitledFallback: t("article_untitled_fallback"),
  });

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) {
      return;
    }

    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    event.preventDefault();
    onSelect(article.id);
    requestAnimationFrame(() => {
      focusArticleContentTarget();
    });
  };

  return (
    // react-doctor-disable-next-line react-doctor/prefer-tag-over-role -- Article rows are listbox options; native option is invalid outside select/listbox primitives here.
    <div
      data-article-id={article.id}
      role="option"
      tabIndex={isSelected ? 0 : -1}
      aria-selected={isSelected}
      aria-posinset={positionInSet}
      aria-setsize={setSize}
      data-active-pane={isSelected ? String(isActivePane) : undefined}
      onClick={() => onSelect(article.id)}
      onKeyDown={handleKeyDown}
      className={articleRowClassName({
        selectionStyle,
        isSelected,
        isActivePane,
        dimmed: presentation.isRead && !isSelected && (isRecentlyRead || dimArchived === "true"),
      })}
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <UnreadIcon
            unread
            className={cn(MOTION_ARTICLE_STATE_SLOT_CLASS_NAME, "mt-1.5 size-2", !presentation.isUnread && "opacity-0")}
          />
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            <h3
              className={cn(
                "line-clamp-2 flex-1 text-sm leading-snug",
                titleToneClassName(isSelected, presentation.isUnread),
              )}
            >
              {presentation.normalizedTitle}
            </h3>
            <span
              aria-hidden={!article.is_starred}
              data-article-state-slot="reserved"
              data-testid="article-star-slot"
              className={cn(
                MOTION_ARTICLE_STATE_SLOT_CLASS_NAME,
                "mt-0.5 flex size-3 shrink-0 items-center justify-center",
              )}
            >
              {article.is_starred ? <StarIcon starred className="size-3" data-testid="article-star-indicator" /> : null}
            </span>
          </div>
        </div>
      </div>

      {presentation.metaLabel && (
        <p
          className={cn(
            "pl-4 text-xs text-foreground-soft transition-colors duration-150 motion-reduce:transition-none",
            isSelected && "text-foreground/72",
          )}
        >
          {presentation.metaLabel}
        </p>
      )}

      {presentation.showSecondaryRow && (
        <ArticleListItemSecondaryRow
          isSelected={isSelected}
          imagePreviews={imagePreviews}
          showSummary={presentation.showSummary}
          normalizedSummary={presentation.normalizedSummary}
          showThumbnail={presentation.showThumbnail}
          normalizedThumbnail={presentation.normalizedThumbnail}
        />
      )}
      {presentation.statusDescription ? <span className="sr-only"> {presentation.statusDescription}</span> : null}
    </div>
  );
});
