import { Result } from "@praha/byethrow";
import { useQuery } from "@tanstack/react-query";
import { Check, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { countFeedTaggedUnreadArticles, type FeedTagDto, type FeedTaggedArticleScope } from "@/api/tauri-commands";
import { Button, ControlChipButton } from "@/design-system";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolveReaderQuery } from "@/lib/reader/reader-query";
import { SIDEBAR_SELECTED_TARGET_ATTRIBUTE } from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";
import type { SidebarDensity } from "./sidebar-density";
import { SidebarNavButton } from "./sidebar-nav-button";

export function SidebarFeedTags({ accountId, density }: { accountId: string; density: SidebarDensity }) {
  const { t } = useTranslation("reader");
  const { data: tags } = useFeedTags(accountId);
  const selection = useUiStore((s) => s.selection);
  const selectFeedTag = useUiStore((s) => s.selectFeedTag);
  if (!tags?.length) return null;

  return (
    <section aria-label={t("feed_tags.title")} className="mb-1 border-b border-border/50 pb-1 pl-3">
      <h3 className="px-1.5 py-1 text-xs font-medium text-foreground-soft">{t("feed_tags.title")}</h3>
      {tags.map((tag) => {
        const selected =
          selection.type === "all" && selection.feedTagIds?.length === 1 && selection.feedTagIds[0] === tag.id;
        return (
          <SidebarNavButton
            key={tag.id}
            density={density}
            selected={selected}
            aria-current={selected ? "true" : undefined}
            {...(selected ? { [SIDEBAR_SELECTED_TARGET_ATTRIBUTE]: "true" } : {})}
            onClick={() => selectFeedTag(accountId, tag.id)}
          >
            <Tag aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate" dir="auto" title={tag.name}>
              {tag.name}
            </span>
          </SidebarNavButton>
        );
      })}
    </section>
  );
}

function LoadingStatus() {
  const { t } = useTranslation("common");
  return <span role="status">{t("loading")}</span>;
}

function TaggedUnreadCount({ scope }: { scope: FeedTaggedArticleScope }) {
  const { t } = useTranslation("reader");
  const { data, isError, isPending } = useQuery({
    queryKey: queryKeys.feedTagged.unread(scope),
    queryFn: () => countFeedTaggedUnreadArticles({ scope }).then(Result.unwrap()),
  });
  if (isPending) return <LoadingStatus />;
  return isError ? null : <span className="shrink-0 tabular-nums">{t("feed_tags.unread", { total: data })}</span>;
}

function FeedTagChips({
  tags,
  ids,
  onChange,
}: {
  tags: FeedTagDto[];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const selected = new Set(ids);
  return (
    <div className="mt-1 flex max-h-24 flex-wrap gap-1 overflow-y-auto p-0.5">
      {tags.map((tag) => {
        const pressed = selected.has(tag.id);
        return (
          <ControlChipButton
            key={tag.id}
            className="max-w-full"
            pressed={pressed}
            disabled={!pressed && selected.size >= 64}
            onClick={() => onChange(pressed ? ids.filter((id) => id !== tag.id) : [...ids, tag.id])}
          >
            {pressed && <Check aria-hidden="true" className="size-3 shrink-0" />}
            <span className="truncate" dir="auto" title={tag.name}>
              {tag.name}
            </span>
          </ControlChipButton>
        );
      })}
    </div>
  );
}

function FeedTagOptions({
  tags,
  ids,
  onChange,
  unavailable,
  retry,
}: {
  tags?: FeedTagDto[];
  ids: string[];
  onChange: (ids: string[]) => void;
  unavailable: boolean;
  retry?: () => void;
}) {
  const { t } = useTranslation("reader");
  if (retry)
    return (
      <Button size="xs" variant="ghost" onClick={retry}>
        {t("feed_tags.retry")}
      </Button>
    );
  if (!tags) return <LoadingStatus />;
  if (unavailable) return <p role="status">{t("feed_tags.missing")}</p>;
  return <FeedTagChips tags={tags} ids={ids} onChange={onChange} />;
}

export function ReaderFeedTagFilter() {
  const { t } = useTranslation("reader");
  const selection = useUiStore((s) => s.selection);
  const accountId = useUiStore((s) => s.selectedAccountId);
  const setFilter = useUiStore((s) => s.setFeedTagFilter);
  const eligible = selection.type === "all" || selection.type === "folder";
  const { data: tags, isError, refetch } = useFeedTags(eligible ? accountId : null);
  if (!accountId || !eligible) return null;
  const ids = selection.feedTagIds ?? [];
  if (!tags?.length && ids.length === 0 && !isError) return null;
  const query = resolveReaderQuery(selection, "all", accountId);
  const scope = query.source === "articles" ? query.feedTagScope : undefined;
  const availableIds = new Set(tags?.map((tag) => tag.id));
  const unavailable = ids.some((id) => !availableIds.has(id));
  const change = (next: string[]) => setFilter(accountId, selection, next);
  const label = t("feed_tags.any");
  return (
    <section
      data-reader-tag-filter="true"
      className="border-b border-border/60 px-3 py-2 text-xs text-foreground-soft"
      aria-label={label}
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate" title={label}>
          {label}
        </span>
        {scope && !unavailable && !isError && <TaggedUnreadCount scope={scope} />}
        {ids.length > 0 && (
          <Button size="xs" variant="ghost" onClick={() => change([])}>
            {t("feed_tags.clear")}
          </Button>
        )}
      </div>
      <FeedTagOptions
        tags={tags}
        ids={ids}
        onChange={change}
        unavailable={unavailable}
        retry={isError ? () => void refetch() : undefined}
      />
    </section>
  );
}
