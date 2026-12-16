import { cn } from "cn";
import { CheckCheck, PanelLeft, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { AppTooltip, Button, IconToolbarButton, TooltipProvider } from "@/design-system";
import { useShortcutHints } from "@/hooks/use-keyboard";
import type { ArticleListBrowseScope } from "./hooks/article-list/article-list-browse-scope";

type ArticleListHeaderActionsProps = {
  showSearch: boolean;
  browseScope?: ArticleListBrowseScope | null;
  showSidebarButton: boolean;
  sidebarButtonLabel: string;
  sidebarButtonText?: string;
  isSidebarVisible?: boolean;
  onMarkAllRead: () => void;
  markAllReadDisabled?: boolean;
  onToggleSidebar: () => void;
  onToggleSearch: () => void;
  onCloseSearch: () => void;
  searchToggleContainerRef?: RefObject<HTMLSpanElement | null>;
  markAllReadLabel: string;
  markAllReadButtonText: string;
  searchArticlesLabel: string;
  searchArticlesButtonText: string;
  closeSearchLabel: string;
};

export function ArticleListHeaderActions({
  showSearch,
  browseScope,
  showSidebarButton,
  sidebarButtonLabel,
  sidebarButtonText,
  isSidebarVisible,
  onMarkAllRead,
  markAllReadDisabled = false,
  onToggleSidebar,
  onToggleSearch,
  onCloseSearch,
  searchToggleContainerRef,
  markAllReadLabel,
  markAllReadButtonText: _markAllReadButtonText,
  searchArticlesLabel,
  searchArticlesButtonText: _searchArticlesButtonText,
  closeSearchLabel,
}: ArticleListHeaderActionsProps) {
  const shortcuts = useShortcutHints();
  const browseLabel = browseScope ? `${browseScope.path} ${browseScope.separator} ${browseScope.mode}` : undefined;
  const iconToolbarActiveClassName = "bg-transparent text-foreground shadow-none";

  return (
    <TooltipProvider>
      <div className="article-list-leading-control flex items-center">
        {showSidebarButton &&
          (sidebarButtonText ? (
            <AppTooltip label={sidebarButtonLabel}>
              <Button
                variant="ghost"
                onClick={onToggleSidebar}
                aria-label={sidebarButtonLabel}
                aria-pressed={isSidebarVisible}
                className={cn(
                  "-ml-1.5 gap-2 text-foreground-soft transition-colors duration-200 hover:text-foreground motion-reduce:transition-none",
                  isSidebarVisible && "bg-transparent text-foreground",
                )}
              >
                <PanelLeft className="size-4" />
                <span>{sidebarButtonText}</span>
              </Button>
            </AppTooltip>
          ) : (
            <IconToolbarButton
              label={sidebarButtonLabel}
              onClick={onToggleSidebar}
              ariaPressed={isSidebarVisible}
              className={cn("-ml-1.5", isSidebarVisible && iconToolbarActiveClassName)}
            >
              <PanelLeft className="size-4" />
            </IconToolbarButton>
          ))}
      </div>
      <div title={browseLabel} className="relative h-full min-w-0 flex-1">
        <div data-tauri-drag-region aria-hidden="true" className="absolute inset-0" />
        {browseScope && (
          <div
            data-testid="reader-browse-scope"
            className="pointer-events-none flex h-full min-w-0 items-center gap-1 overflow-hidden px-1.5 text-xs text-foreground-soft"
          >
            <span className="sr-only">{browseLabel}</span>
            <bdi aria-hidden="true" className="min-w-0 truncate">
              {browseScope.path}
            </bdi>
            <span aria-hidden="true" className="max-w-full shrink-0 truncate">
              {browseScope.separator} {browseScope.mode}
            </span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <IconToolbarButton
          label={markAllReadLabel}
          shortcutHint={shortcuts.get("mark_all_read")}
          onClick={onMarkAllRead}
          disabled={markAllReadDisabled}
        >
          <CheckCheck className="size-4" />
        </IconToolbarButton>
        <span ref={searchToggleContainerRef} className="inline-flex">
          <IconToolbarButton
            label={searchArticlesLabel}
            shortcutHint={shortcuts.get("search")}
            onClick={onToggleSearch}
            ariaPressed={showSearch}
            className={cn(showSearch && iconToolbarActiveClassName)}
          >
            <Search className="size-4" />
          </IconToolbarButton>
        </span>
        {showSearch && (
          <IconToolbarButton label={closeSearchLabel} onClick={onCloseSearch}>
            <X className="size-4" />
          </IconToolbarButton>
        )}
      </div>
    </TooltipProvider>
  );
}
