import { cn } from "cn";
import { Clock, Plus, RefreshCw } from "lucide-react";
import { useEffect, useReducer, useRef } from "react";
import { IconToolbarButton } from "@/design-system";

export type SidebarHeaderProps = {
  onSync: () => void;
  onAddFeed: () => void;
  syncButtonLabel: string;
  syncTooltipLabel?: string;
  syncButtonText: string;
  addFeedButtonLabel: string;
  addFeedButtonText: string;
  displayState: SidebarHeaderDisplayState;
  syncState: SidebarHeaderSyncState;
  actionAvailability?: SidebarHeaderActionAvailability;
};

type SidebarHeaderDisplayState = {
  layout: "desktop" | "mobile";
  titlebar: "standard" | "desktop-overlay";
};

type SidebarHeaderSyncState = {
  status: "idle" | "syncing" | "cooldown";
};

type SidebarHeaderActionAvailability = {
  addFeed: "available" | "disabled";
};

const ACCEPTED_SYNC_SPIN_MS = 1_000;

type SidebarHeaderState = {
  isFeedbackSpinning: boolean;
};

type SidebarHeaderAction = { type: "set-feedback-spinning"; value: boolean };

const initialSidebarHeaderState: SidebarHeaderState = {
  isFeedbackSpinning: false,
};

function sidebarHeaderReducer(state: SidebarHeaderState, action: SidebarHeaderAction): SidebarHeaderState {
  switch (action.type) {
    case "set-feedback-spinning":
      return { ...state, isFeedbackSpinning: action.value };
    default:
      return state;
  }
}

export function SidebarHeaderView({
  onSync,
  onAddFeed,
  syncButtonLabel,
  syncTooltipLabel,
  syncButtonText,
  addFeedButtonLabel,
  addFeedButtonText,
  displayState,
  syncState,
  actionAvailability,
}: SidebarHeaderProps) {
  const [state, dispatch] = useReducer(sidebarHeaderReducer, initialSidebarHeaderState);
  const { isFeedbackSpinning } = state;
  const isMobile = displayState.layout === "mobile";
  const useDesktopOverlay = displayState.titlebar === "desktop-overlay";
  const isSyncing = syncState.status === "syncing";
  const isSyncCoolingDown = syncState.status === "cooldown";
  const isAddFeedDisabled = actionAvailability?.addFeed === "disabled";
  const feedbackSpinTimerRef = useRef<number | null>(null);
  const headerActionButtonClassName =
    "hover:bg-transparent hover:text-sidebar-foreground active:bg-transparent active:text-sidebar-foreground md:px-0";
  const mobileHeaderActionButtonClassName = "h-11 min-w-11 gap-1.5 px-3 text-xs font-medium";

  useEffect(() => {
    return () => {
      if (feedbackSpinTimerRef.current) {
        window.clearTimeout(feedbackSpinTimerRef.current);
      }
    };
  }, []);

  const startFeedbackSpin = (durationMs: number) => {
    dispatch({ type: "set-feedback-spinning", value: true });

    if (feedbackSpinTimerRef.current) {
      window.clearTimeout(feedbackSpinTimerRef.current);
    }

    feedbackSpinTimerRef.current = window.setTimeout(() => {
      dispatch({ type: "set-feedback-spinning", value: false });
      feedbackSpinTimerRef.current = null;
    }, durationMs);
  };

  const handleSyncClick = () => {
    if (isSyncing || isSyncCoolingDown) {
      onSync();
      return;
    }

    startFeedbackSpin(ACCEPTED_SYNC_SPIN_MS);
    onSync();
  };

  return (
    <div
      className={cn(
        "flex h-12 items-center justify-between border-b border-border/70 bg-[var(--workspace-header-surface)] px-4 backdrop-blur-sm",
        useDesktopOverlay && "pl-20",
      )}
    >
      <div data-tauri-drag-region aria-hidden="true" className="h-full min-w-0 flex-1" />
      <div className="flex items-center gap-2">
        <IconToolbarButton
          label={syncButtonLabel}
          tooltipLabel={syncTooltipLabel ?? syncButtonLabel}
          onClick={handleSyncClick}
          ariaBusy={isSyncing}
          ariaDisabled={isSyncCoolingDown}
          allowAriaDisabledClick={true}
          className={cn(
            headerActionButtonClassName,
            isMobile && mobileHeaderActionButtonClassName,
            isSyncCoolingDown && "text-[var(--sidebar-foreground-muted)] hover:text-[var(--sidebar-foreground-muted)]",
          )}
        >
          {isSyncCoolingDown ? (
            <Clock aria-hidden="true" className="size-4" />
          ) : (
            <RefreshCw
              aria-hidden="true"
              className={cn("size-4", (isSyncing || isFeedbackSpinning) && "animate-spin motion-reduce:animate-none")}
            />
          )}
          {isMobile && <span>{syncButtonText}</span>}
        </IconToolbarButton>
        <IconToolbarButton
          label={addFeedButtonLabel}
          onClick={onAddFeed}
          disabled={isAddFeedDisabled}
          className={cn(headerActionButtonClassName, isMobile && mobileHeaderActionButtonClassName)}
        >
          <Plus className="size-4" />
          {isMobile && <span>{addFeedButtonText}</span>}
        </IconToolbarButton>
      </div>
    </div>
  );
}
