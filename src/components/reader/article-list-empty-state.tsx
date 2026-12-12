import { cva } from "class-variance-authority";
import { cn } from "cn";
import { Inbox } from "lucide-react";
import { FirstRunChoices } from "./article-empty-state-view";
import type { useReaderPassiveLayoutCard } from "./hooks/use-reader-passive-layout-context";
import { ReaderPassiveActionButton } from "./reader-passive-action-button";
import {
  ReaderPassiveCard,
  readerListPassiveCardOffsetClassName,
  readerPassiveCardClassName,
  readerPassiveCardPaddingClassName,
} from "./reader-passive-card";

export type ArticleListEmptyStateVariant = "default" | "setup" | "first-run";

type PassiveCard = ReturnType<typeof useReaderPassiveLayoutCard>;

type ArticleListEmptyStateProps = {
  variant: ArticleListEmptyStateVariant;
  passiveCard: PassiveCard;
  message: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
};

type EmptyStateContentProps = Pick<ArticleListEmptyStateProps, "message" | "description" | "actionLabel" | "onAction">;

function EmptyStateAction({ actionLabel, onAction }: Pick<EmptyStateContentProps, "actionLabel" | "onAction">) {
  if (!actionLabel || !onAction) {
    return null;
  }
  return (
    <ReaderPassiveActionButton variant="outline" size="sm" className="mt-5" onClick={onAction}>
      {actionLabel}
    </ReaderPassiveActionButton>
  );
}

function ArticleListSetupEmptyCard({ message, description, actionLabel, onAction }: EmptyStateContentProps) {
  return (
    <ReaderPassiveCard className="w-full max-w-sm rounded-md border border-border/65 bg-surface-1/48 px-7 py-6 text-left shadow-elevation-1 dark:border-border/75 dark:bg-surface-2/50 dark:shadow-none">
      <p className="text-base font-medium leading-6 tracking-[-0.01em] text-foreground">{message}</p>
      {description ? <p className="mt-2 text-sm leading-6 text-foreground-soft">{description}</p> : null}
      <EmptyStateAction actionLabel={actionLabel} onAction={onAction} />
    </ReaderPassiveCard>
  );
}

function resolveDefaultCardStyle(passiveCard: PassiveCard) {
  if (!passiveCard.enabled) {
    return undefined;
  }
  return passiveCard.isMeasured ? { marginTop: passiveCard.offsetPx } : { visibility: "hidden" as const };
}

function ArticleListDefaultEmptyCard({
  passiveCard,
  message,
  description,
  actionLabel,
  onAction,
}: EmptyStateContentProps & { passiveCard: PassiveCard }) {
  return (
    <div
      ref={passiveCard.cardRef}
      className={cn(
        "flex w-full max-w-[17rem] flex-col items-center text-center",
        readerPassiveCardClassName,
        readerPassiveCardPaddingClassName,
        !passiveCard.enabled && readerListPassiveCardOffsetClassName,
      )}
      style={resolveDefaultCardStyle(passiveCard)}
      data-testid="article-list-empty-state"
      data-passive-layout-mode={passiveCard.enabled ? passiveCard.mode : undefined}
    >
      <Inbox aria-hidden="true" className="size-9 text-foreground-soft/60" strokeWidth={1.5} />
      <p className="mt-3 text-base font-semibold leading-tight tracking-[-0.01em] text-foreground">{message}</p>
      {description ? <p className="mt-1.5 text-sm leading-6 text-foreground-soft">{description}</p> : null}
      <EmptyStateAction actionLabel={actionLabel} onAction={onAction} />
    </div>
  );
}

const emptyStateContainerVariants = cva("", {
  variants: {
    variant: {
      setup: "flex h-full items-center justify-center p-6",
      default: "flex justify-center",
    },
    passiveCard: {
      true: "",
      false: "",
    },
  },
  compoundVariants: [
    { variant: "default", passiveCard: true, className: "px-6 pb-6" },
    { variant: "default", passiveCard: false, className: "h-full items-center p-6" },
  ],
});

export function ArticleListEmptyState({ variant, passiveCard, ...content }: ArticleListEmptyStateProps) {
  if (variant === "first-run") {
    return (
      <div className="flex min-h-full flex-col">
        <FirstRunChoices animateCardEntrance={false} />
      </div>
    );
  }

  return (
    <div className={emptyStateContainerVariants({ variant, passiveCard: passiveCard.enabled })}>
      {variant === "setup" ? (
        <ArticleListSetupEmptyCard {...content} />
      ) : (
        <ArticleListDefaultEmptyCard passiveCard={passiveCard} {...content} />
      )}
    </div>
  );
}
