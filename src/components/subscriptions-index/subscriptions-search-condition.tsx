import { Folder, Globe } from "lucide-react";
import { Button, FeedTagIcon } from "@/design-system";

export type SubscriptionsSearchCondition = {
  label: string;
  clearLabel: string;
  onClear: () => void;
};

export type SubscriptionsActiveCondition = {
  key: string;
  kind: "folder" | "host" | "tag";
  kindLabel: string;
  label: string;
};

function ActiveConditionIcon({ kind }: { kind: SubscriptionsActiveCondition["kind"] }) {
  if (kind === "folder") {
    return <Folder aria-hidden="true" className="size-3.5 shrink-0" />;
  }
  if (kind === "host") {
    return <Globe aria-hidden="true" className="size-3.5 shrink-0" />;
  }
  return <FeedTagIcon className="size-3.5" />;
}

export function SubscriptionsActiveConditionsView({
  ariaLabel,
  conditions,
  clearLabel,
  onClear,
}: {
  ariaLabel: string;
  conditions: readonly SubscriptionsActiveCondition[];
  clearLabel: string;
  onClear: () => void;
}) {
  if (conditions.length === 0) {
    return null;
  }

  return (
    <fieldset
      data-testid="subscriptions-active-conditions"
      aria-label={ariaLabel}
      className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-0 p-0"
    >
      {conditions.map((condition) => (
        <span
          key={condition.key}
          data-testid="subscriptions-active-condition"
          className="inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-surface-1/72 px-2.5 text-(length:--font-size-xs) leading-none text-foreground-soft"
        >
          <ActiveConditionIcon kind={condition.kind} />
          <span className="sr-only">{condition.kindLabel}: </span>
          <span className="min-w-0 truncate" title={condition.label}>
            {condition.label}
          </span>
        </span>
      ))}
      <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={onClear}>
        {clearLabel}
      </Button>
    </fieldset>
  );
}

export function SubscriptionsSearchConditionView({
  condition,
}: {
  condition: SubscriptionsSearchCondition | null | undefined;
}) {
  if (!condition) {
    return null;
  }

  return (
    <div
      data-testid="subscriptions-search-condition"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border/60 bg-surface-1/58 px-3.5 py-2.5 text-sm"
    >
      <p role="status" className="min-w-0 flex-1 text-foreground-soft">
        {condition.label}
      </p>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={condition.onClear}>
          {condition.clearLabel}
        </Button>
      </div>
    </div>
  );
}
