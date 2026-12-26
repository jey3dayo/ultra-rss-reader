import { Check, Undo2 } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { MOTION_CONTENT_SWAP_CLASS_NAME, MOTION_DATA_PHASE_ATTRIBUTE, MOTION_PHASE_ENTERING } from "@/constants/motion";
import { DecisionButton, DeleteButton, LabelChip } from "@/design-system";
import type { SubscriptionActionRail as SubscriptionActionRailModel } from "@/lib/subscriptions/subscriptions-index";

const DECISION_PRESENTATION = {
  keep: { intent: "keep", Icon: Check },
  unkeep: { intent: "neutral", Icon: Undo2 },
} as const;

function KeptStatusRow({ chipLabel, effectLabel }: { chipLabel: string; effectLabel: string }) {
  return (
    <div data-testid="subscriptions-detail-kept-status" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <LabelChip tone="neutral" size="compact">
        {chipLabel}
      </LabelChip>
      <p className="min-w-0 text-xs text-foreground-soft">{effectLabel}</p>
    </div>
  );
}

/**
 * A decision click arms this handoff so the rail mounted for the repaired
 * selection can take over focus. It is armed on every decision click and
 * consumed by the next rail mount; when the row stays put, the decision
 * change below disarms it instead.
 */
export type SubscriptionRailFocusHandoff = {
  fromFeedId: string;
  focusWasInRail: boolean;
};

export type SubscriptionActionRailProps = {
  actionRail: SubscriptionActionRailModel;
  feedId: string;
  focusHandoffRef: RefObject<SubscriptionRailFocusHandoff | null>;
  editButtonRef: RefObject<HTMLButtonElement | null>;
};

// Every child keeps a fixed key and component type across states, so the decision button keeps its DOM node and focus.
export function SubscriptionActionRail({
  actionRail,
  feedId,
  focusHandoffRef,
  editButtonRef,
}: SubscriptionActionRailProps) {
  const { decision } = actionRail;
  const decisionRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const presentation = decision ? DECISION_PRESENTATION[decision.kind] : null;
  const decisionKind = decision?.kind ?? null;
  const previousDecisionKindRef = useRef(decisionKind);

  // When a decision removes the selected row, selection repair mounts a rail
  // for the next row. Take focus over only when the click came from a focused
  // rail and nothing else has claimed focus since (a live focus target means
  // the user has already moved on, e.g. to the filter bar after emptying the
  // list). The target is the same role: the decision button when the new row
  // has one, otherwise the edit button beside the feed name.
  useLayoutEffect(() => {
    const handoff = focusHandoffRef.current;
    if (!handoff) {
      return;
    }
    focusHandoffRef.current = null;
    if (!handoff.focusWasInRail || handoff.fromFeedId === feedId) {
      return;
    }
    const activeElement = document.activeElement;
    if (activeElement !== null && activeElement !== document.body) {
      return;
    }
    (decisionRef.current ?? editButtonRef.current)?.focus();
  }, [editButtonRef, feedId, focusHandoffRef]);

  // A decision that keeps the row selected flips the decision in place
  // (keep <-> unkeep, or the decision disappears). That settles the click, so
  // the armed handoff must not leak into a later, unrelated rail mount.
  useEffect(() => {
    if (previousDecisionKindRef.current === decisionKind) {
      return;
    }
    previousDecisionKindRef.current = decisionKind;
    if (focusHandoffRef.current?.fromFeedId === feedId) {
      focusHandoffRef.current = null;
    }
  }, [decisionKind, feedId, focusHandoffRef]);

  const handleDecisionClick = () => {
    if (!decision) {
      return;
    }
    // Record focus before the evacuation below moves it: the handoff only
    // applies when the decision was driven from a focused rail.
    const activeElement = document.activeElement;
    focusHandoffRef.current = {
      fromFeedId: feedId,
      focusWasInRail:
        activeElement !== null && (activeElement === decisionRef.current || activeElement === deleteRef.current),
    };
    if (!decision.remainsAfterClick) {
      editButtonRef.current?.focus();
    }
    decision.onClick();
  };

  return (
    <div
      data-testid="subscriptions-detail-action-rail"
      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
      className={`${MOTION_CONTENT_SWAP_CLASS_NAME} flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[color:var(--subscriptions-pane-divider)] px-4 py-3 sm:px-5`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {decision?.kind === "unkeep" ? (
          <KeptStatusRow key="kept-status" chipLabel={decision.keptChipLabel} effectLabel={decision.keptEffectLabel} />
        ) : null}
        {decision && presentation ? (
          <DecisionButton
            key="decision"
            ref={decisionRef}
            intent={presentation.intent}
            size="sm"
            aria-label={decision.label}
            onClick={handleDecisionClick}
          >
            <presentation.Icon className="size-3.5" aria-hidden="true" />
            {decision.label}
          </DecisionButton>
        ) : null}
      </div>
      <DeleteButton
        key="delete"
        ref={deleteRef}
        variant="ghost"
        size="sm"
        className="ml-auto shrink-0"
        onClick={actionRail.onDelete}
      >
        {actionRail.deleteLabel}
      </DeleteButton>
    </div>
  );
}
