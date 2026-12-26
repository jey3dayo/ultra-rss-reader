import type { Meta, StoryObj } from "@storybook/react-vite";
import { cn } from "cn";
import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { contextMenuStyles } from "@/components/reader/context-menu-styles";
import { MOTION_PRESSABLE_SURFACE_CLASS_NAME } from "@/constants";
import { Button, Checkbox, FeedFavicon, FeedTagIcon } from "@/design-system";
import { ContextMenu } from "@/design-system/context-menu";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import type { SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import { SubscriptionRowTagChips } from "./subscription-tags";
import { SUBSCRIPTIONS_LIST_LEFT_COLUMN } from "./subscriptions-list-layout";
import {
  resolveSubscriptionRowStatusChip,
  SubscriptionRowChips,
  SubscriptionRowGrid,
  type SubscriptionsActionableStatusLabels,
  type SubscriptionsLatestArticleLabels,
  subscriptionsListRowButtonVariants,
} from "./subscriptions-list-row";

type ComparisonTheme = "light" | "dark";
type ComparisonWidth = "wide" | "boundary" | "compact" | "narrow";
type RowLayout = "current" | "inline-chips" | "adaptive";
type FocusVariant = RowLayout | "all";

type TagLayoutFixture = {
  row: SubscriptionListRow;
  tags: readonly FeedTagDto[];
  kept: boolean;
};

const PANE_WIDTHS = {
  wide: "54rem",
  boundary: "40rem",
  compact: "30rem",
  narrow: "20rem",
} as const satisfies Record<ComparisonWidth, string>;

const PANE_WIDTH_LABELS = {
  wide: "広幅（54rem）",
  boundary: "境界（40rem）",
  compact: "詳細ペイン相当（30rem）",
  narrow: "狭幅（20rem）",
} as const satisfies Record<ComparisonWidth, string>;

function buildFeed(overrides: Partial<FeedDto>): FeedDto {
  return {
    id: "feed-1",
    account_id: "acc-1",
    folder_id: null,
    remote_id: null,
    title: "Example Feed",
    url: "https://reader.localhost/feed.xml",
    site_url: "https://reader.localhost",
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
    ...overrides,
    icon_url: overrides.icon_url ?? null,
  };
}

function buildFixture({
  id,
  title,
  tags,
  latestDays,
  unread,
  statusKey = "normal",
  kept = false,
}: {
  id: string;
  title: string;
  tags: readonly string[];
  latestDays: number;
  unread: number;
  statusKey?: SubscriptionListRow["status"]["labelKey"];
  kept?: boolean;
}): TagLayoutFixture {
  return {
    row: {
      feed: buildFeed({ id, title, unread_count: unread }),
      folderId: null,
      folderName: null,
      latestArticleAt: "2026-01-01T10:00:00Z",
      latestArticleDays: latestDays,
      inactiveDays: latestDays,
      recentArticleCount: 0,
      status: { labelKey: statusKey },
      reasonTooltipKey: null,
    },
    tags: tags.map((name, index) => ({
      id: `${id}-tag-${index}`,
      account_id: "acc-1",
      name,
      feed_ids: [id],
    })),
    kept,
  };
}

const TAG_LAYOUT_ROWS: readonly TagLayoutFixture[] = [
  buildFixture({ id: "feed-automaton", title: "AUTOMATON", tags: ["@huge"], latestDays: 16, unread: 613 }),
  buildFixture({ id: "feed-hatena", title: "はちま起稿", tags: [], latestDays: 5, unread: 199 }),
  buildFixture({
    id: "feed-long-title",
    title: "長い購読名のフィードでタグの開始位置と更新日・未読数の列がずれないかを確認する購読",
    tags: ["@huge", "テクノロジー", "デザイン", "あとで読む"],
    latestDays: 0,
    unread: 12,
  }),
  buildFixture({ id: "feed-nhk", title: "NHKニュース", tags: ["ニュース"], latestDays: 2, unread: 8 }),
  buildFixture({
    id: "feed-internet-watch",
    title: "INTERNET Watch",
    tags: ["Tech", "Watch"],
    latestDays: 1,
    unread: 2,
  }),
  buildFixture({
    id: "feed-zenn",
    title: "Zenn / Qiita 技術記事まとめ",
    tags: ["LongUnbrokenSubscriptionTagNameForNarrowLayoutCheck", "開発"],
    latestDays: 3,
    unread: 1042,
    statusKey: "quiet_no_unread",
  }),
  buildFixture({
    id: "feed-no-tags-long",
    title: "タグのない長い購読名がタグ専用列と更新日・未読数の列位置に与える影響を確認するための購読",
    tags: [],
    latestDays: 120,
    unread: 0,
  }),
  buildFixture({
    id: "feed-kept-long",
    title: "Long subscription title with a dormant status and a kept marker in review mode",
    tags: ["@huge", "テクノロジー", "デザイン"],
    latestDays: 45,
    unread: 7,
    statusKey: "stale_90d",
    kept: true,
  }),
];

const SELECTED_FEED_ID = "feed-long-title";

const LAYOUT_DEFINITIONS: readonly { id: RowLayout; title: string; description: string }[] = [
  {
    id: "current",
    title: "現行: 購読名の直後にタグ名",
    description: "本番の現行表示。ブックマークアイコンとタグ名を購読名の横に並べ、全タグ名をカンマ区切りで表示する。",
  },
  {
    id: "inline-chips",
    title: "案A: 購読名の横にチップ",
    description: "現行と同じ位置に、装飾を抑えたチップを最大2個と「+残り件数」で表示する。",
  },
  {
    id: "adaptive",
    title: "案B: 広幅はタグ専用列 / 狭幅は購読名の下",
    description:
      "一覧ペインの実幅 40rem で切り替える。広幅は購読名と更新日・未読数の間にタグ専用列を置き、狭幅は購読名の直下に置く。タグなしの行にはタグ行を作らない。",
  },
];

const CHECKBOX_LABEL_CLASS_NAME = SUBSCRIPTIONS_LIST_LEFT_COLUMN.rowCheckboxLabel;

function openContextMenuFromKeyboard(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))) return;
  event.preventDefault();
  const anchor = event.currentTarget;
  const rect = anchor.getBoundingClientRect();
  anchor.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left + 12,
      clientY: rect.bottom,
    }),
  );
}

function StorybookThemeRoot({ theme, children }: { theme: ComparisonTheme; children: ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousDark = root.classList.contains("dark");
    root.classList.toggle("dark", theme === "dark");
    return () => {
      root.classList.toggle("dark", previousDark);
    };
  }, [theme]);

  return children;
}

function useComparisonLabels() {
  const { t: ts } = useTranslation("subscriptions");
  const { t: tr } = useTranslation("reader");
  return {
    statusLabels: {
      attention_30d: ts("status_attention_30d"),
      stale_90d: ts("status_stale_90d"),
      quiet_no_unread: ts("status_quiet_no_unread"),
      no_articles: ts("status_no_articles"),
    } satisfies SubscriptionsActionableStatusLabels,
    fetchErrorLabel: ts("status_fetch_error"),
    remoteFetchFailureLabel: ts("status_remote_fetch_error"),
    formatUnreadCountLabel: (count: number) => ts("meta_unread_count", { count }),
    latestArticleLabels: {
      srPrefix: ts("meta_latest_article_label"),
      none: ts("meta_latest_article_none"),
      formatDaysAgo: (days: number) =>
        days === 0 ? ts("meta_latest_article_today") : ts("meta_latest_article_days_ago", { count: days }),
    } satisfies SubscriptionsLatestArticleLabels,
    rowSelectAria: (title: string) => ts("bulk_row_select_aria", { title }),
    selectedCountLabel: (count: number) => ts("bulk_selected_count", { count }),
    addTagsLabel: ts("feed_tags.add_action"),
    keptChipLabel: ts("kept_chip"),
    editLabel: tr("edit_ellipsis"),
    editTagsLabel: tr("feed_tags.edit_menu"),
    folderLabel: tr("folder"),
    tagTitleLabel: tr("feed_tags.title"),
  };
}

type ComparisonLabels = ReturnType<typeof useComparisonLabels>;

function CurrentRowTags({ tags, titleLabel }: { tags: readonly FeedTagDto[]; titleLabel: string }) {
  if (tags.length === 0) return null;
  const names = tags.map((tag) => tag.name).join(", ");
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1 text-xs text-foreground-soft" title={names}>
      <FeedTagIcon className="size-3" />
      <span className="sr-only">
        {titleLabel}: {names}
      </span>
      <span className="truncate" dir="auto" aria-hidden="true">
        {names}
      </span>
    </span>
  );
}

function AlternativeMetaCells({ row, labels }: { row: SubscriptionListRow; labels: ComparisonLabels }) {
  return (
    <>
      <span
        data-testid="subscription-row-latest"
        className="min-w-0 truncate text-(length:--font-size-2xs) text-foreground-soft tabular-nums @[28rem]:text-right"
      >
        {row.latestArticleAt === null ? (
          labels.latestArticleLabels.none
        ) : row.latestArticleDays === null ? null : (
          <>
            <span className="sr-only">{labels.latestArticleLabels.srPrefix} </span>
            {labels.latestArticleLabels.formatDaysAgo(row.latestArticleDays)}
          </>
        )}
      </span>
      <span
        data-testid="subscription-row-unread"
        className="min-w-0 truncate text-(length:--font-size-2xs) text-foreground-soft tabular-nums @[28rem]:text-right"
      >
        {labels.formatUnreadCountLabel(row.feed.unread_count)}
      </span>
    </>
  );
}

function AlternativeRowGrid({
  fixture,
  layout,
  labels,
  selected,
  statusChip,
}: {
  fixture: TagLayoutFixture;
  layout: "current" | "inline-chips";
  labels: ComparisonLabels;
  selected: boolean;
  statusChip: ReturnType<typeof resolveSubscriptionRowStatusChip>;
}) {
  const { row, tags } = fixture;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 @[28rem]:grid-cols-[auto_minmax(0,1fr)_8.5rem_5.5rem]">
      <span
        className={cn(
          "row-span-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] transition-[background-color,border-color,opacity] duration-200 ease-standard motion-reduce:transition-none @[28rem]:row-span-1",
          selected ? "bg-surface-1 text-foreground" : "bg-surface-2/88 text-foreground",
        )}
        style={{
          borderColor: "var(--subscriptions-list-divider)",
          backgroundColor: selected
            ? "var(--subscriptions-list-favicon-surface)"
            : "var(--subscriptions-list-favicon-surface-muted)",
        }}
      >
        <FeedFavicon title={row.feed.title} url="" siteUrl="" size="md" />
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span
          className="min-w-0 max-w-full truncate text-[0.95rem] font-semibold tracking-[-0.02em] text-foreground"
          title={row.feed.title}
          dir="auto"
        >
          {row.feed.title}
        </span>
        <SubscriptionRowChips statusChip={statusChip} keptChipLabel={fixture.kept ? labels.keptChipLabel : null} />
        {layout === "current" ? (
          <CurrentRowTags tags={tags} titleLabel={labels.tagTitleLabel} />
        ) : (
          <SubscriptionRowTagChips tags={tags} />
        )}
      </div>
      <div className="flex items-baseline gap-3 @[28rem]:contents">
        <AlternativeMetaCells row={row} labels={labels} />
      </div>
    </div>
  );
}

function ComparisonRow({
  fixture,
  layout,
  labels,
  selected,
  bulkSelection,
  checked,
  menuOpen,
  onSelect,
  onToggleChecked,
}: {
  fixture: TagLayoutFixture;
  layout: RowLayout;
  labels: ComparisonLabels;
  selected: boolean;
  bulkSelection: boolean;
  checked: boolean;
  menuOpen: boolean;
  onSelect: (feedId: string) => void;
  onToggleChecked: (feedId: string) => void;
}) {
  const { row } = fixture;
  const checkboxId = useId();
  const rowButtonRef = useRef<HTMLButtonElement>(null);
  const statusChip = resolveSubscriptionRowStatusChip(
    row,
    labels.statusLabels,
    labels.fetchErrorLabel,
    labels.remoteFetchFailureLabel,
  );
  const rowButton = (
    <button
      ref={rowButtonRef}
      type="button"
      data-feed-id={row.feed.id}
      data-row-layout={layout}
      aria-pressed={selected}
      aria-current={selected ? "page" : undefined}
      onClick={() => onSelect(row.feed.id)}
      className={cn(subscriptionsListRowButtonVariants({ selected }), "min-w-0")}
    >
      {layout === "adaptive" ? (
        <SubscriptionRowGrid
          row={row}
          selected={selected}
          statusChip={statusChip}
          keptChipLabel={fixture.kept ? labels.keptChipLabel : null}
          tags={fixture.tags}
          formatUnreadCountLabel={labels.formatUnreadCountLabel}
          latestArticleLabels={labels.latestArticleLabels}
        />
      ) : (
        <AlternativeRowGrid
          fixture={fixture}
          layout={layout}
          labels={labels}
          selected={selected}
          statusChip={statusChip}
        />
      )}
    </button>
  );

  return (
    <div className="@container relative flex items-center">
      {bulkSelection ? (
        <label htmlFor={checkboxId} className={CHECKBOX_LABEL_CLASS_NAME}>
          <span className="flex size-6 items-center justify-center">
            <Checkbox
              id={checkboxId}
              checked={checked}
              aria-label={labels.rowSelectAria(row.feed.title)}
              onCheckedChange={() => onToggleChecked(row.feed.id)}
              className={cn(
                MOTION_PRESSABLE_SURFACE_CLASS_NAME,
                "group-hover:border-border-strong group-hover:bg-surface-2",
              )}
            />
          </span>
        </label>
      ) : null}
      <ContextMenu.Root disabled={bulkSelection} open={menuOpen ? true : undefined}>
        <ContextMenu.Trigger
          render={rowButton}
          onKeyDownCapture={bulkSelection ? undefined : openContextMenuFromKeyboard}
        />
        <ContextMenu.Portal>
          <ContextMenu.Positioner className={contextMenuStyles.positioner} anchor={rowButtonRef}>
            <ContextMenu.Popup className={contextMenuStyles.popup}>
              <ContextMenu.Item className={contextMenuStyles.item} onClick={() => undefined}>
                {labels.editLabel}
              </ContextMenu.Item>
              <ContextMenu.Item className={contextMenuStyles.item} onClick={() => undefined}>
                {labels.editTagsLabel}
              </ContextMenu.Item>
              <ContextMenu.Item className={contextMenuStyles.item} onClick={() => undefined}>
                {labels.folderLabel}
              </ContextMenu.Item>
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    </div>
  );
}

function VariantPanel({
  layout,
  definition,
  width,
  labels,
  selectedFeedId,
  checkedFeedIds,
  bulkSelection,
  openMenuFeedId,
  onSelect,
  onToggleChecked,
}: {
  layout: RowLayout;
  definition: (typeof LAYOUT_DEFINITIONS)[number];
  width: ComparisonWidth;
  labels: ComparisonLabels;
  selectedFeedId: string;
  checkedFeedIds: ReadonlySet<string>;
  bulkSelection: boolean;
  openMenuFeedId: string | null;
  onSelect: (feedId: string) => void;
  onToggleChecked: (feedId: string) => void;
}) {
  const headingId = useId();
  const descriptionId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid={`tag-layout-panel-${layout}`}
      data-layout-variant={layout}
      className="min-w-0 space-y-2"
    >
      <div>
        <h2 id={headingId} className="text-sm font-semibold text-foreground">
          {definition.title}
        </h2>
        <p id={descriptionId} className="mt-0.5 max-w-[54rem] text-xs leading-relaxed text-foreground-soft">
          {definition.description}
        </p>
      </div>
      <div
        className="rounded-md border border-[color:var(--subscriptions-pane-divider)] p-4"
        style={{ backgroundColor: "var(--subscriptions-list-surface)" }}
      >
        <div
          data-testid={`tag-layout-list-${layout}`}
          className={cn("space-y-1.5", bulkSelection && "pl-9")}
          style={{ width: PANE_WIDTHS[width], maxWidth: "100%" }}
        >
          {TAG_LAYOUT_ROWS.map((fixture) => (
            <ComparisonRow
              key={fixture.row.feed.id}
              fixture={fixture}
              layout={layout}
              labels={labels}
              selected={fixture.row.feed.id === selectedFeedId}
              bulkSelection={bulkSelection}
              checked={checkedFeedIds.has(fixture.row.feed.id)}
              menuOpen={openMenuFeedId === fixture.row.feed.id}
              onSelect={onSelect}
              onToggleChecked={onToggleChecked}
            />
          ))}
        </div>
        {bulkSelection ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-md border border-[var(--workspace-low-wire-section-border)] bg-[var(--workspace-low-wire-action-surface)] px-3 py-2">
            <p role="status" className="min-w-0 text-sm font-medium tabular-nums text-foreground">
              {labels.selectedCountLabel(checkedFeedIds.size)}
            </p>
            <Button type="button" variant="outline" disabled={checkedFeedIds.size === 0} onClick={() => undefined}>
              <FeedTagIcon />
              {labels.addTagsLabel}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SubscriptionTagLayoutComparison({
  theme,
  width,
  bulkSelection,
  focusVariant,
  openMenuFeedId,
}: {
  theme: ComparisonTheme;
  width: ComparisonWidth;
  bulkSelection: boolean;
  focusVariant: FocusVariant;
  openMenuFeedId: string | null;
}) {
  const labels = useComparisonLabels();
  const [selectedFeedId, setSelectedFeedId] = useState(SELECTED_FEED_ID);
  const [checkedFeedIds, setCheckedFeedIds] = useState<ReadonlySet<string>>(() => new Set([SELECTED_FEED_ID]));
  const visibleDefinitions =
    focusVariant === "all"
      ? LAYOUT_DEFINITIONS
      : LAYOUT_DEFINITIONS.filter((definition) => definition.id === focusVariant);

  const toggleChecked = (feedId: string) => {
    setCheckedFeedIds((current) => {
      const next = new Set(current);
      if (next.has(feedId)) next.delete(feedId);
      else next.add(feedId);
      return next;
    });
  };

  return (
    <StorybookThemeRoot theme={theme}>
      <div
        data-testid="subscription-tag-layout-comparison"
        data-theme={theme}
        data-pane-width={width}
        className="min-h-screen bg-background px-5 py-6 text-foreground"
      >
        <div className={cn("mx-auto w-full", width === "wide" ? "max-w-[56rem]" : "max-w-full")}>
          <header className="mb-5">
            <h1 className="text-base font-semibold text-foreground">購読一覧のフィードタグ配置比較 (#1373)</h1>
            <p className="mt-1 text-xs leading-relaxed text-foreground-soft">
              3案とも同じ購読データを使う。長い購読名、タグなし・単数・複数、長いタグ名、選択中の行を含む。
              各行は右クリック / Shift+F10 でタグ編集メニューを開ける（一括選択中は無効）。 「+残り件数」は読み上げで
              残りのタグ名を1回だけ伝え、ホバー時の title に全タグ名を出す。
              {bulkSelection ? " 一括選択モードでは左のチェックボックスと一括タグ編集を表示する。" : ""}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-foreground-soft">
              状態: {theme === "dark" ? "ダーク" : "ライト"} / {PANE_WIDTH_LABELS[width]} / 選択中:{" "}
              {TAG_LAYOUT_ROWS.find(({ row }) => row.feed.id === selectedFeedId)?.row.feed.title}
            </p>
          </header>
          <div className="space-y-6">
            {visibleDefinitions.map((definition) => (
              <VariantPanel
                key={definition.id}
                layout={definition.id}
                definition={definition}
                width={width}
                labels={labels}
                selectedFeedId={selectedFeedId}
                checkedFeedIds={checkedFeedIds}
                bulkSelection={bulkSelection}
                openMenuFeedId={openMenuFeedId}
                onSelect={setSelectedFeedId}
                onToggleChecked={toggleChecked}
              />
            ))}
          </div>
        </div>
      </div>
    </StorybookThemeRoot>
  );
}

const meta = {
  title: "Subscriptions/List/SubscriptionTagLayoutComparison",
  component: SubscriptionTagLayoutComparison,
  tags: ["autodocs"],
  beforeEach: async () => {
    await loadI18nResourceNamespace(i18n, "subscriptions");
  },
  args: {
    theme: "light",
    width: "wide",
    bulkSelection: false,
    focusVariant: "all",
    openMenuFeedId: null,
  },
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Issue #1373 のフィードタグ配置比較。現行、購読名の横にチップ、広幅はタグ専用列・狭幅は購読名の下、の3案を同じデータで比較する。",
      },
      story: { inline: false, height: "1200px" },
    },
  },
} satisfies Meta<typeof SubscriptionTagLayoutComparison>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LightWide: Story = {
  args: { theme: "light", width: "wide" },
};

export const DarkWide: Story = {
  args: { theme: "dark", width: "wide" },
};

export const LightBoundary: Story = {
  args: { theme: "light", width: "boundary" },
};

export const DarkBoundary: Story = {
  args: { theme: "dark", width: "boundary" },
};

export const LightCompact: Story = {
  args: { theme: "light", width: "compact" },
};

export const DarkCompact: Story = {
  args: { theme: "dark", width: "compact" },
};

export const LightNarrow: Story = {
  args: { theme: "light", width: "narrow" },
};

export const DarkNarrow: Story = {
  args: { theme: "dark", width: "narrow" },
};

export const BulkSelection: Story = {
  args: {
    theme: "light",
    width: "wide",
    bulkSelection: true,
    focusVariant: "adaptive",
  },
  parameters: {
    docs: {
      description: {
        story: "一括選択モードのチェックボックスと一括タグ編集（タグを追加）を表示する。",
      },
    },
  },
};

export const TagEditMenuOpen: Story = {
  args: {
    theme: "light",
    width: "wide",
    bulkSelection: false,
    focusVariant: "adaptive",
    openMenuFeedId: SELECTED_FEED_ID,
  },
  parameters: {
    docs: {
      description: {
        story: "選択中の行で右クリック / Shift+F10 によるタグ編集メニューを開いた状態を表示する。",
      },
    },
  },
};
