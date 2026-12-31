import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ListFilter } from "lucide-react";
import {
  createContext,
  type Dispatch,
  type KeyboardEvent,
  type ReactNode,
  type SetStateAction,
  use,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { MOTION_POPUP_SURFACE_CLASS_NAME } from "@/constants";
import {
  Button,
  Checkbox,
  ControlChipButton,
  FeedTagIcon,
  FormDialogShell,
  Input,
  LabelChip,
  StackedSelectField,
  TagChip,
} from "@/design-system";
import { Popover } from "@/design-system/popover";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { getRestorableActiveElement, restoreFocusOnMicrotask } from "@/lib/dom/focus-restore";
import { resolveSiteHostLabel } from "@/lib/feed/feed";
import { isImeCommitKeyEvent } from "@/lib/keyboard/ime-key-event";
import { queryKeys } from "@/lib/query/query-invalidation";
import { buildFeedTagOverview } from "@/lib/subscriptions/feed-tag-overview";
import { buildSubscriptionListGroups, resolveSubscriptionListGroupKey } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import { APP_STACKING_CLASS_NAMES } from "@/lib/window/window-chrome";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import { useUiStore } from "@/stores/ui-store";
import { SingleFeedTagEditor } from "./single-feed-tag-editor";
import { SubscriptionTagEditor } from "./subscription-tag-editor";
import { type SubscriptionsActiveCondition, SubscriptionsActiveConditionsView } from "./subscriptions-search-condition";

type Filters = NonNullable<SubscriptionsWorkspaceReturnState["tagFilters"]>;
const emptyFilters: Filters = { folder: "", host: "", tagIds: [], untagged: false };
const noTags: FeedTagDto[] = [];
const ROW_TAG_CHIP_LIMIT = 2;
const ROW_TAG_CHIP_CLASS_NAME =
  "min-h-5 max-w-fit min-w-14 flex-[0_1_auto] gap-1 overflow-hidden border-border/45 bg-surface-1/35 px-1.5 pr-1.5 text-(length:--font-size-2xs)";
const ROW_TAG_MORE_CLASS_NAME =
  "inline-flex min-h-5 shrink-0 items-center rounded-full border border-border/45 bg-surface-2/55 px-2 text-(length:--font-size-2xs) leading-none text-foreground-soft tabular-nums";
const ROW_TAG_CHIPS_CLASS_NAME = "flex min-w-0 flex-[1_1_6rem] flex-wrap items-center gap-1 @[40rem]:flex-nowrap";

type Panel =
  | { kind: "filter" }
  | { kind: "single"; feed: Pick<FeedDto, "account_id" | "id" | "title"> }
  | { kind: "bulk"; rows: SubscriptionListRow[] };

function indexTags(tags: FeedTagDto[]) {
  const byFeed = new Map<string, FeedTagDto[]>();
  for (const tag of tags) {
    for (const id of tag.feed_ids) {
      const existing = byFeed.get(id);
      if (existing) existing.push(tag);
      else byFeed.set(id, [tag]);
    }
  }
  return byFeed;
}

export function useSubscriptionTags(accountId: string | null, rows: SubscriptionListRow[], initialFilters?: Filters) {
  const { t } = useTranslation("subscriptions");
  const query = useFeedTags(accountId);
  const tags = query.data ?? noTags;
  const byFeed = useMemo(() => indexTags(tags), [tags]);
  const [filters, setFilters] = useState(initialFilters ?? emptyFilters);
  const [panel, setPanel] = useState<(Panel & { trigger: HTMLElement | null }) | null>(null);
  const hosts = useMemo(
    () => new Map(rows.map(({ feed }) => [feed.id, resolveSiteHostLabel(feed.site_url, feed.url)])),
    [rows],
  );
  const groups = useMemo(() => buildSubscriptionListGroups(rows, t("meta_folder_none")), [rows, t]);
  const unavailable = query.isError && query.data === undefined;
  const loadStatus: "cached" | "paused" | "unavailable" | null = !query.isError
    ? null
    : !unavailable
      ? "cached"
      : filters.tagIds.length || filters.untagged
        ? "paused"
        : "unavailable";
  const selected = useMemo(() => new Set(unavailable ? [] : filters.tagIds), [filters.tagIds, unavailable]);
  const untagged = !unavailable && !!filters.untagged;
  const scopedRows = useMemo(
    () =>
      !filters.folder && !filters.host && !selected.size && !untagged
        ? rows
        : rows.filter(
            ({ feed, folderId }) =>
              (!filters.folder || resolveSubscriptionListGroupKey(folderId) === filters.folder) &&
              (!filters.host || hosts.get(feed.id) === filters.host) &&
              (untagged
                ? !byFeed.get(feed.id)?.length
                : !selected.size || byFeed.get(feed.id)?.some((tag) => selected.has(tag.id))),
          ),
    [rows, filters, hosts, byFeed, selected, untagged],
  );
  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of groups) counts.set(group.label, (counts.get(group.label) ?? 0) + 1);
    return groups.map(({ key, label, rows }) => ({
      value: key,
      label: counts.get(label) === 1 ? label : [label, rows[0]?.feed.title].join(" · "),
    }));
  }, [groups]);
  const folderLabel = folders.find((folder) => folder.value === filters.folder)?.label;
  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const { refetch } = query;
  const retry = useCallback(() => void refetch(), [refetch]);
  const open = useCallback((next: Panel, trigger = getRestorableActiveElement()) => setPanel({ ...next, trigger }), []);
  const clear = useCallback(() => setFilters(emptyFilters), []);
  const overview = useMemo(
    () =>
      buildFeedTagOverview(
        unavailable ? noTags : tags,
        rows.map(({ feed }) => feed.id),
      ),
    [tags, rows, unavailable],
  );
  const selectOverview = useCallback((selection: "all" | "untagged" | string) => {
    setFilters(
      selection === "all"
        ? emptyFilters
        : selection === "untagged"
          ? { ...emptyFilters, untagged: true }
          : { ...emptyFilters, tagIds: [selection] },
    );
  }, []);
  const activeConditions: SubscriptionsActiveCondition[] = [
    ...(filters.folder
      ? [
          {
            key: "folder",
            kind: "folder" as const,
            kindLabel: t("feed_tags.folder"),
            label: folderLabel ?? t("feed_tags.missing"),
          },
        ]
      : []),
    ...(filters.host
      ? [{ key: "host", kind: "host" as const, kindLabel: t("feed_tags.host"), label: filters.host }]
      : []),
    ...(filters.untagged
      ? [
          {
            key: "untagged",
            kind: "tag" as const,
            kindLabel: t("feed_tags.condition_tag"),
            label: t("feed_tags.untagged"),
          },
        ]
      : []),
    ...filters.tagIds.map((id) => ({
      key: `tag:${id}`,
      kind: "tag" as const,
      kindLabel: t("feed_tags.condition_tag"),
      label: tagNames.get(id) ?? t("feed_tags.missing"),
    })),
  ];
  return {
    scopedRows,
    rows,
    query,
    panel,
    tags,
    byFeed,
    hosts,
    folders,
    filters,
    setFilters,
    activeConditions,
    unavailable,
    loadStatus,
    loading: query.isPending,
    retry,
    overview,
    selectOverview,
    open,
    close: (fallback: HTMLElement | null) => {
      setPanel(null);
      if (panel?.kind !== "single") {
        restoreFocusOnMicrotask(panel?.trigger?.isConnected ? panel.trigger : fallback);
      }
    },
    clear,
  };
}

type HostOption = { value: string; label: string };

type HostSuggestKeyContext = {
  open: boolean;
  optionCount: number;
  activeOption: HostOption | undefined;
  openList: () => void;
  setHighlighted: Dispatch<SetStateAction<number>>;
  select: (value: string) => void;
  close: () => void;
};

function resolveHostHighlight(key: string, ctx: HostSuggestKeyContext): ((current: number) => number) | null {
  const last = Math.max(ctx.optionCount - 1, 0);
  switch (key) {
    case "ArrowDown":
      return (current) => Math.min(current + 1, last);
    case "ArrowUp":
      return (current) => Math.max(current - 1, 0);
    case "Home":
      return ctx.open ? () => 0 : null;
    case "End":
      return ctx.open ? () => last : null;
    default:
      return null;
  }
}

function handleHostNavigationKey(event: KeyboardEvent<HTMLInputElement>, ctx: HostSuggestKeyContext): boolean {
  if (event.key === "ArrowDown" && !ctx.open) {
    event.preventDefault();
    ctx.openList();
    return true;
  }
  if (!ctx.open && event.key !== "ArrowUp") return false;
  const update = resolveHostHighlight(event.key, ctx);
  if (update === null) return false;
  event.preventDefault();
  ctx.setHighlighted(update);
  return true;
}

function handleHostCommitKey(event: KeyboardEvent<HTMLInputElement>, ctx: HostSuggestKeyContext): void {
  if (event.key === "Enter") {
    event.preventDefault();
    if (ctx.open && ctx.activeOption) ctx.select(ctx.activeOption.value);
    return;
  }
  if (event.key === "Escape" && ctx.open) {
    event.preventDefault();
    event.stopPropagation();
    ctx.close();
  }
}

function handleHostSuggestKeyDown(event: KeyboardEvent<HTMLInputElement>, ctx: HostSuggestKeyContext): void {
  if (isImeCommitKeyEvent(event.nativeEvent)) {
    event.stopPropagation();
    return;
  }
  if (handleHostNavigationKey(event, ctx)) return;
  handleHostCommitKey(event, ctx);
}

function HostSuggestOptions({
  options,
  listId,
  selectedValue,
  highlighted,
  noMatchLabel,
  onSelect,
  onHighlight,
}: {
  options: HostOption[];
  listId: string;
  selectedValue: string;
  highlighted: number;
  noMatchLabel: string;
  onSelect: (value: string) => void;
  onHighlight: (index: number) => void;
}) {
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  useEffect(() => {
    if (!options[highlighted]) return;
    optionRefs.current[highlighted]?.scrollIntoView?.({ block: "nearest" });
  }, [highlighted, options]);
  if (!options.length) {
    return <p className="px-2 py-1.5 text-sm text-foreground-soft">{noMatchLabel}</p>;
  }
  return options.map((option, index) => (
    <div
      key={option.value || "__all"}
      ref={(element) => {
        optionRefs.current[index] = element;
      }}
      id={`${listId}-${index}`}
      role="option"
      tabIndex={-1}
      aria-selected={option.value === selectedValue}
      onMouseDown={(event) => {
        event.preventDefault();
        onSelect(option.value);
      }}
      onMouseEnter={() => onHighlight(index)}
      className={
        index === highlighted
          ? "flex min-h-8 cursor-default items-center rounded-sm bg-surface-3 px-2 py-1.5 text-sm text-foreground"
          : "flex min-h-8 cursor-default items-center rounded-sm px-2 py-1.5 text-sm text-foreground"
      }
    >
      {option.label}
    </div>
  ));
}

function HostSuggestField({
  label,
  name,
  value,
  allLabel,
  hosts,
  noMatchLabel,
  className,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  allLabel: string;
  hosts: string[];
  noMatchLabel: string;
  className?: string;
  onChange: (value: string) => void;
}) {
  const prefix = useId();
  const labelId = `${prefix}-label`;
  const listId = `${prefix}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const allOptions = useMemo<HostOption[]>(
    () => [{ value: "", label: allLabel }, ...hosts.map((host) => ({ value: host, label: host }))],
    [allLabel, hosts],
  );
  const options = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? allOptions.filter((option) => option.label.toLowerCase().includes(needle)) : allOptions;
  }, [allOptions, query]);
  const activeOption = options[highlighted];
  const closeList = () => {
    setOpen(false);
    setQuery("");
  };
  const select = (optionValue: string) => {
    onChange(optionValue);
    closeList();
  };
  const openList = () => {
    if (open) return;
    setQuery("");
    setHighlighted(
      Math.max(
        0,
        allOptions.findIndex((option) => option.value === value),
      ),
    );
    setOpen(true);
  };
  return (
    <Popover.Root open={open}>
      <div className={cn("block min-w-0 text-sm text-foreground-soft", className)}>
        <span id={labelId} className="mb-1 block">
          {label}
        </span>
        <Input
          ref={inputRef}
          name={name}
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && activeOption ? `${listId}-${highlighted}` : undefined}
          value={open ? query : value}
          placeholder={allLabel}
          autoComplete="off"
          onFocus={openList}
          onClick={openList}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlighted(0);
            setOpen(true);
          }}
          onBlur={closeList}
          onKeyDown={(event) =>
            handleHostSuggestKeyDown(event, {
              open,
              optionCount: options.length,
              activeOption,
              openList,
              setHighlighted,
              select,
              close: closeList,
            })
          }
        />
        <Popover.Portal>
          <Popover.Positioner
            anchor={inputRef}
            side="bottom"
            align="start"
            sideOffset={4}
            positionMethod="fixed"
            collisionAvoidance={{ side: "flip", align: "shift" }}
            collisionPadding={8}
            className={APP_STACKING_CLASS_NAMES.popup}
          >
            <Popover.Popup
              id={listId}
              role="listbox"
              aria-labelledby={labelId}
              initialFocus={false}
              finalFocus={false}
              className={cn(
                MOTION_POPUP_SURFACE_CLASS_NAME,
                APP_STACKING_CLASS_NAMES.popup,
                "max-h-[min(16rem,var(--available-height))] w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-y-auto rounded-md border border-border bg-surface-1 p-1 text-sm shadow-elevation-2 outline-none",
              )}
            >
              <HostSuggestOptions
                options={options}
                listId={listId}
                selectedValue={value}
                highlighted={highlighted}
                noMatchLabel={noMatchLabel}
                onSelect={select}
                onHighlight={setHighlighted}
              />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </div>
    </Popover.Root>
  );
}

type TagState = ReturnType<typeof useSubscriptionTags>;

export type SubscriptionFilterLabels = {
  title: string;
  description: string;
  cancel: string;
  apply: string;
  folder: string;
  host: string;
  all: string;
  hostNoMatch: string;
  any: string;
  untagged: string;
};

type SubscriptionFilterDialogProps = {
  initialFilters: Filters;
  folders: { value: string; label: string }[];
  hosts: string[];
  tags: FeedTagDto[];
  labels: SubscriptionFilterLabels;
  onApply: (filters: Filters) => void;
  onClose: () => void;
};

export function SubscriptionFilterDialog({
  initialFilters,
  folders,
  hosts,
  tags,
  labels,
  onApply,
  onClose,
}: SubscriptionFilterDialogProps) {
  const prefix = useId();
  const [changes, setDraft] = useState<Filters | null>(null);
  const draft =
    changes ??
    (initialFilters.untagged && initialFilters.tagIds.length ? { ...initialFilters, tagIds: [] } : initialFilters);
  const selected = new Set(draft.tagIds);
  const all = { value: "", label: labels.all };
  return (
    <FormDialogShell
      open
      title={labels.title}
      description={labels.description}
      cancelLabel={labels.cancel}
      submitLabel={labels.apply}
      bodyClassName="@container"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSubmit={() => onApply(draft)}
    >
      <div className="grid min-w-0 grid-cols-1 gap-4 @[22rem]:grid-cols-2">
        <StackedSelectField
          className="min-w-0"
          triggerClassName="w-full min-w-0"
          name="folder"
          label={labels.folder}
          value={draft.folder}
          options={[all, ...folders]}
          onChange={(folder) => setDraft({ ...draft, folder })}
        />
        <HostSuggestField
          className="min-w-0"
          name="host"
          label={labels.host}
          value={draft.host}
          allLabel={all.label}
          hosts={hosts}
          noMatchLabel={labels.hostNoMatch}
          onChange={(host) => setDraft({ ...draft, host })}
        />
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm text-foreground-soft">{labels.any}</legend>
        <label htmlFor={`${prefix}untagged`} className="flex min-w-0 items-start gap-2">
          <Checkbox
            id={`${prefix}untagged`}
            className="shrink-0"
            checked={!!draft.untagged}
            onCheckedChange={(checked) =>
              setDraft({ ...draft, untagged: checked, tagIds: checked ? [] : draft.tagIds })
            }
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">{labels.untagged}</span>
        </label>
        {tags.map((tag) => (
          <label htmlFor={prefix + tag.id} key={tag.id} className="flex min-w-0 items-start gap-2">
            <Checkbox
              id={prefix + tag.id}
              className="shrink-0"
              checked={selected.has(tag.id)}
              onCheckedChange={(checked) =>
                setDraft({
                  ...draft,
                  untagged: false,
                  tagIds: checked ? [...draft.tagIds, tag.id] : draft.tagIds.filter((id) => id !== tag.id),
                })
              }
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{tag.name}</span>
          </label>
        ))}
      </fieldset>
    </FormDialogShell>
  );
}

function TagFilterDialog({ state, close }: { state: TagState; close: () => void }) {
  const { t } = useTranslation("subscriptions");
  const { t: tc } = useTranslation("common");
  const hosts = [...new Set(state.hosts.values())].filter(Boolean).sort();
  return (
    <SubscriptionFilterDialog
      initialFilters={state.filters}
      folders={state.folders}
      hosts={hosts}
      tags={state.tags}
      labels={{
        title: t("feed_tags.filter"),
        description: t("feed_tags.combination"),
        cancel: tc("cancel"),
        apply: t("feed_tags.apply"),
        folder: t("feed_tags.folder"),
        host: t("feed_tags.host"),
        all: t("feed_tags.all"),
        hostNoMatch: t("feed_tags.host_no_match"),
        any: t("feed_tags.any"),
        untagged: t("feed_tags.untagged"),
      }}
      onApply={(filters) => {
        state.setFilters(filters);
        close();
      }}
      onClose={close}
    />
  );
}

type TagControls = Pick<
  TagState,
  "byFeed" | "activeConditions" | "loading" | "loadStatus" | "unavailable" | "retry"
> & {
  overview: TagState["overview"];
  selectOverview: TagState["selectOverview"];
  filters: TagState["filters"];
} & {
  edit: (row: SubscriptionListRow, trigger?: HTMLElement) => void;
  editFeed: (feedId: string) => void;
  editSelected: (ids: ReadonlySet<string>, trigger: HTMLElement) => void;
  filter: () => void;
  clear: () => void;
};

const TagContext = createContext<TagControls | null>(null);

export function SubscriptionTags({
  state,
  accountId,
  onEditFeed,
  children,
  endSelection,
  heading,
}: {
  state: TagState;
  accountId: string | null;
  onEditFeed: (feedId: string) => void;
  children: ReactNode;
  endSelection: () => void;
  heading: React.RefObject<HTMLHeadingElement | null>;
}) {
  const client = useQueryClient();
  const {
    panel,
    byFeed,
    activeConditions,
    loading,
    loadStatus,
    unavailable,
    retry,
    open,
    clear,
    rows,
    overview,
    selectOverview,
    filters,
  } = state;
  const close = () => state.close(heading.current);
  const controls = useMemo<TagControls>(
    () => ({
      byFeed,
      activeConditions,
      loading,
      loadStatus,
      unavailable,
      retry,
      overview,
      selectOverview,
      filters,
      edit: (row, trigger) => {
        endSelection();
        open({ kind: "single", feed: row.feed }, trigger);
      },
      editFeed: onEditFeed,
      editSelected: (ids, trigger) => {
        const selectedRows = rows.filter(({ feed }) => ids.has(feed.id));
        if (selectedRows.length) open({ kind: "bulk", rows: selectedRows }, trigger);
      },
      filter: () => {
        endSelection();
        open({ kind: "filter" });
      },
      clear: () => {
        endSelection();
        clear();
      },
    }),
    [
      byFeed,
      activeConditions,
      loading,
      loadStatus,
      unavailable,
      retry,
      overview,
      selectOverview,
      filters,
      endSelection,
      open,
      onEditFeed,
      rows,
      clear,
    ],
  );
  if (!accountId) return children;
  return (
    <TagContext value={controls}>
      {children}
      {panel?.kind === "filter" ? <TagFilterDialog state={state} close={close} /> : null}
      {panel?.kind === "single" && panel.feed.account_id === accountId ? (
        <SingleFeedTagEditor
          feed={panel.feed}
          query={state.query}
          close={close}
          getReturnFocus={() => (panel.trigger?.isConnected ? panel.trigger : heading.current)}
          isTargetActive={() => {
            const workspace = useUiStore.getState().subscriptionsWorkspace;
            const feeds = client.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount(accountId));
            return (
              workspace?.kind === "index" &&
              workspace.accountId === accountId &&
              !!feeds?.some((feed) => feed.id === panel.feed.id && feed.account_id === accountId)
            );
          }}
        />
      ) : null}
      {panel?.kind === "bulk" ? (
        <SubscriptionTagEditor
          accountId={accountId}
          rows={panel.rows}
          currentRows={rows}
          tags={state.tags}
          unavailable={unavailable}
          retry={retry}
          close={close}
          onDeleted={(id) =>
            state.setFilters({ ...state.filters, tagIds: state.filters.tagIds.filter((tagId) => tagId !== id) })
          }
        />
      ) : null}
    </TagContext>
  );
}

export function useSubscriptionRowActions() {
  return use(TagContext);
}

export function SubscriptionFilterTrigger() {
  const controls = use(TagContext);
  const { t } = useTranslation("subscriptions");
  if (!controls) return null;
  const count = controls.activeConditions.length;
  return (
    <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={controls.filter}>
      <ListFilter aria-hidden="true" />
      <span>{t("feed_tags.filter_short")}</span>{" "}
      {count > 0 ? (
        <LabelChip tone="muted" size="compact" className="rounded-sm px-1.5">
          {t("feed_tags.filter_count", { count })}
        </LabelChip>
      ) : null}
    </Button>
  );
}

export function SubscriptionActiveFilterConditions() {
  const controls = use(TagContext);
  const { t } = useTranslation("subscriptions");
  if (!controls) return null;
  return (
    <SubscriptionsActiveConditionsView
      ariaLabel={t("feed_tags.active_conditions")}
      conditions={controls.activeConditions}
      clearLabel={t("feed_tags.clear_conditions")}
      onClear={controls.clear}
    />
  );
}

export function SubscriptionTagLoadStatus() {
  const controls = use(TagContext);
  const { t } = useTranslation("subscriptions");
  if (!controls?.loadStatus) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <p role="status" className="min-w-0 text-xs text-foreground-soft">
        {t(`feed_tags.${controls.loadStatus}`)}
      </p>
      <Button type="button" variant="ghost" size="sm" onClick={controls.retry}>
        {t("feed_tags.retry")}
      </Button>
    </div>
  );
}

function useTagOverviewControls() {
  const controls = use(TagContext);
  return controls && !controls.unavailable && !controls.overview.isEmpty ? controls : null;
}

export function useSubscriptionTagOverviewVisible() {
  return useTagOverviewControls() !== null;
}

// Matches the tag rail's `scroll-px-9` so the edge scroll buttons never cover the selected chip.
const TAG_RAIL_EDGE_CLEARANCE_PX = 36;

function revealTagChipInRail(rail: HTMLElement, chip: HTMLElement) {
  if (rail.scrollWidth <= rail.clientWidth) return;
  const railRect = rail.getBoundingClientRect();
  const chipRect = chip.getBoundingClientRect();
  const leftEdge = railRect.left + TAG_RAIL_EDGE_CLEARANCE_PX;
  const rightEdge = railRect.right - TAG_RAIL_EDGE_CLEARANCE_PX;
  const safeWidth = rightEdge - leftEdge;
  let delta = 0;
  if (chipRect.width > safeWidth || chipRect.left < leftEdge) {
    delta = chipRect.left - leftEdge;
  } else if (chipRect.right > rightEdge) {
    delta = chipRect.right - rightEdge;
  }
  if (delta === 0) return;
  const maxScrollLeft = Math.max(0, rail.scrollWidth - rail.clientWidth);
  rail.scrollLeft = Math.min(maxScrollLeft, Math.max(0, rail.scrollLeft + delta));
}

export function SubscriptionTagOverview() {
  const controls = useTagOverviewControls();
  const { t } = useTranslation("subscriptions");
  const navRef = useRef<HTMLElement>(null);
  const filters = controls?.filters;
  const selectedKey = !filters
    ? null
    : filters.untagged
      ? "untagged"
      : filters.tagIds.length === 1 && !filters.folder && !filters.host
        ? filters.tagIds[0]
        : filters.tagIds.length === 0 && !filters.folder && !filters.host
          ? "all"
          : null;
  useEffect(() => {
    if (selectedKey === null) return;
    const nav = navRef.current;
    const rail = nav?.parentElement;
    if (!nav || !rail) return;
    const reveal = () => {
      const focused = document.activeElement;
      const target =
        focused instanceof HTMLElement && nav.contains(focused)
          ? focused
          : nav.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (target) revealTagChipInRail(rail, target);
    };
    reveal();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    observer?.observe(rail);
    return () => observer?.disconnect();
  }, [selectedKey]);
  if (!controls) return null;
  const { overview, selectOverview } = controls;
  // All count is the distinct current feed ids, not the sum of tag counts
  // (a feed with several tags is counted once).
  const total = new Set([...overview.untagged.feedIds, ...overview.tags.flatMap((entry) => entry.feedIds)]).size;
  const items: { key: string; name: string; count: number }[] = [
    { key: "all", name: t("feed_tags.overview_all"), count: total },
    ...overview.tags.flatMap((entry) =>
      entry.kind === "tag" && entry.tagId !== null
        ? [{ key: entry.tagId, name: entry.name, count: entry.feedIds.length }]
        : [],
    ),
    { key: "untagged", name: t("feed_tags.untagged"), count: overview.untagged.feedIds.length },
  ];
  return (
    <nav ref={navRef} aria-label={t("feed_tags.overview")} className="flex shrink-0 flex-nowrap items-center gap-2">
      {items.map((item) => (
        <ControlChipButton
          key={item.key}
          size="filter"
          pressed={selectedKey === item.key}
          aria-label={t("feed_tags.overview_aria", { name: item.name, count: item.count })}
          className="shrink-0 whitespace-nowrap"
          onClick={() => selectOverview(item.key)}
        >
          <span className="whitespace-nowrap">{item.name}</span>
          <LabelChip aria-hidden="true" tone="muted" size="compact" className="rounded-sm px-1.5">
            {item.count}
          </LabelChip>
        </ControlChipButton>
      ))}
    </nav>
  );
}

export function SubscriptionBulkLabelsAction({ checked }: { checked: ReadonlySet<string> }) {
  const controls = use(TagContext);
  const { t } = useTranslation("subscriptions");
  if (!controls) return null;
  return (
    <Button
      type="button"
      variant="outline"
      disabled={!checked.size || controls.loading || controls.unavailable}
      onClick={(event) => controls.editSelected(checked, event.currentTarget)}
    >
      <FeedTagIcon />
      {t("feed_tags.add_action")}
    </Button>
  );
}

export function useSubscriptionRowTags(row: SubscriptionListRow): readonly FeedTagDto[] {
  const controls = use(TagContext);
  return controls?.byFeed.get(row.feed.id) ?? noTags;
}

export function SubscriptionRowTagChips({ tags }: { tags: readonly FeedTagDto[] }) {
  const { t: tr } = useTranslation("reader");
  if (tags.length === 0) {
    return null;
  }
  const visible = tags.slice(0, ROW_TAG_CHIP_LIMIT);
  const hiddenCount = tags.length - visible.length;
  const allNames = tags.map((tag) => tag.name).join(", ");
  const srText = tr("feed_tags.row_tags_sr", { names: allNames });
  return (
    <span data-testid="subscription-row-tags" className={ROW_TAG_CHIPS_CLASS_NAME}>
      <span className="sr-only">{srText}</span>
      <span className="contents" aria-hidden="true">
        {visible.map((tag) => (
          <TagChip key={tag.id} label={tag.name} title={tag.name} className={ROW_TAG_CHIP_CLASS_NAME} />
        ))}
        {hiddenCount > 0 ? (
          <span data-testid="subscription-row-tags-more" className={ROW_TAG_MORE_CLASS_NAME}>
            <span title={allNames}>+{hiddenCount}</span>
          </span>
        ) : null}
      </span>
    </span>
  );
}
