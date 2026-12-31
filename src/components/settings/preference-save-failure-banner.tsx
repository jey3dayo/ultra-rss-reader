import { cn } from "cn";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import {
  SETTINGS_PANE_INSET_CLASS,
  SETTINGS_PANE_SCROLLBAR_GUTTER_CLASS,
} from "@/components/settings/shared/settings-surface";
import { SurfaceCard } from "@/design-system";

type PreferenceSaveFailureBannerProps = {
  message: string;
  retryLabel: string;
  onRetry: () => void;
};

export function PreferenceSaveFailureBanner({ message, retryLabel, onRetry }: PreferenceSaveFailureBannerProps) {
  return (
    <div className={cn("shrink-0 pt-4 pb-4", SETTINGS_PANE_INSET_CLASS, SETTINGS_PANE_SCROLLBAR_GUTTER_CLASS)}>
      <SurfaceCard
        variant="info"
        tone="danger"
        padding="compact"
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <p className="min-w-0 flex-1 text-sm leading-[1.5]">{message}</p>
        <SettingsActionButton type="button" size="standalone" tone="content" onClick={onRetry}>
          {retryLabel}
        </SettingsActionButton>
      </SurfaceCard>
    </div>
  );
}
