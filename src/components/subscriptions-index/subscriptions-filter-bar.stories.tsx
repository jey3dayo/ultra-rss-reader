import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import { cn } from "cn";
import { useRef, useState } from "react";
import { fn } from "storybook/test";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { resolveSubscriptionListGroupKey } from "@/lib/subscriptions/subscriptions-index";
import type {
  SubscriptionFilterOption,
  SubscriptionListRow,
  SubscriptionSummaryFilterKey,
} from "@/lib/subscriptions/subscriptions-index.types";
import {
  SubscriptionFilterDialog,
  type SubscriptionFilterLabels,
  SubscriptionTags,
  useSubscriptionTags,
} from "./subscription-tags";
import {
  SubscriptionsFilterBar,
  type SubscriptionsFilterBarModel,
  type SubscriptionsFilterBarProps,
} from "./subscriptions-filter-bar";
import { SubscriptionsListPaneHeader } from "./subscriptions-list-pane-header";

const frequentCriteria = "直近30日で20本以上かつ未読50件以上";
const STORY_ACCOUNT_ID = "acc-story";

function buildModel(counts: {
  all: number | null;
  stale: number | null;
  frequent: number | null;
  fetchErrors?: number;
  active?: SubscriptionFilterOption["filterKey"];
}): SubscriptionsFilterBarModel {
  const active = counts.active ?? "all";
  const options: SubscriptionFilterOption[] = [
    { filterKey: "all", label: "総購読数", count: counts.all, isActive: active === "all" },
    { filterKey: "stale", label: "90日以上未更新", count: counts.stale, isActive: active === "stale" },
    {
      filterKey: "frequent",
      label: "更新過多",
      count: counts.frequent,
      isActive: active === "frequent",
      tooltip: frequentCriteria,
    },
  ];
  if (counts.fetchErrors !== undefined) {
    options.push({
      filterKey: "fetch_errors",
      label: "取得エラー",
      count: counts.fetchErrors,
      isActive: active === "fetch_errors",
    });
  }
  return { ariaLabel: "購読の絞り込み", options, activeDescription: null };
}

function buildFeed(overrides: Partial<FeedDto>): FeedDto {
  return {
    id: "feed-1",
    account_id: STORY_ACCOUNT_ID,
    folder_id: "folder-1",
    remote_id: null,
    title: "Example Feed",
    url: "https://site.example/feed.xml",
    site_url: "https://site.example",
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
    ...overrides,
    icon_url: overrides.icon_url ?? null,
  };
}

function buildRow(
  overrides: Partial<FeedDto>,
  folder: { id: string | null; name: string | null },
): SubscriptionListRow {
  return {
    feed: buildFeed(overrides),
    folderId: folder.id,
    folderName: folder.name,
    latestArticleAt: "2026-05-01T10:00:00Z",
    latestArticleDays: 40,
    inactiveDays: 40,
    recentArticleCount: 0,
    status: { labelKey: "normal" },
    reasonTooltipKey: null,
  };
}

const baseRows: SubscriptionListRow[] = [
  buildRow(
    { id: "feed-1", title: "Example Feed", site_url: "https://site.example", url: "https://site.example/feed.xml" },
    { id: "folder-1", name: "Work" },
  ),
  buildRow(
    {
      id: "feed-2",
      folder_id: "folder-2",
      title: "Design Feed",
      site_url: "https://other.example",
      url: "https://other.example/feed.xml",
    },
    { id: "folder-2", name: "Design" },
  ),
  buildRow(
    {
      id: "feed-3",
      folder_id: null,
      title: "No Folder Feed",
      site_url: "https://news.example",
      url: "https://news.example/feed.xml",
    },
    { id: null, name: null },
  ),
];

const baseTags: FeedTagDto[] = [
  { id: "tag-web", account_id: STORY_ACCOUNT_ID, name: "Web", feed_ids: ["feed-1", "feed-3"] },
  { id: "tag-design", account_id: STORY_ACCOUNT_ID, name: "Design", feed_ids: ["feed-2"] },
];

const longFolderName = "LongUnbrokenFolderNameForNarrowLayoutCheck";
const longHost = "very-long-hostname-for-subscription-filter-relayout.example.com";
const longTagName = "LongUnbrokenSubscriptionTagNameForNarrowPane";

const longRows: SubscriptionListRow[] = [
  buildRow(
    {
      id: "feed-long-1",
      folder_id: "folder-long",
      title: "Long Folder Feed",
      site_url: `https://${longHost}`,
      url: `https://${longHost}/feed.xml`,
    },
    { id: "folder-long", name: longFolderName },
  ),
  buildRow(
    {
      id: "feed-long-2",
      folder_id: "folder-2",
      title: "Design Feed",
      site_url: "https://other.example",
      url: "https://other.example/feed.xml",
    },
    { id: "folder-2", name: "Design" },
  ),
  buildRow(
    {
      id: "feed-long-3",
      folder_id: null,
      title: "No Folder Feed",
      site_url: "https://news.example",
      url: "https://news.example/feed.xml",
    },
    { id: null, name: null },
  ),
];

const manyLongTags: FeedTagDto[] = Array.from({ length: 24 }, (_, index) => ({
  id: `story-tag-${index + 1}`,
  account_id: STORY_ACCOUNT_ID,
  name:
    index === 0
      ? longTagName
      : index === 1
        ? "購読タグのとても長い名前が折り返されずにはみ出さないか確認するためのタグ"
        : `Tag ${String(index + 1).padStart(2, "0")}`,
  feed_ids: [longRows[index % longRows.length]?.feed.id ?? "feed-long-1"],
}));

const longHosts = [
  longHost,
  "another-very-long-hostname-for-suggestion-list.example.org",
  "design.example",
  "news.example",
  "other.example",
  "site.example",
];

const filterDialogLabels: SubscriptionFilterLabels = {
  title: "Folder, host and feed tags",
  description:
    "Feeds must match all specified filter types. For feed tags, a match with any selected feed tag is enough.",
  cancel: "Cancel",
  apply: "Apply filters",
  folder: "Folder",
  host: "Hostname",
  all: "All",
  hostNoMatch: "No matching hostname.",
  any: "Feed tags (match any)",
  untagged: "No feed tags",
};

type HeaderStoryProps = {
  rows?: SubscriptionListRow[];
  initialFilters?: Parameters<typeof useSubscriptionTags>[2];
  loadFailure?: SubscriptionsFilterBarProps["loadFailure"];
  narrow?: boolean;
  twoPane?: boolean;
  activeFilter?: SubscriptionSummaryFilterKey;
};

function prepareFilterStory(tags: FeedTagDto[]) {
  return async () => {
    await loadI18nResourceNamespace(i18n, "subscriptions");
    const restore = installStoryRuntimeTauriInternals();
    mockIPC((command) => {
      if (command === "list_feed_tags") {
        return tags;
      }
      throw new Error(`Unhandled story command: ${command}`);
    });
    return restore;
  };
}

function prepareFilterFailureStory() {
  return async () => {
    await loadI18nResourceNamespace(i18n, "subscriptions");
    const restore = installStoryRuntimeTauriInternals();
    mockIPC((command) => {
      if (command === "list_feed_tags") {
        throw new Error("Tag list unavailable");
      }
      throw new Error(`Unhandled story command: ${command}`);
    });
    return restore;
  };
}

function FilterHeaderStory({
  rows = baseRows,
  initialFilters,
  loadFailure = null,
  narrow = false,
  twoPane = false,
  activeFilter: initialActiveFilter = "all",
}: HeaderStoryProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<SubscriptionSummaryFilterKey>(initialActiveFilter);
  const state = useSubscriptionTags(STORY_ACCOUNT_ID, rows, initialFilters);
  const filterBar: SubscriptionsFilterBarModel = {
    ariaLabel: "Subscription filters",
    activeDescription: null,
    options: [
      { filterKey: "all", label: "All subscriptions", count: rows.length, isActive: activeFilter === "all" },
      { filterKey: "stale", label: "90+ days without updates", count: 1, isActive: activeFilter === "stale" },
      { filterKey: "frequent", label: "High update volume", count: 0, isActive: activeFilter === "frequent" },
    ],
  };
  return (
    <div
      className={cn(
        // The tag overview's visible counts are outside its aria-label; hide them here so this layout story stays axe-clean.
        "min-w-0 bg-background p-4 [&_nav_[aria-hidden='true']]:hidden",
        narrow ? "w-[20rem] max-w-full" : twoPane ? "w-[47.5rem] max-w-full" : "w-full max-w-[36rem]",
      )}
    >
      <SubscriptionTags
        state={state}
        accountId={STORY_ACCOUNT_ID}
        onEditFeed={() => undefined}
        endSelection={() => undefined}
        heading={headingRef}
      >
        <SubscriptionsListPaneHeader
          heading="All subscriptions"
          headingId="story-subscriptions-heading"
          headingRef={headingRef}
          searchQuery={searchQuery}
          searchLabel="Search subscriptions"
          searchPlaceholder="Search subscriptions"
          filterBar={{ model: filterBar, loadFailure, onSelect: setActiveFilter }}
          onSearchQueryChange={setSearchQuery}
        />
      </SubscriptionTags>
    </div>
  );
}

const meta = {
  title: "Subscriptions/Summary/SubscriptionsFilterBar",
  component: SubscriptionsFilterBar,
  tags: ["autodocs"],
  args: {
    model: buildModel({ all: 42, stale: 8, frequent: 6 }),
    onSelect: fn(),
  },
  decorators: [
    (Story) => (
      <div className="min-h-32 bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SubscriptionsFilterBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithFetchErrors: Story = {
  args: { model: buildModel({ all: 42, stale: 8, frequent: 6, fetchErrors: 2, active: "fetch_errors" }) },
};

export const CountsUnavailable: Story = {
  args: {
    model: buildModel({ all: 42, stale: null, frequent: null }),
    loadFailure: {
      message: "購読の集計を読み込めませんでした。",
      retryLabel: "再試行",
      retrying: false,
      onRetry: fn(),
    },
  },
};

export const SearchHeaderNoConditions: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(baseTags),
};

export const SearchHeaderNoTags: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory([]),
};

export const SearchHeaderSingleTag: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(baseTags.slice(0, 1)),
};

export const SearchHeaderTagLoadFailure: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterFailureStory(),
};

export const SearchHeaderSummaryLoadFailure: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory
        loadFailure={{
          message: "Subscription summaries could not be loaded.",
          retryLabel: "Retry",
          retrying: false,
          onRetry: fn(),
        }}
      />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(baseTags),
};

export const SearchHeaderMultipleConditions: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory
        initialFilters={{
          folder: resolveSubscriptionListGroupKey("folder-1"),
          host: "site.example",
          tagIds: ["tag-web"],
          untagged: false,
        }}
      />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(baseTags),
};

export const SearchHeaderLongCandidatesManyTags: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory
        rows={longRows}
        initialFilters={{
          folder: resolveSubscriptionListGroupKey("folder-long"),
          host: longHost,
          tagIds: ["story-tag-1", "story-tag-2"],
          untagged: false,
        }}
      />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(manyLongTags),
};

export const SearchHeaderManyTagsTwoPaneWidth: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory twoPane rows={longRows} activeFilter="stale" />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(manyLongTags),
};

export const SearchHeaderNarrow: Story = {
  render: () => (
    <StoryQueryClientProvider>
      <FilterHeaderStory
        narrow
        rows={longRows}
        initialFilters={{
          folder: resolveSubscriptionListGroupKey("folder-long"),
          host: longHost,
          tagIds: ["story-tag-1", "story-tag-2"],
          untagged: false,
        }}
      />
    </StoryQueryClientProvider>
  ),
  beforeEach: prepareFilterStory(manyLongTags),
};

export const FilterDialogManyTags: Story = {
  render: () => (
    <SubscriptionFilterDialog
      initialFilters={{
        folder: resolveSubscriptionListGroupKey("folder-long"),
        host: longHost,
        tagIds: ["story-tag-1"],
        untagged: false,
      }}
      folders={[
        { value: resolveSubscriptionListGroupKey("folder-long"), label: longFolderName },
        { value: resolveSubscriptionListGroupKey("folder-2"), label: "Design" },
      ]}
      hosts={longHosts}
      tags={manyLongTags}
      labels={filterDialogLabels}
      onApply={fn()}
      onClose={fn()}
    />
  ),
};

export const FilterDialogNoSelection: Story = {
  render: () => (
    <SubscriptionFilterDialog
      initialFilters={{ folder: "", host: "", tagIds: [], untagged: false }}
      folders={[{ value: resolveSubscriptionListGroupKey("folder-2"), label: "Design" }]}
      hosts={["design.example", "site.example"]}
      tags={baseTags}
      labels={filterDialogLabels}
      onApply={fn()}
      onClose={fn()}
    />
  ),
};
