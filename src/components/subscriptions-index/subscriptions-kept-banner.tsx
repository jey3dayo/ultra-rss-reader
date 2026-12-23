import { Button } from "@/design-system";

export type SubscriptionsKeptReset = {
  label: string;
  scopeLabel: string;
  onReset: () => void;
};

export type SubscriptionsKeptBanner = {
  message: string | null;
  toggle: { label: string; onClick: () => void } | null;
  reset: SubscriptionsKeptReset | null;
};

export function SubscriptionsKeptBannerView({ banner }: { banner: SubscriptionsKeptBanner | null | undefined }) {
  if (!banner?.toggle) {
    return null;
  }

  return (
    <div data-testid="subscriptions-kept-banner" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.72rem]">
      <p role="status" className="min-w-0 text-foreground-soft">
        {banner.message}
      </p>
      <Button type="button" variant="ghost" size="sm" onClick={banner.toggle.onClick}>
        {banner.toggle.label}
      </Button>
    </div>
  );
}
