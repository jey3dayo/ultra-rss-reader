import { type RefObject, useEffect, useId } from "react";
import { MOTION_CONTENT_SWAP_CLASS_NAME, MOTION_DATA_PHASE_ATTRIBUTE, MOTION_PHASE_ENTERING } from "@/constants/motion";
import { Button, Input } from "@/design-system";
import { isImeCommitKeyEvent } from "@/lib/keyboard/ime-key-event";

type ArticleListHeaderSearchProps = {
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  searchArticlesLabel: string;
  searchArticlesPlaceholder: string;
  searchArticlesDescription: string;
  searchScopeDescription?: string;
  restoreSearchScopeLabel?: string;
  onRestoreSearchScope?: () => void;
  onSearchQueryChange: (query: string) => void;
  onCloseSearch: () => void;
  onRestoreSearchToggleFocus: () => void;
};

export function ArticleListHeaderSearch({
  searchInputRef,
  searchQuery,
  searchArticlesLabel,
  searchArticlesPlaceholder,
  searchArticlesDescription,
  searchScopeDescription,
  restoreSearchScopeLabel,
  onRestoreSearchScope,
  onSearchQueryChange,
  onCloseSearch,
  onRestoreSearchToggleFocus,
}: ArticleListHeaderSearchProps) {
  const scopeId = useId();
  const syntaxId = `${scopeId}-syntax`;
  useEffect(() => {
    const focus = () => searchInputRef.current?.focus({ preventScroll: true });
    focus();
    const frame = requestAnimationFrame(focus);
    const timeout = window.setTimeout(focus, 0);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [searchInputRef]);

  return (
    <div
      data-testid="article-list-search-motion"
      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
      className={`${MOTION_CONTENT_SWAP_CLASS_NAME} border-b border-border px-4 py-2`}
    >
      <Input
        ref={searchInputRef}
        name="article-search"
        type="text"
        value={searchQuery}
        className="border-[var(--sidebar-frame-border)] bg-[var(--workspace-header-surface)] shadow-none focus:border-[color:color-mix(in_srgb,var(--foreground)_22%,var(--border))] focus:ring-2 focus:ring-focus-ring focus-visible:border-[color:color-mix(in_srgb,var(--foreground)_22%,var(--border))] focus-visible:ring-2 focus-visible:ring-focus-ring"
        onChange={(e) => onSearchQueryChange(e.target.value)}
        onKeyDown={(event) => {
          // Escape cancels an IME candidate while composing; closing search there would discard the
          // user's in-progress input. React's synthetic event has no isComposing, so use the native
          // one, and also accept the legacy keyCode 229 that macOS WebKit reports for the commit
          // keystroke (see isImeCommitKeyEvent).
          if (isImeCommitKeyEvent(event.nativeEvent)) {
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onRestoreSearchToggleFocus();
            onCloseSearch();
          }
        }}
        aria-label={searchArticlesLabel}
        aria-description={searchArticlesDescription}
        aria-describedby={
          searchScopeDescription
            ? [scopeId, searchArticlesDescription ? syntaxId : ""].filter(Boolean).join(" ")
            : undefined
        }
        placeholder={searchArticlesPlaceholder}
      />
      {searchScopeDescription ? (
        <>
          <p id={scopeId} className="mt-1.5 break-words text-xs leading-5 text-foreground-soft" dir="auto">
            {searchScopeDescription}
          </p>
          {searchArticlesDescription ? (
            <span className="sr-only" id={syntaxId}>
              {searchArticlesDescription}
            </span>
          ) : null}
        </>
      ) : null}
      {restoreSearchScopeLabel && onRestoreSearchScope ? (
        <Button size="xs" variant="ghost" type="button" onClick={onRestoreSearchScope}>
          {restoreSearchScopeLabel}
        </Button>
      ) : null}
    </div>
  );
}
