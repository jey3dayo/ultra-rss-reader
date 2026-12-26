import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject, useId } from "react";
import { ScrollArea } from "@/design-system";
import { focusArticleListPane } from "./focus-article-list-pane";
import { SidebarFeedSection } from "./sidebar-feed-section";
import { SidebarFooterActions } from "./sidebar-footer-actions";

type SidebarContentViewProps = {
  subscriptionsLabel: string;
  isFeedsSectionOpen: boolean;
  onToggleFeedsSection: () => void;
  subscriptionsSectionContextMenu?: ReactNode;
  viewportRef: RefObject<HTMLDivElement | null>;
  labelSection?: ReactNode;
  feedTree: ReactNode;
  tagSection: ReactNode;
  subscriptionsIndexLabel: string;
  subscriptionsIndexShortLabel: string;
  formatSubscriptionsIndexFetchErrors: ((label: string) => string) | null;
  settingsLabel: string;
  themeToggleLabel: string;
  onOpenSubscriptionsIndex: () => void;
  onOpenSettings: () => void;
  addFeedDialog?: ReactNode;
  onFocusAccountList: () => void;
};

function handleSubscriptionListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>, onFocusAccountList: () => void) {
  if (event.defaultPrevented || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) {
    return;
  }

  const target = event.target instanceof Element ? event.target : null;
  const sidebarTarget = target?.closest('[data-sidebar-navigation-target="true"]');
  if (!sidebarTarget) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  if (event.key === "ArrowLeft") {
    onFocusAccountList();
    return;
  }

  if (event.key === "ArrowRight") {
    focusArticleListPane();
    return;
  }
}

// Reserve the 6px scrollbar lane even when the sidebar does not overflow so the
// content edge and trailing count rail stay fixed across sections.
const SIDEBAR_SCROLL_VIEWPORT_LANE_CLASS_NAME =
  "[&>[data-slot=scroll-area-viewport]]:overflow-y-scroll [&>[data-slot=scroll-area-viewport]]:[scrollbar-gutter:stable]";

export function SidebarContentView({
  subscriptionsLabel,
  isFeedsSectionOpen,
  onToggleFeedsSection,
  subscriptionsSectionContextMenu,
  viewportRef,
  labelSection,
  feedTree,
  tagSection,
  subscriptionsIndexLabel,
  subscriptionsIndexShortLabel,
  formatSubscriptionsIndexFetchErrors,
  settingsLabel,
  themeToggleLabel,
  onOpenSubscriptionsIndex,
  onOpenSettings,
  onFocusAccountList,
  addFeedDialog,
}: SidebarContentViewProps) {
  const feedsPanelId = useId();

  return (
    <>
      <ScrollArea
        data-testid="sidebar-feed-scroll-area"
        className={`flex-1 ${SIDEBAR_SCROLL_VIEWPORT_LANE_CLASS_NAME}`}
        contentClassName="pb-4"
        viewportRef={viewportRef}
        onKeyDown={(event) => handleSubscriptionListKeyDown(event, onFocusAccountList)}
      >
        {labelSection ? (
          <>
            {labelSection}
            <hr className="mx-3 border-0 border-t border-border/50" />
          </>
        ) : null}
        <SidebarFeedSection
          title={subscriptionsLabel}
          panelId={feedsPanelId}
          isOpen={isFeedsSectionOpen}
          onToggle={onToggleFeedsSection}
          contextMenu={subscriptionsSectionContextMenu}
        />
        <div id={feedsPanelId}>{feedTree}</div>
        {tagSection}
      </ScrollArea>

      <SidebarFooterActions
        subscriptionsIndexLabel={subscriptionsIndexLabel}
        subscriptionsIndexShortLabel={subscriptionsIndexShortLabel}
        formatSubscriptionsIndexFetchErrors={formatSubscriptionsIndexFetchErrors}
        settingsLabel={settingsLabel}
        themeToggleLabel={themeToggleLabel}
        onOpenSubscriptionsIndex={onOpenSubscriptionsIndex}
        onOpenSettings={onOpenSettings}
      />

      {addFeedDialog}
    </>
  );
}
