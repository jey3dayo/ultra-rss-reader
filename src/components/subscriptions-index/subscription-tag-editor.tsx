import { Pencil } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagDto } from "@/api/tauri-commands";
import {
  Button,
  Checkbox,
  DeleteButton,
  DestructiveConfirmDialogView,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@/design-system";
import { useChangeFeedTags } from "@/hooks/use-feed-tags";
import type { SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import { useUiStore } from "@/stores/ui-store";

type EditorProps = {
  accountId: string;
  rows: SubscriptionListRow[];
  single: boolean;
  visibleRows: SubscriptionListRow[];
  tags: FeedTagDto[];
  unavailable: boolean;
  retry: () => void;
  close: () => void;
  onDeleted: (id: string) => void;
};

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
}

function FeedTargets({
  rows,
  ids,
  change,
}: {
  rows: SubscriptionListRow[];
  ids: string[];
  change: (next: string[]) => void;
}) {
  const { t } = useTranslation("subscriptions");
  const prefix = useId();
  const checked = new Set(ids);
  const all = ids.length === rows.length;
  return (
    <div className="space-y-2">
      <label htmlFor={prefix} className="flex items-center gap-2 font-medium">
        <Checkbox
          id={prefix}
          disabled={!rows.length}
          checked={all && ids.length > 0}
          indeterminate={!all && ids.length > 0}
          onCheckedChange={() => change(all ? [] : rows.map((row) => row.feed.id))}
        />
        {t("feed_tags.visible", { count: rows.length })}
      </label>
      <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border border-border p-2">
        {rows.map(({ feed, folderName }) => (
          <label htmlFor={prefix + feed.id} key={feed.id} className="flex items-center gap-2">
            <Checkbox
              id={prefix + feed.id}
              checked={checked.has(feed.id)}
              onCheckedChange={() => change(toggle(ids, feed.id))}
            />
            <span className="min-w-0 truncate" title={feed.title}>
              {feed.title}
            </span>
            <span className="ml-auto max-w-[40%] truncate text-xs text-foreground-soft">{folderName}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function TagNameForm({
  editing,
  save,
  cancel,
}: {
  editing: FeedTagDto | null;
  save: (name: string) => void;
  cancel: () => void;
}) {
  const { t } = useTranslation("subscriptions");
  const { t: tc } = useTranslation("common");
  const [name, setName] = useState(editing?.name ?? "");
  const value = name.trim();
  const disabled = !value || value === editing?.name;
  const label = editing ? t("feed_tags.rename", { name: editing.name }) : t("feed_tags.new");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) save(value);
      }}
    >
      <Input
        className="min-w-24 flex-1"
        value={name}
        aria-label={label}
        placeholder={label}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      {editing ? (
        <Button type="button" variant="ghost" onClick={cancel}>
          {tc("cancel")}
        </Button>
      ) : null}
      <Button type="submit" variant="outline" disabled={disabled}>
        {editing ? tc("save") : t("feed_tags.create")}
      </Button>
    </form>
  );
}

function TagChoices({
  tags,
  feedIds,
  tagIds,
  change,
  rename,
  remove,
}: {
  tags: FeedTagDto[];
  feedIds: string[];
  tagIds: string[];
  change: (ids: string[]) => void;
  rename: (tag: FeedTagDto) => void;
  remove: (tag: FeedTagDto) => void;
}) {
  const { t } = useTranslation("subscriptions");
  const prefix = useId();
  const checked = new Set(tagIds);
  const targets = new Set(feedIds);
  return (
    <div className="space-y-1">
      {targets.size > 0 ? (
        <p className="text-foreground-soft">{t("bulk_selected_count", { count: targets.size })}</p>
      ) : null}
      {tags.map((tag) => {
        const count = tag.feed_ids.filter((id) => targets.has(id)).length;
        const mixed = count > 0 && count < targets.size;
        const choiceId = `${prefix}-choice-${tag.id}`;
        const assignmentId = `${prefix}-assignment-${tag.id}`;
        return (
          <div key={tag.id} className="flex items-center gap-1">
            <label htmlFor={choiceId} className="flex min-w-0 flex-1 items-center gap-2">
              <Checkbox
                id={choiceId}
                aria-label={tag.name}
                aria-describedby={targets.size > 0 ? assignmentId : undefined}
                checked={checked.has(tag.id)}
                onCheckedChange={() => change(toggle(tagIds, tag.id))}
              />
              <span className="min-w-0 break-words">{tag.name}</span>
              {targets.size ? (
                <span id={assignmentId} className="ml-auto text-xs text-foreground-soft tabular-nums">
                  {mixed
                    ? t("feed_tags.mixed", { count, total: targets.size })
                    : count
                      ? t("feed_tags.assigned")
                      : t("feed_tags.unassigned")}
                </span>
              ) : null}
            </label>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("feed_tags.rename", { name: tag.name })}
              onClick={() => rename(tag)}
            >
              <Pencil aria-hidden="true" />
            </Button>
            <DeleteButton
              type="button"
              size="icon-sm"
              aria-label={t("feed_tags.delete", { name: tag.name })}
              onClick={() => remove(tag)}
            />
          </div>
        );
      })}
    </div>
  );
}

function resolveTargets(
  rows: SubscriptionListRow[],
  visibleRows: SubscriptionListRow[],
  tags: FeedTagDto[],
  feedIds: string[],
  tagIds: string[],
) {
  const visible = new Set(visibleRows.map((row) => row.feed.id));
  const chosen = new Set(tagIds);
  const selected = tags.filter((tag) => chosen.has(tag.id)).map((tag) => new Set(tag.feed_ids));
  return {
    changed: rows.some((row) => !visible.has(row.feed.id)) || selected.length !== chosen.size,
    toAdd: feedIds.filter((id) => selected.some((links) => !links.has(id))),
    toRemove: feedIds.filter((id) => selected.some((links) => links.has(id))),
  };
}

export function SubscriptionTagEditor({
  accountId,
  rows,
  single,
  visibleRows,
  tags,
  unavailable,
  retry,
  close,
  onDeleted,
}: EditorProps) {
  const { t } = useTranslation("subscriptions");
  const { t: tc } = useTranslation("common");
  const [feedIds, setFeedIds] = useState<string[]>(() => (single ? rows.map((row) => row.feed.id) : []));
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<FeedTagDto | null>(null);
  const [deleting, setDeleting] = useState<FeedTagDto | null>(null);
  const mutation = useChangeFeedTags();
  const pending = mutation.isPending;
  const error = mutation.isError ? t("feed_tags.error") : null;
  const { changed, toAdd, toRemove } = resolveTargets(rows, visibleRows, tags, feedIds, tagIds);
  const disabled = changed || pending || unavailable || editing !== null;
  function apply(kind: "add" | "remove", targets: string[]) {
    if (disabled || !targets.length) return;
    mutation.mutate(
      { kind, accountId, feedIds: targets, tagIds },
      {
        onSuccess: () => {
          useUiStore.getState().showToast({
            message: t(kind === "add" ? "feed_tags.added" : "feed_tags.removed", { count: targets.length }),
          });
          close();
        },
      },
    );
  }
  function save(name: string) {
    if (pending || unavailable) return;
    mutation.mutate(
      editing ? { kind: "rename", accountId, tagId: editing.id, name } : { kind: "create", accountId, name },
      {
        onSuccess: (tag) => {
          if (!editing && tag) setTagIds((ids) => [...ids, tag.id]);
          setEditing(null);
        },
      },
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending && !deleting) close();
      }}
    >
      <DialogContent showCloseButton={false} className="flex max-h-[90dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-words">
            {single ? t("feed_tags.edit", { title: rows[0]?.feed.title }) : t("feed_tags.bulk")}
          </DialogTitle>
          <DialogDescription>{t("feed_tags.local")}</DialogDescription>
        </DialogHeader>
        <div inert={pending} className="min-h-0 space-y-4 overflow-y-auto p-1">
          {!single ? <FeedTargets rows={rows} ids={feedIds} change={setFeedIds} /> : null}
          <TagNameForm key={editing?.id ?? tags.length} editing={editing} save={save} cancel={() => setEditing(null)} />
          <TagChoices
            tags={tags}
            feedIds={feedIds}
            tagIds={tagIds}
            change={setTagIds}
            rename={(tag) => {
              mutation.reset();
              setEditing(tag);
            }}
            remove={(tag) => {
              mutation.reset();
              setDeleting(tag);
            }}
          />
        </div>
        {unavailable ? (
          <Button type="button" variant="outline" onClick={retry}>
            {t("feed_tags.retry")}
          </Button>
        ) : null}
        {changed ? <p role="alert">{t("feed_tags.changed")}</p> : null}
        {error && !deleting ? <p role="alert">{error}</p> : null}
        <DialogFooter className="flex-wrap">
          <Button type="button" variant="ghost" disabled={pending} onClick={close}>
            {tc("close")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || !toRemove.length}
            onClick={() => apply("remove", toRemove)}
          >
            {t("feed_tags.remove", { count: toRemove.length })}
          </Button>
          <Button type="button" disabled={disabled || !toAdd.length} onClick={() => apply("add", toAdd)}>
            {t("feed_tags.add", { count: toAdd.length })}
          </Button>
        </DialogFooter>
        {deleting ? (
          <DestructiveConfirmDialogView
            open
            title={t("feed_tags.delete", { name: deleting.name })}
            description={t("feed_tags.confirm", { count: deleting.feed_ids.length })}
            cancelLabel={tc("cancel")}
            confirmLabel={tc("delete")}
            pending={pending}
            errorMessage={error}
            onOpenChange={(open) => {
              if (!open) {
                mutation.reset();
                setDeleting(null);
              }
            }}
            onConfirm={() =>
              mutation.mutate(
                { kind: "delete", accountId, tagId: deleting.id },
                {
                  onSuccess: () => {
                    setTagIds((ids) => ids.filter((id) => id !== deleting.id));
                    if (editing?.id === deleting.id) setEditing(null);
                    onDeleted(deleting.id);
                    setDeleting(null);
                  },
                },
              )
            }
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
