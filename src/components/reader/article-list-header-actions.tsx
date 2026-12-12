import { cn } from "cn";
import { CheckCheck, PanelLeft, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { AppTooltip, Button, IconToolbarButton, TooltipProvider } from "@/design-system";
import { useShortcutHints } from "@/hooks/use-keyboard";

type ArticleListHeaderActionsProps = {
  showSearch: boolean;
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
  const iconToolbarActiveClassName = "bg-transparent text-foreground shadow-none";

  return (
    <TooltipProvider>
      <div className="article-list-leading-control flex items-center">
        {showSidebarButton &&
          (sidebarButtonText ? (
            <AppTooltip label={sidebarButtonLabel}>
              <Button
                variant="ghost"
                size="sm"
                onClick={onToggleSidebar}
                aria-label={sidebarButtonLabel}
                aria-pressed={isSidebarVisible}
                className={cn(
                  "-ml-1.5 h-8 gap-2 px-3 text-sm font-medium text-foreground-soft transition-colors duration-200 hover:text-foreground motion-reduce:transition-none touch:h-11",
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
      <div data-tauri-drag-region aria-hidden="true" className="h-full min-w-0 flex-1" />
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
