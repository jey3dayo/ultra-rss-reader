import { useQueryClient } from "@tanstack/react-query";
import { ListFilter } from "lucide-react";
import { createContext, type ReactNode, use, useCallback, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { Button, Checkbox, FeedTagIcon, FormDialogShell, Input, StackedSelectField } from "@/design-system";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { getRestorableActiveElement, restoreFocusOnMicrotask } from "@/lib/dom/focus-restore";
import { resolveSiteHostLabel } from "@/lib/feed/feed";
import { queryKeys } from "@/lib/query/query-invalidation";
import { buildSubscriptionListGroups, resolveSubscriptionListGroupKey } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import { useUiStore } from "@/stores/ui-store";
import { SingleFeedTagEditor } from "./single-feed-tag-editor";
import { SubscriptionTagEditor } from "./subscription-tag-editor";

type Filters = NonNullable<SubscriptionsWorkspaceReturnState["tagFilters"]>;
const emptyFilters: Filters = { folder: "", host: "", tagIds: [], noTags: false };
const noTags: FeedTagDto[] = [];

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
      : filters.tagIds.length || filters.noTags
        ? "paused"
        : "unavailable";
  const selected = useMemo(() => new Set(unavailable ? [] : filters.tagIds), [filters.tagIds, unavailable]);
  const onlyUntagged = !unavailable && filters.noTags;
  const scopedRows = useMemo(
    () =>
      !filters.folder && !filters.host && !selected.size && !onlyUntagged
        ? rows
        : rows.filter(
            ({ feed, folderId }) =>
              (!filters.folder || resolveSubscriptionListGroupKey(folderId) === filters.folder) &&
              (!filters.host || hosts.get(feed.id) === filters.host) &&
              (!onlyUntagged || !byFeed.get(feed.id)?.length) &&
              (!selected.size || byFeed.get(feed.id)?.some((tag) => selected.has(tag.id))),
          ),
    [rows, filters, hosts, byFeed, selected, onlyUntagged],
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
  const label = [
    filters.folder && (folderLabel ?? t("feed_tags.missing")),
    filters.host,
    ...(filters.noTags ? [t("feed_tags.no_tags")] : []),
    ...filters.tagIds.map((id) => tagNames.get(id) ?? t("feed_tags.missing")),
  ]
    .filter(Boolean)
    .join(" · ");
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
    label,
    unavailable,
    loadStatus,
    loading: query.isPending,
    retry,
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

type TagState = ReturnType<typeof useSubscriptionTags>;

function HostSuggestField({
  label,
  allLabel,
  name,
  value,
  hosts,
  onChange,
}: {
  label: string;
  allLabel: string;
  name: string;
  value: string;
  hosts: string[];
  onChange: (host: string) => void;
}) {
  const labelId = useId();
  const listboxId = useId();
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const query = text.trim().toLocaleLowerCase();
  const options = useMemo(() => {
    const matched = query ? hosts.filter((host) => host.toLocaleLowerCase().includes(query)) : hosts;
    const hostOptions = matched.map((host) => ({ value: host, label: host }));
    return query ? hostOptions : [{ value: "", label: allLabel }, ...hostOptions];
  }, [hosts, query, allLabel]);
  const select = (option: { value: string }) => {
    setText(option.value);
    onChange(option.value);
    setOpen(false);
    setActiveIndex(null);
  };
  return (
    <div className="block text-sm text-foreground-soft">
      <span id={labelId} className="mb-1 block">
        {label}
      </span>
      <div className="relative">
        <Input
          name={name}
          type="text"
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeIndex !== null ? `${listboxId}-option-${activeIndex}` : undefined}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setActiveIndex(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) => (index === null ? 0 : Math.min(index + 1, options.length - 1)));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) => (index === null ? 0 : Math.max(index - 1, 0)));
            } else if (event.key === "Enter" && open && activeIndex !== null) {
              event.preventDefault();
              select(options[activeIndex]);
            } else if (event.key === "Escape" && open) {
              event.preventDefault();
              setOpen(false);
              setActiveIndex(null);
            }
          }}
        />
        {open && options.length > 0 ? (
          <div
            role="listbox"
            id={listboxId}
            className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-surface-1 p-1 shadow-elevation-2"
          >
            {options.map((option, index) => (
              <div
                key={option.value || "all"}
                id={`${listboxId}-option-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={option.value === value}
                onMouseDown={(event) => {
                  event.preventDefault();
                  select(option);
                }}
                onMouseEnter={() => setActiveIndex(index)}
                className={
                  index === activeIndex
                    ? "flex min-h-8 cursor-pointer items-center rounded-sm bg-surface-3 px-2 py-1.5 text-sm text-foreground"
                    : "flex min-h-8 cursor-pointer items-center rounded-sm px-2 py-1.5 text-sm text-foreground"
                }
              >
                {option.label}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TagFilterDialog({ state, close }: { state: TagState; close: () => void }) {
  const { t } = useTranslation("subscriptions");
  const { t: tc } = useTranslation("common");
  const prefix = useId();
  const [changes, setDraft] = useState<Filters | null>(null);
  const draft = changes ?? state.filters;
  const selected = new Set(draft.tagIds);
  const hosts = [...new Set(state.hosts.values())].filter(Boolean).sort();
  const all = { value: "", label: t("feed_tags.all") };
  return (
    <FormDialogShell
      open
      title={t("feed_tags.filter")}
      description={t("feed_tags.combination")}
      cancelLabel={tc("cancel")}
      submitLabel={t("feed_tags.apply")}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onSubmit={() => {
        state.setFilters(draft);
        close();
      }}
    >
      <StackedSelectField
        name="folder"
        label={t("feed_tags.folder")}
        value={draft.folder}
        options={[all, ...state.folders]}
        onChange={(folder) => setDraft({ ...draft, folder })}
      />
      <HostSuggestField
        name="host"
        label={t("feed_tags.host")}
        allLabel={all.label}
        value={draft.host}
        hosts={hosts}
        onChange={(host) => setDraft({ ...draft, host })}
      />
      <div className="space-y-2">
        <label htmlFor={`${prefix}no-tags`} className="flex items-center gap-2">
          <Checkbox
            id={`${prefix}no-tags`}
            checked={draft.noTags}
            onCheckedChange={(checked) =>
              setDraft(checked ? { ...draft, noTags: true, tagIds: [] } : { ...draft, noTags: false })
            }
          />
          <span className="min-w-0 break-words">{t("feed_tags.no_tags")}</span>
        </label>
        {state.tags.length > 0 ? (
          <fieldset className="space-y-2">
            <legend className="text-sm text-foreground-soft">{t("feed_tags.any")}</legend>
            {state.tags.map((tag) => (
              <label htmlFor={prefix + tag.id} key={tag.id} className="flex items-center gap-2">
                <Checkbox
                  id={prefix + tag.id}
                  checked={selected.has(tag.id)}
                  onCheckedChange={(checked) =>
                    setDraft({
                      ...draft,
                      noTags: false,
                      tagIds: checked ? [...draft.tagIds, tag.id] : draft.tagIds.filter((id) => id !== tag.id),
                    })
                  }
                />
                <span className="min-w-0 break-words">{tag.name}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
      </div>
    </FormDialogShell>
  );
}

type TagControls = Pick<TagState, "byFeed" | "label" | "loading" | "loadStatus" | "unavailable" | "retry"> & {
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
  const { panel, byFeed, label, loading, loadStatus, unavailable, retry, open, clear, rows } = state;
  const close = () => state.close(heading.current);
  const controls = useMemo<TagControls>(
    () => ({
      byFeed,
      label,
      loading,
      loadStatus,
      unavailable,
      retry,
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
    [byFeed, label, loading, loadStatus, unavailable, retry, endSelection, open, onEditFeed, rows, clear],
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

export function SubscriptionTagControls() {
  const controls = use(TagContext);
  const { t } = useTranslation("subscriptions");
  if (!controls) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={controls.filter}>
        <ListFilter aria-hidden="true" />
        {t("feed_tags.filter")}
      </Button>
      {controls.label ? (
        <Button type="button" variant="ghost" size="sm" className="max-w-full" onClick={controls.clear}>
          <span className="truncate">{t("feed_tags.clear", { label: controls.label })}</span>
        </Button>
      ) : null}
      {controls.loadStatus ? (
        <Button type="button" variant="ghost" size="sm" onClick={controls.retry}>
          {t("feed_tags.retry")}
        </Button>
      ) : null}
      {controls.loadStatus ? (
        <p role="status" className="basis-full text-xs text-foreground-soft">
          {t(`feed_tags.${controls.loadStatus}`)}
        </p>
      ) : null}
    </div>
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

export function SubscriptionRowTags({ row }: { row: SubscriptionListRow }) {
  const controls = use(TagContext);
  const { t: tr } = useTranslation("reader");
  const names = controls?.byFeed
    .get(row.feed.id)
    ?.map((tag) => tag.name)
    .join(", ");
  if (!names) return null;
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1 text-xs text-foreground-soft" title={names}>
      <FeedTagIcon className="size-3" />
      <span className="sr-only">{tr("feed_tags.title")}: </span>
      <span className="truncate">{names}</span>
    </span>
  );
}
