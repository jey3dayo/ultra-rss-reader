import { cn } from "cn";
import { ChevronRight, GripVertical, Pencil, Trash2 } from "lucide-react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTagListDrag } from "@/components/settings/hooks/use-tag-list-drag";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_LIST_ROW_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import { SurfaceCard } from "@/design-system";
import { buildTagOrderAfterDrop, buildTagOrderAfterMove } from "@/lib/tag/tag-order";
import type { TagViewItem } from "@/lib/tags.types";

type TagsSettingsListItem = TagViewItem & { countLabel?: string };

type TagsSettingsViewProps = {
  title: string;
  feedTagsHint: string;
  savedHeading: string;
  emptyState: string;
  loadPending?: boolean;
  loadFailureState?: string | null;
  retryLoad?: () => Promise<boolean> | undefined;
  before?: ReactNode;
  createForm?: ReactNode;
  actionsDisabled?: boolean;
  tags: TagsSettingsListItem[];
  editAriaLabel: (name: string) => string;
  deleteAriaLabel: (name: string) => string;
  onEdit: (tagId: string) => void;
  onDelete: (tagId: string) => void;
  onOpenSubscriptions?: (tagId: string) => void;
  subscriptionCountAriaLabel?: (tag: TagsSettingsListItem) => string;
  onReorder?: (orderedIds: readonly string[]) => Promise<boolean>;
  reordering?: boolean;
  reorderFailure?: { message: string; orderedIds: readonly string[] } | null;
  onRetryReorder?: (orderedIds: readonly string[]) => void;
};

export function TagsSettingsView({
  title,
  feedTagsHint,
  savedHeading,
  emptyState,
  loadPending,
  loadFailureState,
  retryLoad,
  before,
  createForm,
  actionsDisabled,
  tags,
  editAriaLabel,
  deleteAriaLabel,
  onEdit,
  onDelete,
  onOpenSubscriptions,
  subscriptionCountAriaLabel,
  onReorder,
  reordering = false,
  reorderFailure = null,
  onRetryReorder,
}: TagsSettingsViewProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const ready = !loadPending && !loadFailureState;
  const [liveRegionMessage, setLiveRegionMessage] = useState<string | null>(null);
  const pendingFocusTagIdRef = useRef<string | null>(null);
  const lastReorderTagIdRef = useRef<string | null>(null);
  const retryButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingRetryFocusRef = useRef(false);
  const tagIds = tags.map((tag) => tag.id);
  const canReorder = Boolean(onReorder) && !actionsDisabled && !reordering && tags.length > 1;
  const canRetryReorder = reorderFailure !== null && hasMatchingTagIds(reorderFailure.orderedIds, tagIds);

  const { listRef, draggedId, insertionIndex, handlePointerDown } = useTagListDrag({
    enabled: canReorder,
    itemIds: tagIds,
    onDrop: (tagId, targetIndex) => {
      if (!onReorder) return;
      const result = buildTagOrderAfterDrop(tagIds, tagId, targetIndex);
      if (!result) return;
      const movedTag = tags.find((tag) => tag.id === tagId);
      pendingFocusTagIdRef.current = tagId;
      lastReorderTagIdRef.current = tagId;
      void onReorder(result.orderedIds).then((saved) => {
        if (!saved || !movedTag) return;
        setLiveRegionMessage(
          t("tag_manage.reorder_moved", {
            name: movedTag.name,
            position: result.position,
            total: tags.length,
          }),
        );
      });
    },
  });

  useLayoutEffect(() => {
    const tagId = pendingFocusTagIdRef.current;
    if (!tagId) return;
    if (!tags.some((tag) => tag.id === tagId)) {
      pendingFocusTagIdRef.current = null;
      return;
    }
    if (!canReorder) return;
    const handle = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-tag-reorder-handle]") ?? []).find(
      (item) => item.dataset.tagReorderHandle === tagId,
    );
    if (!handle) return;
    pendingFocusTagIdRef.current = null;
    handle.focus({ preventScroll: true });
  }, [canReorder, listRef, tags]);

  useLayoutEffect(() => {
    if (pendingRetryFocusRef.current && !reordering) {
      if (reorderFailure) {
        const button = retryButtonRef.current;
        if (button && !button.disabled) {
          pendingRetryFocusRef.current = false;
          button.focus({ preventScroll: true });
        }
      } else {
        pendingRetryFocusRef.current = false;
        focusTagReorderHandle(listRef, lastReorderTagIdRef.current);
      }
    }
  }, [listRef, reorderFailure, reordering]);

  const handleRetryReorder = () => {
    if (!reorderFailure || !canRetryReorder || !onRetryReorder) return;
    pendingRetryFocusRef.current = true;
    onRetryReorder(reorderFailure.orderedIds);
  };

  const handleRefreshReorder = async () => {
    if (!retryLoad) return;
    const reloadButton = retryButtonRef.current;
    const outcome = retryLoad();
    if (!(outcome instanceof Promise)) return;
    const succeeded = await outcome;
    const canRestoreFocus = () => {
      const active = document.activeElement;
      return active === reloadButton || active === document.body || active === null;
    };
    if (!succeeded) {
      const button = retryButtonRef.current;
      if (button && !button.disabled && canRestoreFocus()) button.focus({ preventScroll: true });
      return;
    }
    requestAnimationFrame(() => {
      if (canRestoreFocus()) focusTagReorderHandle(listRef, lastReorderTagIdRef.current);
    });
  };

  const handleReorderKeyDown = (tag: TagsSettingsListItem, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!canReorder || !onReorder || draggedId !== null) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const direction = event.key === "ArrowUp" ? "up" : "down";
    const result = buildTagOrderAfterMove(tagIds, tag.id, direction);
    if (!result) return;
    event.preventDefault();
    event.stopPropagation();
    pendingFocusTagIdRef.current = tag.id;
    lastReorderTagIdRef.current = tag.id;
    void onReorder(result.orderedIds).then((saved) => {
      if (!saved) return;
      setLiveRegionMessage(
        t("tag_manage.reorder_moved", {
          name: tag.name,
          position: result.position,
          total: tags.length,
        }),
      );
    });
  };

  return (
    <SettingsContentLayout
      title={title}
      subtitle={feedTagsHint}
      titleLayout="stacked-left"
      outerTestId="tags-settings-root"
    >
      <div role="status" aria-live="polite" className="sr-only">
        {liveRegionMessage}
      </div>
      <div className="space-y-5">
        {before}
        {createForm}
        <SettingsSection
          heading={savedHeading}
          headingAccessory={
            ready ? (
              <span className="text-xs tabular-nums text-foreground-muted">
                {t("tag_manage.count", { count: tags.length })}
              </span>
            ) : undefined
          }
          surface="flat"
          className={SETTINGS_SECTION_PADDING_CLASS}
        >
          {reorderFailure ? (
            <TagReorderFailureBanner
              failure={reorderFailure}
              canRetry={canRetryReorder}
              retryDisabled={reordering || Boolean(actionsDisabled) || reorderFailure.orderedIds.length === 0}
              retryButtonRef={retryButtonRef}
              onRetry={handleRetryReorder}
              onRefresh={retryLoad ? handleRefreshReorder : undefined}
              refreshDisabled={loadPending}
            />
          ) : null}
          {loadFailureState ? (
            <div className="flex flex-wrap items-center gap-2">
              <SettingsErrorCard message={loadFailureState} />
              {retryLoad && (
                <SettingsActionButton
                  onClick={() => {
                    void retryLoad();
                  }}
                  disabled={loadPending}
                >
                  {t("tag_manage.reload")}
                </SettingsActionButton>
              )}
            </div>
          ) : loadPending ? (
            <p role="status" className="text-sm text-foreground-soft">
              {tc("loading")}
            </p>
          ) : tags.length === 0 ? (
            <p className="text-sm text-foreground-soft">{emptyState}</p>
          ) : (
            <ul ref={listRef} className="@container/managed-tags m-0 list-none p-0">
              {tags.map((tag, index) => (
                <TagSettingsRow
                  key={tag.id}
                  tag={tag}
                  index={index}
                  tagsLength={tags.length}
                  draggedId={draggedId}
                  insertionIndex={insertionIndex}
                  canReorder={canReorder}
                  actionsDisabled={actionsDisabled}
                  editAriaLabel={editAriaLabel}
                  deleteAriaLabel={deleteAriaLabel}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  onOpenSubscriptions={onOpenSubscriptions}
                  subscriptionCountAriaLabel={subscriptionCountAriaLabel}
                  onPointerDown={handlePointerDown}
                  onKeyDown={handleReorderKeyDown}
                />
              ))}
            </ul>
          )}
        </SettingsSection>
      </div>
    </SettingsContentLayout>
  );
}

function TagReorderFailureBanner({
  failure,
  canRetry,
  retryDisabled,
  retryButtonRef,
  onRetry,
  onRefresh,
  refreshDisabled,
}: {
  failure: { message: string; orderedIds: readonly string[] };
  canRetry: boolean;
  retryDisabled: boolean;
  retryButtonRef: RefObject<HTMLButtonElement | null>;
  onRetry: () => void;
  onRefresh?: () => void;
  refreshDisabled?: boolean;
}) {
  const { t } = useTranslation("settings");
  return (
    <SurfaceCard
      variant="info"
      tone="danger"
      padding="compact"
      role="alert"
      className="mb-2.5 flex flex-wrap items-center justify-between gap-3"
    >
      <p className="min-w-0 flex-1 text-sm leading-[1.5]">
        {canRetry ? t("tag_manage.reorder_failed", { message: failure.message }) : t("tag_manage.reorder_stale")}
      </p>
      {canRetry ? (
        <SettingsActionButton
          ref={retryButtonRef}
          type="button"
          size="compact"
          tone="content"
          disabled={retryDisabled}
          onClick={onRetry}
        >
          {t("tag_manage.retry")}
        </SettingsActionButton>
      ) : onRefresh ? (
        <SettingsActionButton
          ref={retryButtonRef}
          type="button"
          size="compact"
          tone="content"
          disabled={refreshDisabled}
          onClick={onRefresh}
        >
          {t("tag_manage.reload")}
        </SettingsActionButton>
      ) : null}
    </SurfaceCard>
  );
}

function TagSettingsRow({
  tag,
  index,
  tagsLength,
  draggedId,
  insertionIndex,
  canReorder,
  actionsDisabled,
  editAriaLabel,
  deleteAriaLabel,
  onEdit,
  onDelete,
  onOpenSubscriptions,
  subscriptionCountAriaLabel,
  onPointerDown,
  onKeyDown,
}: {
  tag: TagsSettingsListItem;
  index: number;
  tagsLength: number;
  draggedId: string | null;
  insertionIndex: number | null;
  canReorder: boolean;
  actionsDisabled?: boolean;
  editAriaLabel: (name: string) => string;
  deleteAriaLabel: (name: string) => string;
  onEdit: (tagId: string) => void;
  onDelete: (tagId: string) => void;
  onOpenSubscriptions?: (tagId: string) => void;
  subscriptionCountAriaLabel?: (tag: TagsSettingsListItem) => string;
  onPointerDown: (tagId: string, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onKeyDown: (tag: TagsSettingsListItem, event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useTranslation("settings");
  return (
    <li
      data-testid={`tags-settings-row-${tag.id}`}
      data-tag-reorder-target="true"
      data-tag-reorder-row={tag.id}
      className={cn(
        "relative motion-contextual-surface flex items-center justify-between gap-2 border-b last:border-b-0",
        SETTINGS_LIST_ROW_CLASS,
        SETTINGS_DIVIDER_CLASS,
        draggedId === tag.id && "opacity-60",
      )}
    >
      <TagReorderInsertionLine visible={draggedId !== null && insertionIndex === index} />
      <SettingsActionButton
        type="button"
        size="icon"
        tone="subtle"
        disabled={!canReorder}
        aria-label={t("tag_manage.drag_handle", { name: tag.name })}
        aria-keyshortcuts="ArrowUp ArrowDown"
        data-tag-reorder-handle={tag.id}
        onPointerDown={(event) => onPointerDown(tag.id, event)}
        onKeyDown={(event) => onKeyDown(tag, event)}
        className="cursor-grab touch-none select-none active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" aria-hidden="true" />
      </SettingsActionButton>
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <span
          aria-hidden="true"
          data-testid={`tags-settings-icon-${tag.id}`}
          className={cn(
            "mt-1 size-4 shrink-0 rounded-full",
            tag.color ? undefined : "border border-foreground-muted bg-transparent",
          )}
          {...(tag.color ? { style: { backgroundColor: tag.color } } : {})}
        />
        <div className="min-w-0 flex-1 @sm/managed-tags:flex @sm/managed-tags:items-center @sm/managed-tags:gap-3">
          <span
            className="block min-w-0 flex-1 text-(length:--font-size-sm) leading-[1.45] break-words text-[color:var(--form-row-label)]"
            dir="auto"
          >
            {tag.name}
          </span>
          {tag.countLabel &&
            (onOpenSubscriptions ? (
              <SettingsActionButton
                type="button"
                size="compact"
                tone="subtle"
                disabled={actionsDisabled}
                aria-label={subscriptionCountAriaLabel?.(tag) ?? tag.countLabel}
                data-feed-label-subscription-count={tag.id}
                onClick={() => onOpenSubscriptions(tag.id)}
                className="shrink-0 gap-0.5 px-1.5 text-xs font-normal tabular-nums text-foreground-soft"
              >
                {tag.countLabel}
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </SettingsActionButton>
            ) : (
              <span className="block shrink-0 text-xs tabular-nums text-foreground-soft">{tag.countLabel}</span>
            ))}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <SettingsActionButton
          type="button"
          size="icon"
          tone="subtle"
          disabled={actionsDisabled}
          aria-label={editAriaLabel(tag.name)}
          data-managed-tag-focus={tag.id}
          onClick={() => onEdit(tag.id)}
        >
          <Pencil className="size-3.5" />
        </SettingsActionButton>
        <SettingsActionButton
          type="button"
          size="icon"
          tone="danger"
          disabled={actionsDisabled}
          aria-label={deleteAriaLabel(tag.name)}
          data-managed-tag-delete={tag.id}
          onClick={() => onDelete(tag.id)}
        >
          <Trash2 className="size-3.5" />
        </SettingsActionButton>
      </div>
      <TagReorderInsertionLine
        visible={draggedId !== null && insertionIndex === tagsLength && index === tagsLength - 1}
        className="-bottom-px top-auto"
      />
    </li>
  );
}

function focusTagReorderHandle(listRef: RefObject<HTMLUListElement | null>, preferredTagId: string | null) {
  const handles = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-tag-reorder-handle]") ?? []);
  const preferred = handles.find((handle) => handle.dataset.tagReorderHandle === preferredTagId && !handle.disabled);
  (preferred ?? handles.find((handle) => !handle.disabled))?.focus({ preventScroll: true });
}

function hasMatchingTagIds(orderedIds: readonly string[], tagIds: readonly string[]): boolean {
  if (orderedIds.length !== tagIds.length) return false;
  const ids = new Set(tagIds);
  return new Set(orderedIds).size === orderedIds.length && orderedIds.every((id) => ids.has(id));
}

function TagReorderInsertionLine({ visible, className }: { visible: boolean; className?: string }) {
  if (!visible) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="tags-settings-insertion-line"
      className={cn(
        "pointer-events-none absolute right-0 left-0 z-20 h-0.5 rounded-full bg-primary/85 -top-px",
        className,
      )}
    />
  );
}
