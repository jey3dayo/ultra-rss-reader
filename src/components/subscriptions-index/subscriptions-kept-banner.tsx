import { useId } from "react";
import { Button } from "@/design-system";

export type SubscriptionsKeptBanner = {
  message: string | null;
  resetScopeLabel: string;
  toggle: { label: string; onClick: () => void } | null;
  resetLabel: string;
  onReset: () => void;
};

export function SubscriptionsKeptBannerView({ banner }: { banner: SubscriptionsKeptBanner | null | undefined }) {
  const resetScopeId = useId();
  if (!banner) {
    return null;
  }

  return (
    <div data-testid="subscriptions-kept-banner" className="flex flex-col gap-1 text-[0.72rem]">
      {banner.toggle ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p role="status" className="min-w-0 text-foreground-soft">
            {banner.message}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={banner.toggle.onClick}>
            {banner.toggle.label}
          </Button>
        </div>
      ) : null}
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border/55 pt-1">
        <p id={resetScopeId} role={banner.toggle ? undefined : "status"} className="min-w-0 text-foreground-soft">
          {banner.resetScopeLabel}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="multiline"
          className="text-[0.8rem]"
          aria-describedby={resetScopeId}
          onClick={banner.onReset}
        >
          {banner.resetLabel}
        </Button>
      </div>
    </div>
  );
}
