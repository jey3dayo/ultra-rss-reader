import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useMemo,
  useRef,
} from "react";
import type { ArticleDto } from "@/api/tauri-commands";
import { MOTION_CONTENT_SWAP_SLOW_DURATION_MS, MOTION_CONTENT_SWAP_SLOW_OFFSET_PX } from "@/constants";
import { ScrollArea } from "@/design-system";
import { ArticleGroupsView, type ArticleGroupsViewGroup } from "./article-groups-view";
import { ArticleListEmptyState, type ArticleListEmptyStateVariant } from "./article-list-empty-state";
import { ArticleListSkeleton } from "./article-list-skeleton";
import {
  mergeReaderPassiveLayoutRefs,
  useReaderPassiveLayoutBodyRef,
  useReaderPassiveLayoutCard,
} from "./hooks/use-reader-passive-layout-context";

type ListMotionStyle = CSSProperties &
  Record<"--motion-content-swap-offset" | "--motion-duration-content-swap", string>;
const LIST_MOTION_STYLE: ListMotionStyle = {
  "--motion-content-swap-offset": MOTION_CONTENT_SWAP_SLOW_OFFSET_PX,
  "--motion-duration-content-swap": MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
};

type ArticleListScreenViewProps = {
  listAriaLabel: string;
  listRef: RefObject<HTMLDivElement | null>;
  viewportRef?: RefObject<HTMLDivElement | null>;
  onListKeyDownCapture?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  isLoading: boolean;
  keepContentMountedWhileLoading?: boolean;
  keepContentMotionMountedWhileEmpty?: boolean;
  loadingMessage: string;
  emptyStateVariant?: ArticleListEmptyStateVariant;
  emptyMessage: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  groups: ArticleGroupsViewGroup[];
  isActivePane: boolean;
  contentMotionKey?: string;
  dimArchived: string;
  textPreview: string;
  imagePreviews: string;
  selectionStyle: string;
  onSelectArticle: (articleId: string) => void;
  renderRow?: (params: { article: ArticleDto; articleId: string; content: ReactNode }) => ReactNode;
};

export function ArticleListScreenView({
  listAriaLabel,
  listRef,
  viewportRef,
  onListKeyDownCapture,
  isLoading,
  keepContentMountedWhileLoading = false,
  keepContentMotionMountedWhileEmpty = false,
  loadingMessage,
  emptyStateVariant = "default",
  emptyMessage,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  groups,
  isActivePane,
  contentMotionKey = "article-list",
  dimArchived,
  textPreview,
  imagePreviews,
  selectionStyle,
  onSelectArticle,
  renderRow,
}: ArticleListScreenViewProps) {
  const bodyRef = useReaderPassiveLayoutBodyRef("list");
  const scrollElementRef = useRef<HTMLDivElement | null>(null);
  const mergedViewportRef = useMemo(
    () => mergeReaderPassiveLayoutRefs(scrollElementRef, mergeReaderPassiveLayoutRefs(viewportRef, bodyRef)),
    [viewportRef, bodyRef],
  );
  const passiveCard = useReaderPassiveLayoutCard("list", contentMotionKey);
  const isRetainedEmptyState = groups.length === 0 && !isLoading && keepContentMotionMountedWhileEmpty;

  if (isLoading && !keepContentMountedWhileLoading) {
    return (
      <ScrollArea className="h-full" viewportRef={mergedViewportRef}>
        <div>
          <ArticleListSkeleton label={loadingMessage} />
        </div>
      </ScrollArea>
    );
  }

  if (groups.length === 0 && !keepContentMountedWhileLoading && !keepContentMotionMountedWhileEmpty) {
    return (
      <ScrollArea className="h-full" viewportRef={mergedViewportRef}>
        <div className="motion-content-swap h-full" data-motion-phase="entering" style={LIST_MOTION_STYLE}>
          <ArticleListEmptyState
            variant={emptyStateVariant}
            passiveCard={passiveCard}
            message={emptyMessage}
            description={emptyDescription}
            actionLabel={emptyActionLabel}
            onAction={onEmptyAction}
          />
        </div>
      </ScrollArea>
    );
  }

  return (
    <div className="relative h-full overflow-hidden">
      <ScrollArea
        className="relative z-10 h-full"
        contentClassName={isRetainedEmptyState ? "h-full" : "pb-4"}
        viewportRef={mergedViewportRef}
      >
        <div
          key={contentMotionKey}
          data-testid="article-list-scroll-content"
          className={isRetainedEmptyState ? "motion-content-swap h-full" : "motion-content-swap"}
          data-motion-phase="entering"
          style={LIST_MOTION_STYLE}
        >
          {keepContentMountedWhileLoading ? (
            <ArticleListSkeleton label={loadingMessage} />
          ) : groups.length === 0 ? (
            <ArticleListEmptyState
              variant={emptyStateVariant}
              passiveCard={passiveCard}
              message={emptyMessage}
              description={emptyDescription}
              actionLabel={emptyActionLabel}
              onAction={onEmptyAction}
            />
          ) : (
            <div
              ref={listRef}
              role="listbox"
              tabIndex={-1}
              data-article-list-root="true"
              aria-label={listAriaLabel}
              onKeyDownCapture={onListKeyDownCapture}
            >
              <ArticleGroupsView
                groups={groups}
                isActivePane={isActivePane}
                dimArchived={dimArchived}
                textPreview={textPreview}
                imagePreviews={imagePreviews}
                selectionStyle={selectionStyle}
                onSelectArticle={onSelectArticle}
                renderRow={renderRow}
                scrollElementRef={scrollElementRef}
              />
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
