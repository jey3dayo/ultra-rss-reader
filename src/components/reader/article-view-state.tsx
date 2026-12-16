import { lazy, type ReactNode, Suspense } from "react";
import { useTranslation } from "react-i18next";
import type { UiDisplayState } from "@/lib/ui/display-state.types";
import type { BrowserOverlayCloseHandler, BrowserOverlayToolbarAction, BrowserViewScope } from "./browser-view.types";
import { useReaderPassiveLayoutBodyRef } from "./hooks/use-reader-passive-layout-context";

const LazyBrowserView = lazy(async () => {
  const mod = await import("./browser-view");
  return { default: mod.BrowserView };
});

type BrowserOverlaySurfaceProps = {
  children?: ReactNode;
  onCloseOverlay: () => void;
  onBrowserWebviewClosed?: () => void;
  showBrowserView?: boolean;
  returnToReader?: boolean;
  scope?: BrowserViewScope;
  toolbarActions?: BrowserOverlayToolbarAction[];
};

type ArticleEmptyStateShellProps = {
  toolbar: ReactNode;
  body: ReactNode;
  /**
   * Registers `body`'s wrapper as the content pane's visible body viewport for the desktop
   * passive layout anchor. Set to false when the caller already registers its own scrollable
   * body element (e.g. the summary empty state) to avoid double-registering the same body.
   */
  registerBody?: boolean;
};

type BrowserOnlyStateViewProps = BrowserOverlayCloseHandler;

type ArticleNotFoundStateViewProps = UiDisplayState;

export function BrowserOverlaySurface({
  children,
  onCloseOverlay,
  onBrowserWebviewClosed,
  showBrowserView = true,
  returnToReader = false,
  scope = "content-pane",
  toolbarActions,
}: BrowserOverlaySurfaceProps) {
  const { t } = useTranslation("reader");

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {children}
      {showBrowserView ? (
        <Suspense fallback={null}>
          <LazyBrowserView
            scope={scope}
            onCloseOverlay={onCloseOverlay}
            onBrowserWebviewClosed={onBrowserWebviewClosed}
            labels={{
              closeWebPreview: t("close_browser_overlay"),
              returnToReader: returnToReader ? t("back_to_reader") : undefined,
            }}
            toolbarActions={toolbarActions}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

export function ArticleEmptyStateShell({ toolbar, body, registerBody = true }: ArticleEmptyStateShellProps) {
  const bodyRef = useReaderPassiveLayoutBodyRef("content");

  return (
    <div className="flex h-full flex-1 flex-col bg-background">
      {toolbar}
      {registerBody ? (
        <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
          {body}
        </div>
      ) : (
        body
      )}
    </div>
  );
}

export function BrowserOnlyStateView({ onCloseOverlay }: BrowserOnlyStateViewProps) {
  return (
    <div className="relative flex h-full flex-1 flex-col bg-background">
      <BrowserOverlaySurface onCloseOverlay={onCloseOverlay} />
    </div>
  );
}

export function ArticleNotFoundStateView({ message }: ArticleNotFoundStateViewProps) {
  return (
    <div className="flex h-full flex-1 flex-col bg-background">
      <div className="flex flex-1 items-center justify-center text-foreground-soft">{message}</div>
    </div>
  );
}
