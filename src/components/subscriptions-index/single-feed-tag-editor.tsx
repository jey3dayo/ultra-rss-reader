import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type RefObject, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@/design-system";
import { useChangeFeedTags, type useFeedTags } from "@/hooks/use-feed-tags";
import { useI18nResourceNamespace } from "@/lib/i18n/use-i18n-resource-namespace";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";
import { SubscriptionTagDescription } from "./subscription-tag-description";

type FeedTagQuery = Pick<
  ReturnType<typeof useFeedTags>,
  "data" | "dataUpdatedAt" | "fetchStatus" | "isError" | "isFetching" | "isPaused" | "status" | "refetch"
>;
type TargetFeed = Pick<FeedDto, "account_id" | "id" | "title">;
type ConfirmedSnapshot = { updatedAt: number; assignments: ReadonlyMap<string, boolean> };

type SingleFeedTagEditorProps = {
  feed: TargetFeed;
  query: FeedTagQuery;
  isTargetActive: () => boolean;
  close: () => void;
  getReturnFocus: () => HTMLElement | null | false;
};

type SingleFeedTagPanelProps = Omit<SingleFeedTagEditorProps, "getReturnFocus"> & {
  busy: RefObject<boolean>;
  closeLabel: string;
  focusHeading?: boolean;
  onWritePendingChange?: (pending: boolean) => void;
};

type TagAssignmentListProps = {
  tags: FeedTagDto[];
  feedId: string;
  pending: boolean;
  confirmedWhileStale: ReadonlyMap<string, boolean> | null;
  onToggle: (tag: FeedTagDto, checked: boolean) => void;
};

function TagAssignmentList({ tags, feedId, pending, confirmedWhileStale, onToggle }: TagAssignmentListProps) {
  const { t } = useTranslation("subscriptions");
  const prefix = useId();
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {tags.map((tag) => {
        const checked = confirmedWhileStale?.get(tag.id) ?? tag.feed_ids.includes(feedId);
        const controlId = `${prefix}-${tag.id}`;
        return (
          <li key={tag.id}>
            <label htmlFor={controlId} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
              <Checkbox
                id={controlId}
                checked={checked}
                aria-disabled={pending || undefined}
                aria-labelledby={`${controlId}-name`}
                onCheckedChange={(next) => onToggle(tag, next)}
              />
              <span id={`${controlId}-name`} className="min-w-0 flex-1 wrap-anywhere">
                {tag.name}
              </span>
              <span className="ml-auto text-xs text-foreground-soft">
                {t(checked ? "feed_tags.assigned" : "feed_tags.unassigned")}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function TagFetchFeedback({ query, hasTags, pending }: { query: FeedTagQuery; hasTags: boolean; pending: boolean }) {
  const { t } = useTranslation("subscriptions");
  if (query.isError) {
    return (
      <div className="space-y-2">
        <p role="status" className="text-foreground-soft">
          {t(hasTags ? "feed_tags.cached" : "feed_tags.single_load_error")}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={pending || query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("feed_tags.retry")}
        </Button>
      </div>
    );
  }
  if (hasTags || !(query.isFetching || query.isPaused)) return null;
  return (
    <p role="status" className="text-foreground-soft">
      {t("feed_tags.single_loading")}
    </p>
  );
}

type TagNameFormProps = {
  nameId: string;
  name: string;
  pending: boolean;
  first: boolean;
  canSubmit: boolean;
  onChange: (name: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

function TagNameForm({ nameId, name, pending, first, canSubmit, onChange, onSubmit }: TagNameFormProps) {
  const { t } = useTranslation("subscriptions");
  return (
    <form className="space-y-2" onSubmit={onSubmit}>
      {first ? <p className="text-foreground-soft">{t("feed_tags.single_empty")}</p> : null}
      <label htmlFor={nameId} className="block font-medium">
        {t("feed_tags.new")}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={nameId}
          className="min-w-24 flex-1"
          value={name}
          maxLength={50}
          readOnly={pending}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <Button type="submit" disabled={pending || !name.trim() || !canSubmit}>
          {t("feed_tags.single_create_attach")}
        </Button>
      </div>
    </form>
  );
}

function canCreateTag(query: Pick<FeedTagQuery, "data" | "status" | "fetchStatus"> | undefined) {
  return (
    query?.status === "success" &&
    query.fetchStatus !== "paused" &&
    (!!query.data?.length || query.fetchStatus === "idle")
  );
}

export function SingleFeedTagEditor({ close, getReturnFocus, ...props }: SingleFeedTagEditorProps) {
  const { t: tc } = useTranslation("common");
  const { t: tr } = useTranslation("reader");
  const tagsLocaleReady = useI18nResourceNamespace("subscriptions");
  const [openedBeforeTagsLocale] = useState(!tagsLocaleReady);
  const busy = useRef(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy.current) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={() => getReturnFocus() ?? true}
        className="flex max-h-[90dvh] flex-col sm:max-w-lg"
      >
        {tagsLocaleReady ? (
          <SingleFeedTagPanel
            {...props}
            busy={busy}
            close={close}
            closeLabel={tc("close")}
            focusHeading={openedBeforeTagsLocale}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="wrap-anywhere">{tr("feed_tags.title")}</DialogTitle>
              <DialogDescription>{tr("feed_tags.loading")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close}>
                {tc("close")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SingleFeedTagPanel({
  feed,
  query,
  isTargetActive,
  close,
  busy,
  closeLabel,
  focusHeading,
  onWritePendingChange,
}: SingleFeedTagPanelProps) {
  const { t } = useTranslation("subscriptions");
  const { t: tr } = useTranslation("reader");
  const nameId = useId();
  const { mutateAsync } = useChangeFeedTags();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [changeFailed, setChangeFailed] = useState(false);
  const [failedAttach, setFailedAttach] = useState<FeedTagDto | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedSnapshot | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const accountId = feed.account_id;
  const feedId = feed.id;
  const queryKey = queryKeys.feedTags.byAccount(accountId);
  const tags = query.data ?? [];
  const hasTags = tags.length > 0;
  const canCreate = canCreateTag(query);

  useLayoutEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);

  function isActive() {
    return !!content.current?.isConnected && isTargetActive();
  }

  async function applyTag(tag: FeedTagDto, checked: boolean) {
    if (!isActive() || tag.account_id !== accountId) {
      throw new Error("Tag assignment target is no longer active");
    }
    await mutateAsync({ kind: checked ? "add" : "remove", accountId, tagIds: [tag.id], feedIds: [feedId] });
    const snapshot = queryClient.getQueryState(queryKey);
    if (snapshot?.status === "error") {
      const updatedAt = snapshot.dataUpdatedAt;
      setConfirmed((previous) => ({
        updatedAt,
        assignments: new Map(previous?.updatedAt === updatedAt ? previous.assignments : []).set(tag.id, checked),
      }));
    }
    setFailedAttach((previous) => (previous?.id === tag.id ? null : previous));
  }

  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    if (!isActive()) {
      setChangeFailed(true);
      return;
    }
    busy.current = true;
    setPending(true);
    onWritePendingChange?.(true);
    setChangeFailed(false);
    try {
      await action();
    } catch {
      setChangeFailed(true);
    } finally {
      busy.current = false;
      setPending(false);
      onWritePendingChange?.(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newName = name.trim();
    if (!canCreate || !newName || failedAttach) return;
    if (!canCreateTag(queryClient.getQueryState<FeedTagDto[]>(queryKey))) return;
    void run(async () => {
      const tag = await mutateAsync({ kind: "create", accountId, name: newName });
      if (!tag || tag.account_id !== accountId) throw new Error();
      setName("");
      try {
        await applyTag(tag, true);
      } catch {
        setFailedAttach(tag);
      }
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle ref={heading} tabIndex={focusHeading ? -1 : undefined} className="wrap-anywhere">
          {t("feed_tags.edit", { title: feed.title })}
        </DialogTitle>
        <SubscriptionTagDescription accountId={accountId} />
      </DialogHeader>
      <div ref={content} className="min-h-0 space-y-4 overflow-y-auto p-1">
        <TagFetchFeedback query={query} hasTags={hasTags} pending={pending} />
        {hasTags ? (
          <>
            <p className="text-foreground-soft">{t("feed_tags.single_changes")}</p>
            <TagAssignmentList
              tags={tags}
              feedId={feedId}
              pending={pending}
              confirmedWhileStale={
                query.isError && confirmed?.updatedAt === query.dataUpdatedAt ? confirmed.assignments : null
              }
              onToggle={(tag, checked) => void run(() => applyTag(tag, checked))}
            />
          </>
        ) : null}
        {failedAttach ? (
          <div className="space-y-2">
            <p role="alert">{t("feed_tags.single_attach_error", { name: failedAttach.name })}</p>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => void run(() => applyTag(failedAttach, true))}
            >
              {t("feed_tags.single_retry_attach")}
            </Button>
          </div>
        ) : null}
        {canCreate || (pending && !query.isError) ? (
          <TagNameForm
            nameId={nameId}
            name={name}
            pending={pending}
            first={!hasTags}
            canSubmit={canCreate && !failedAttach}
            onChange={setName}
            onSubmit={submit}
          />
        ) : null}
        {changeFailed && !failedAttach ? <p role="alert">{t("feed_tags.single_change_error")}</p> : null}
        {pending ? (
          <p role="status" className="text-foreground-soft">
            {t("feed_tags.single_saving")}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            close();
            useUiStore.getState().openSettings("labels");
          }}
        >
          {tr("feed_tags.manage_settings")}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={close}>
          {closeLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
