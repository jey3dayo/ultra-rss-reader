import { cn } from "cn";
import { ChevronLeft, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { MOTION_CONTENT_SWAP_CLASS_NAME, type MotionPhase, PHRASE_AWARE_TEXT_CLASS_NAME } from "@/constants";
import { LAYER_POINTER_EVENT_CLASS_NAMES, WORKSPACE_HEADER_STACKING_CLASS_NAMES } from "@/lib/window/window-chrome";
import { WorkspaceHeaderActionButton } from "./workspace-header";

type MotionTextVariant = "eyebrow" | "title" | "subtitle";

type MotionTextProps = {
  as: "h1" | "p";
  children: ReactNode;
  phase: MotionPhase;
  variant: MotionTextVariant;
  className?: string;
  testId?: string;
  title?: string;
};

export type WorkspaceHeaderLayoutMode = "stacked" | "single-row";

export type WorkspaceHeaderLayout = {
  hasBackAction: boolean;
  hasSubtitle: boolean;
  isBrowserPreview: boolean;
  isDesktopApp: boolean;
  layoutMode: WorkspaceHeaderLayoutMode;
  showEyebrowInTopRow: boolean;
  showEyebrowInTitleGroup: boolean;
  useCompactDesktopHeader: boolean;
  useDesktopOverlay: boolean;
};

const MAC_OVERLAY_TITLE_OFFSET_PX = 24;
// The header root adds px-4/sm:px-5, so these paddings keep the single-row
// title's left edge at the 72px traffic-light reserve on both breakpoints.
const MAC_OVERLAY_SINGLE_ROW_TITLE_OFFSET_CLASS_NAME = "pl-14 sm:pl-13";
const layerPointerEventClassNames = LAYER_POINTER_EVENT_CLASS_NAMES;
const workspaceHeaderStackingClassNames = WORKSPACE_HEADER_STACKING_CLASS_NAMES;

const motionTextClassNames: Record<MotionTextVariant, string> = {
  eyebrow: "font-sans system-micro text-foreground-soft",
  title: "font-sans text-[1.35rem] leading-[1.15] font-semibold tracking-[-0.03em] text-foreground",
  subtitle: `max-w-2xl text-[0.85rem] leading-[1.35] text-foreground-soft ${PHRASE_AWARE_TEXT_CLASS_NAME}`,
};

function MotionText({ as: Component, children, phase, variant, className, testId, title }: MotionTextProps) {
  return (
    <Component
      data-testid={testId}
      data-motion-phase={phase}
      title={title}
      className={cn(MOTION_CONTENT_SWAP_CLASS_NAME, motionTextClassNames[variant], className)}
    >
      {children}
    </Component>
  );
}

type WorkspaceHeaderDragRegionProps = {
  testId: string;
  className?: string;
  style?: ComponentProps<"div">["style"];
};

export function WorkspaceHeaderDragRegion({ testId, className, style }: WorkspaceHeaderDragRegionProps) {
  return <div data-testid={testId} data-tauri-drag-region aria-hidden="true" className={className} style={style} />;
}

type WorkspaceHeaderBackButtonProps = {
  ariaLabel?: string;
  className?: string;
  onClick?: () => void;
};

function WorkspaceHeaderBackButton({ ariaLabel, className, onClick }: WorkspaceHeaderBackButtonProps) {
  return (
    <WorkspaceHeaderActionButton aria-label={ariaLabel} onClick={onClick} className={className}>
      <ChevronLeft className="size-4" />
    </WorkspaceHeaderActionButton>
  );
}

type WorkspaceHeaderActionsProps = {
  actions: ReactNode;
  closeLabel: string;
  onClose: () => void;
};

function WorkspaceHeaderActions({ actions, closeLabel, onClose }: WorkspaceHeaderActionsProps) {
  return (
    <div
      data-testid="workspace-header-actions"
      className={cn(
        "relative ml-auto flex shrink-0 items-center gap-2",
        workspaceHeaderStackingClassNames.interactiveControl,
      )}
    >
      {actions}
      <WorkspaceHeaderActionButton aria-label={closeLabel} onClick={onClose}>
        <X className="size-4" />
      </WorkspaceHeaderActionButton>
    </div>
  );
}

type WorkspaceHeaderTopRowProps = {
  actions: ReactNode;
  backLabel?: string;
  closeLabel: string;
  contentMotionPhase: MotionPhase;
  eyebrow?: string;
  layout: WorkspaceHeaderLayout;
  onBack?: () => void;
  onClose: () => void;
};

export function WorkspaceHeaderTopRow({
  actions,
  backLabel,
  closeLabel,
  contentMotionPhase,
  eyebrow,
  layout,
  onBack,
  onClose,
}: WorkspaceHeaderTopRowProps) {
  const { hasBackAction, isBrowserPreview, isDesktopApp, showEyebrowInTopRow, useDesktopOverlay } = layout;

  return (
    <div
      data-testid="workspace-header-top-row"
      className={cn("relative flex items-center justify-between gap-4", "min-h-4")}
    >
      {useDesktopOverlay ? (
        // Keep one large drag surface across the visible top row and layer
        // interactive controls above it so the empty header area stays draggable.
        <WorkspaceHeaderDragRegion
          testId="workspace-header-top-row-drag-region"
          className={cn("absolute inset-0", workspaceHeaderStackingClassNames.dragRegion)}
        />
      ) : null}
      <div
        data-testid="workspace-header-leading"
        className={cn(
          "relative flex min-w-0 items-center gap-2",
          workspaceHeaderStackingClassNames.passiveContent,
          isDesktopApp && "flex-1",
          useDesktopOverlay && layerPointerEventClassNames.inert,
        )}
      >
        {hasBackAction && isBrowserPreview ? (
          <WorkspaceHeaderBackButton ariaLabel={backLabel} onClick={onBack} />
        ) : null}
        {showEyebrowInTopRow ? (
          <MotionText as="p" phase={contentMotionPhase} variant="eyebrow">
            {eyebrow}
          </MotionText>
        ) : null}
      </div>
      <WorkspaceHeaderActions actions={actions} closeLabel={closeLabel} onClose={onClose} />
    </div>
  );
}

type WorkspaceHeaderContextRowProps = {
  contentMotionPhase: MotionPhase;
  eyebrow?: string;
  useDesktopOverlay: boolean;
};

function WorkspaceHeaderContextRow({ contentMotionPhase, eyebrow, useDesktopOverlay }: WorkspaceHeaderContextRowProps) {
  return (
    <div
      className={cn(
        "relative",
        workspaceHeaderStackingClassNames.passiveContent,
        useDesktopOverlay && layerPointerEventClassNames.inert,
      )}
    >
      <div
        data-testid="workspace-header-context-row"
        className={cn(
          "flex flex-wrap items-center gap-x-2 gap-y-0.5",
          useDesktopOverlay && layerPointerEventClassNames.inert,
        )}
      >
        <MotionText as="p" phase={contentMotionPhase} variant="eyebrow">
          {eyebrow}
        </MotionText>
      </div>
    </div>
  );
}

type WorkspaceHeaderNavigationRowProps = {
  backLabel?: string;
  contentMotionPhase: MotionPhase;
  hasBackAction: boolean;
  onBack?: () => void;
  title: string;
  useDesktopOverlay: boolean;
};

function WorkspaceHeaderNavigationRow({
  backLabel,
  contentMotionPhase,
  hasBackAction,
  onBack,
  title,
  useDesktopOverlay,
}: WorkspaceHeaderNavigationRowProps) {
  return (
    <div
      data-testid="workspace-header-navigation-row"
      className={cn(
        "relative flex min-w-0 items-center gap-2.5",
        workspaceHeaderStackingClassNames.passiveContent,
        useDesktopOverlay && layerPointerEventClassNames.inert,
      )}
    >
      {hasBackAction ? (
        <WorkspaceHeaderBackButton
          className={cn(
            "relative",
            workspaceHeaderStackingClassNames.interactiveControl,
            useDesktopOverlay && layerPointerEventClassNames.interactive,
          )}
          ariaLabel={backLabel}
          onClick={onBack}
        />
      ) : null}
      <div
        data-testid="workspace-header-title-drag-content"
        className={cn("min-w-0 flex-1", useDesktopOverlay && layerPointerEventClassNames.inert)}
      >
        <MotionText as="h1" phase={contentMotionPhase} variant="title">
          {title}
        </MotionText>
      </div>
    </div>
  );
}

type WorkspaceHeaderSubtitleProps = {
  contentMotionPhase: MotionPhase;
  subtitle?: string;
  useDesktopOverlay: boolean;
};

function WorkspaceHeaderSubtitle({ contentMotionPhase, subtitle, useDesktopOverlay }: WorkspaceHeaderSubtitleProps) {
  return (
    <div
      className={cn(
        "relative",
        workspaceHeaderStackingClassNames.passiveContent,
        useDesktopOverlay && layerPointerEventClassNames.inert,
      )}
    >
      <MotionText
        as="p"
        phase={contentMotionPhase}
        variant="subtitle"
        testId="workspace-header-subtitle-content"
        className={cn(useDesktopOverlay && layerPointerEventClassNames.inert)}
      >
        {subtitle}
      </MotionText>
    </div>
  );
}

type WorkspaceHeaderTitleGroupProps = {
  backLabel?: string;
  contentMotionPhase: MotionPhase;
  eyebrow?: string;
  layout: WorkspaceHeaderLayout;
  onBack?: () => void;
  subtitle?: string;
  title: string;
};

export function WorkspaceHeaderTitleGroup({
  backLabel,
  contentMotionPhase,
  eyebrow,
  layout,
  onBack,
  subtitle,
  title,
}: WorkspaceHeaderTitleGroupProps) {
  const {
    hasBackAction,
    hasSubtitle,
    isDesktopApp,
    showEyebrowInTitleGroup,
    useCompactDesktopHeader,
    useDesktopOverlay,
  } = layout;

  return (
    <div
      data-testid="workspace-header-title-group"
      className={cn("relative min-w-0 pb-0.5", useCompactDesktopHeader ? "space-y-0" : "space-y-0.5")}
      style={useDesktopOverlay ? { paddingLeft: `${MAC_OVERLAY_TITLE_OFFSET_PX}px` } : undefined}
    >
      {useDesktopOverlay ? (
        // Keep one large drag surface across the title block and lift the
        // back button above it so the whole passive header band can be grabbed.
        <WorkspaceHeaderDragRegion
          testId="workspace-header-title-group-drag-region"
          className={cn("absolute inset-0", workspaceHeaderStackingClassNames.dragRegion)}
        />
      ) : null}
      {showEyebrowInTitleGroup ? (
        <WorkspaceHeaderContextRow
          contentMotionPhase={contentMotionPhase}
          eyebrow={eyebrow}
          useDesktopOverlay={useDesktopOverlay}
        />
      ) : null}
      {isDesktopApp ? (
        <WorkspaceHeaderNavigationRow
          backLabel={backLabel}
          contentMotionPhase={contentMotionPhase}
          hasBackAction={hasBackAction}
          onBack={onBack}
          title={title}
          useDesktopOverlay={useDesktopOverlay}
        />
      ) : (
        <MotionText as="h1" phase={contentMotionPhase} variant="title">
          {title}
        </MotionText>
      )}
      {hasSubtitle ? (
        <WorkspaceHeaderSubtitle
          contentMotionPhase={contentMotionPhase}
          subtitle={subtitle}
          useDesktopOverlay={useDesktopOverlay}
        />
      ) : null}
    </div>
  );
}

type WorkspaceHeaderSingleRowProps = {
  actions: ReactNode;
  backLabel?: string;
  closeLabel: string;
  contentMotionPhase: MotionPhase;
  eyebrow?: string;
  layout: WorkspaceHeaderLayout;
  onBack?: () => void;
  onClose: () => void;
  subtitle?: string;
  title: string;
};

export function WorkspaceHeaderSingleRow({
  actions,
  backLabel,
  closeLabel,
  contentMotionPhase,
  eyebrow,
  layout,
  onBack,
  onClose,
  subtitle,
  title,
}: WorkspaceHeaderSingleRowProps) {
  const { hasBackAction, useDesktopOverlay } = layout;

  return (
    <div
      data-testid="workspace-header-body"
      className="@container/workspace-header relative flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1"
    >
      {useDesktopOverlay ? (
        // One drag surface spans the row; passive title content lets pointer
        // events fall through while the action cluster stays above it.
        <WorkspaceHeaderDragRegion
          testId="workspace-header-top-row-drag-region"
          className={cn("absolute inset-0", workspaceHeaderStackingClassNames.dragRegion)}
        />
      ) : null}
      <div
        data-testid="workspace-header-leading"
        className={cn(
          "relative flex min-w-[min(100%,9rem)] flex-1 items-baseline gap-x-2.5",
          workspaceHeaderStackingClassNames.passiveContent,
          useDesktopOverlay && MAC_OVERLAY_SINGLE_ROW_TITLE_OFFSET_CLASS_NAME,
          useDesktopOverlay && layerPointerEventClassNames.inert,
        )}
      >
        {hasBackAction ? (
          <WorkspaceHeaderBackButton
            className={cn(
              "relative shrink-0 self-center",
              workspaceHeaderStackingClassNames.interactiveControl,
              useDesktopOverlay && layerPointerEventClassNames.interactive,
            )}
            ariaLabel={backLabel}
            onClick={onBack}
          />
        ) : null}
        {eyebrow ? (
          <MotionText as="p" phase={contentMotionPhase} variant="eyebrow" className="shrink-0">
            {eyebrow}
          </MotionText>
        ) : null}
        <div
          data-testid="workspace-header-title-group"
          className="relative flex min-w-0 flex-1 items-baseline gap-x-2.5"
        >
          <MotionText as="h1" phase={contentMotionPhase} variant="title" className="shrink-0">
            {title}
          </MotionText>
          {subtitle ? (
            <MotionText
              as="p"
              phase={contentMotionPhase}
              variant="subtitle"
              testId="workspace-header-subtitle-content"
              className="min-w-0 max-w-none flex-1 truncate @max-[24rem]/workspace-header:overflow-visible @max-[24rem]/workspace-header:whitespace-normal @max-[24rem]/workspace-header:wrap-anywhere"
            >
              <span
                className={cn(
                  "pointer-events-none",
                  // Hovering the clipped account name must reach its title tooltip without
                  // turning the remaining flex space into a drag-blocking surface.
                  useDesktopOverlay && layerPointerEventClassNames.interactive,
                )}
                dir="auto"
                title={subtitle}
              >
                {subtitle}
              </span>
            </MotionText>
          ) : null}
        </div>
      </div>
      <WorkspaceHeaderActions actions={actions} closeLabel={closeLabel} onClose={onClose} />
    </div>
  );
}
