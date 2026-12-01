import { cn } from "cn";
import { Moon, Rss, Settings, Sun } from "lucide-react";
import { iconControlSizeVariants, SidebarFooterActionButton, TooltipProvider } from "@/design-system";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";

type SidebarFooterActionsViewProps = {
  subscriptionsIndexLabel: string;
  subscriptionsIndexShortLabel: string;
  /** Present only while a feed has a fetch error; it adds that state to a label without a count. */
  formatSubscriptionsIndexFetchErrors?: ((label: string) => string) | null;
  settingsLabel: string;
  themeToggleLabel: string;
  onOpenSubscriptionsIndex: () => void;
  onOpenSettings: () => void;
};

export function SidebarFooterActions({
  subscriptionsIndexLabel,
  subscriptionsIndexShortLabel,
  formatSubscriptionsIndexFetchErrors = null,
  settingsLabel,
  themeToggleLabel,
  onOpenSubscriptionsIndex,
  onOpenSettings,
}: SidebarFooterActionsViewProps) {
  const theme = usePreferencesStore((state) => resolvePreferenceValue(state.prefs, "theme"));
  const setPref = usePreferencesStore((state) => state.setPref);
  const isDarkTheme = theme === "dark";
  const iconButtonClassName = cn(iconControlSizeVariants(), "px-0");
  const subscriptionsButtonClassName =
    "mr-auto min-w-0 max-w-[calc(100%-4.5rem)] justify-start gap-1.5 px-2 text-[0.86rem] font-medium";
  const subscriptionsLabel =
    subscriptionsIndexShortLabel === subscriptionsIndexLabel
      ? subscriptionsIndexLabel
      : `${subscriptionsIndexShortLabel}: ${subscriptionsIndexLabel}`;
  const withFetchErrors = formatSubscriptionsIndexFetchErrors ?? ((label: string) => label);

  return (
    <TooltipProvider>
      <div className="flex min-h-11 items-center gap-1.5 border-t border-[var(--sidebar-frame-border)] bg-[var(--sidebar-frame-solid-surface)] px-2">
        <SidebarFooterActionButton
          label={withFetchErrors(subscriptionsLabel)}
          tooltipLabel={withFetchErrors(subscriptionsIndexLabel)}
          onClick={onOpenSubscriptionsIndex}
          className={subscriptionsButtonClassName}
        >
          <span className="relative shrink-0">
            <Rss className="size-4" />
            {formatSubscriptionsIndexFetchErrors && (
              <span
                aria-hidden="true"
                data-testid="sidebar-subscriptions-fetch-error-indicator"
                className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-state-warning-foreground ring-2 ring-[var(--sidebar-frame-solid-surface)]"
              />
            )}
          </span>
          <span className="min-w-0 truncate">{subscriptionsIndexShortLabel}</span>
        </SidebarFooterActionButton>
        <SidebarFooterActionButton
          label={themeToggleLabel}
          tooltipLabel={themeToggleLabel}
          onClick={() => setPref("theme", isDarkTheme ? "light" : "dark")}
          className={iconButtonClassName}
        >
          {isDarkTheme ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </SidebarFooterActionButton>
        <SidebarFooterActionButton
          label={settingsLabel}
          tooltipLabel={settingsLabel}
          onClick={onOpenSettings}
          className={iconButtonClassName}
        >
          <Settings className="size-4" />
        </SidebarFooterActionButton>
      </div>
    </TooltipProvider>
  );
}
