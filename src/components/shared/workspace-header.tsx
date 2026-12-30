import { cn } from "cn";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import type { PlatformInfo } from "@/api/schemas";
import { Button } from "@/components/ui/button";
import { MOTION_PHASE_ENTERING, MOTION_PHASE_STEADY, type MotionPhase } from "@/constants";
import { hasTauriRuntime, shouldUseDesktopOverlayTitlebar } from "@/lib/window/window-chrome";
import { usePlatformStore } from "@/stores/platform-store";
import {
  WorkspaceHeaderDragRegion,
  type WorkspaceHeaderLayout,
  type WorkspaceHeaderLayoutMode,
  WorkspaceHeaderSingleRow,
  WorkspaceHeaderTitleGroup,
  WorkspaceHeaderTopRow,
} from "./workspace-header-parts";

export type { WorkspaceHeaderLayoutMode } from "./workspace-header-parts";

type WorkspaceHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  closeLabel: string;
  onClose: () => void;
  actions?: ReactNode;
  layout?: WorkspaceHeaderLayoutMode;
};

const MAC_OVERLAY_DRAG_REGION_WIDTH = 72;

const workspaceHeaderActionClassName =
  "rounded-md font-sans text-(length:--font-size-sm) font-normal text-foreground-soft hover:bg-[var(--workspace-header-action-surface)] hover:text-foreground active:bg-[var(--workspace-header-action-surface)]";

type WorkspaceHeaderActionButtonProps = Omit<ComponentProps<typeof Button>, "size" | "variant"> & {
  presentation?: "icon" | "text";
};

export function WorkspaceHeaderActionButton({
  className,
  presentation = "icon",
  style,
  ...props
}: WorkspaceHeaderActionButtonProps) {
  return (
    <Button
      variant="ghost"
      size={presentation === "icon" ? "icon-lg" : "lg"}
      className={cn(workspaceHeaderActionClassName, presentation === "icon" ? "px-0" : "px-3", className)}
      style={style}
      {...props}
    />
  );
}

function deriveWorkspaceHeaderLayout({
  platformKind,
  eyebrow,
  subtitle,
  backLabel,
  onBack,
  layoutMode,
}: {
  platformKind: PlatformInfo["kind"];
  eyebrow?: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  layoutMode: WorkspaceHeaderLayoutMode;
}): WorkspaceHeaderLayout {
  const hasRuntime = hasTauriRuntime();
  const isBrowserPreview = !hasRuntime;
  const useDesktopOverlay = shouldUseDesktopOverlayTitlebar({
    platformKind,
    hasTauriRuntime: hasRuntime,
  });
  const hasBackAction = Boolean(backLabel && onBack);
  const hasEyebrow = Boolean(eyebrow);
  const hasSubtitle = Boolean(subtitle);
  const isDesktopApp = hasRuntime;
  const useCompactDesktopHeader = isDesktopApp && !useDesktopOverlay;

  return {
    hasBackAction,
    hasSubtitle,
    isBrowserPreview,
    isDesktopApp,
    layoutMode,
    showEyebrowInTopRow: hasEyebrow && (isBrowserPreview || useCompactDesktopHeader),
    showEyebrowInTitleGroup: hasEyebrow && isDesktopApp && !useCompactDesktopHeader,
    useCompactDesktopHeader,
    useDesktopOverlay,
  };
}

export function WorkspaceHeader({
  eyebrow,
  title,
  subtitle,
  backLabel,
  onBack,
  closeLabel,
  onClose,
  actions = null,
  layout: layoutMode = "stacked",
}: WorkspaceHeaderProps) {
  const platformKind = usePlatformStore((state) => state.platform.kind);
  const layout = deriveWorkspaceHeaderLayout({ platformKind, eyebrow, subtitle, backLabel, onBack, layoutMode });
  const contentKey = `${eyebrow ?? ""}::${title}::${subtitle ?? ""}`;
  const previousContentKeyRef = useRef(contentKey);
  const [contentMotionPhase, setContentMotionPhase] = useState<MotionPhase>(MOTION_PHASE_STEADY);

  useEffect(() => {
    if (previousContentKeyRef.current === contentKey) {
      return;
    }

    previousContentKeyRef.current = contentKey;
    setContentMotionPhase(MOTION_PHASE_ENTERING);

    let resetHandle = 0;
    const frameHandle = requestAnimationFrame(() => {
      resetHandle = requestAnimationFrame(() => {
        setContentMotionPhase(MOTION_PHASE_STEADY);
      });
    });

    return () => {
      cancelAnimationFrame(frameHandle);
      cancelAnimationFrame(resetHandle);
    };
  }, [contentKey]);

  return (
    <div
      className={cn(
        "relative border-b border-border/70 px-4 backdrop-blur-sm sm:px-5",
        layout.useCompactDesktopHeader ? "py-1 sm:py-1" : "py-1.5 sm:py-1.5",
      )}
      style={{ backgroundColor: "var(--workspace-header-surface)" }}
    >
      {layout.useDesktopOverlay ? (
        <WorkspaceHeaderDragRegion
          testId="workspace-header-drag-region"
          className="absolute inset-y-0 left-0"
          style={{ width: `${MAC_OVERLAY_DRAG_REGION_WIDTH}px` }}
        />
      ) : null}
      {layout.layoutMode === "single-row" ? (
        <WorkspaceHeaderSingleRow
          actions={actions}
          backLabel={backLabel}
          closeLabel={closeLabel}
          contentMotionPhase={contentMotionPhase}
          eyebrow={eyebrow}
          layout={layout}
          onBack={onBack}
          onClose={onClose}
          subtitle={subtitle}
          title={title}
        />
      ) : (
        <div data-testid="workspace-header-body" className="flex flex-col gap-1">
          <WorkspaceHeaderTopRow
            actions={actions}
            backLabel={backLabel}
            closeLabel={closeLabel}
            contentMotionPhase={contentMotionPhase}
            eyebrow={eyebrow}
            layout={layout}
            onBack={onBack}
            onClose={onClose}
          />
          <WorkspaceHeaderTitleGroup
            backLabel={backLabel}
            contentMotionPhase={contentMotionPhase}
            eyebrow={eyebrow}
            layout={layout}
            onBack={onBack}
            subtitle={subtitle}
            title={title}
          />
        </div>
      )}
    </div>
  );
}
