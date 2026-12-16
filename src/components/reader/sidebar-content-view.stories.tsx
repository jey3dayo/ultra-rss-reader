import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { fn } from "storybook/test";
import i18n from "@/lib/i18n";
import { usePreferencesStore } from "@/stores/preferences-store";
import type { FeedTreeFeedViewModel } from "./feed-tree.types";
import { FeedTreeView } from "./feed-tree-view";
import { SidebarContentView } from "./sidebar-content-view";
import { SidebarTagSection } from "./sidebar-tag-section";

const t = i18n.getFixedT("ja", "sidebar");
const feeds: FeedTreeFeedViewModel[] = [
  "デザインの週報",
  "Web アクセシビリティの最新事例と実践のためのニュースレター",
  "タイポグラフィ通信",
  "フロントエンドの話題",
  "プロダクト開発メモ",
  "写真と編集",
  "開発ツールの新着情報",
  "ローカルニュース",
].map((title, index) => ({
  id: `feed-${index}`,
  accountId: "account-1",
  folderId: null,
  title,
  url: `https://example.invalid/${index}.xml`,
  siteUrl: "https://example.invalid",
  unreadCount: index === 1 ? 1234 : index,
  readerMode: "inherit",
  webPreviewMode: "inherit",
  isSelected: index === 1,
  grayscaleFavicon: false,
}));

const shortList = feeds.slice(0, 3);

type SidebarDemoProps = {
  narrow?: boolean;
  initiallyOpen?: boolean;
};

function SidebarDemo({ narrow = false, initiallyOpen = true }: SidebarDemoProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [feedsOpen, setFeedsOpen] = useState(initiallyOpen);
  const [tagsOpen, setTagsOpen] = useState(true);

  return (
    <nav
      aria-label={t("subscriptions")}
      className="flex max-w-full flex-col bg-sidebar text-sidebar-foreground"
      style={{ width: narrow ? 200 : 280, height: narrow ? 300 : 460 }}
    >
      <SidebarContentView
        viewportRef={viewportRef}
        subscriptionsLabel={t("subscriptions")}
        isFeedsSectionOpen={feedsOpen}
        onToggleFeedsSection={() => setFeedsOpen((open) => !open)}
        feedTree={
          <FeedTreeView
            isOpen={feedsOpen}
            folders={[]}
            unfolderedFeeds={narrow ? feeds : shortList}
            unfolderedLabel={t("no_folder")}
            displayFavicons={false}
            emptyState={{ kind: "hidden" }}
            onToggleFolder={fn()}
            onSelectFeed={fn()}
          />
        }
        tagSection={
          <SidebarTagSection
            tagsLabel={t("tags")}
            isOpen={tagsOpen}
            onToggleOpen={() => setTagsOpen((open) => !open)}
            tags={[{ id: "saved", name: "保存用", color: null, articleCount: 8, isSelected: false }]}
            onSelectTag={fn()}
          />
        }
        subscriptionsIndexLabel={t("subscriptions_index")}
        subscriptionsIndexShortLabel={t("subscriptions_index_short")}
        formatSubscriptionsIndexFetchErrors={null}
        settingsLabel={t("settings")}
        themeToggleLabel={t("theme_toggle")}
        onOpenSubscriptionsIndex={fn()}
        onOpenSettings={fn()}
        onFocusAccountList={fn()}
      />
    </nav>
  );
}

const meta = {
  title: "Reader/Sidebar/SidebarContentView",
  component: SidebarDemo,
  render: (args) => <SidebarDemo key={String(args.initiallyOpen)} {...args} />,
  tags: ["autodocs"],
  parameters: { docs: { story: { inline: false, height: "calc(460px + 2rem)" } } },
  beforeEach: () => {
    const { setPref } = usePreferencesStore.getState();
    usePreferencesStore.setState({ setPref: fn() });
    return () => usePreferencesStore.setState({ setPref });
  },
} satisfies Meta<typeof SidebarDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Collapsed: Story = { args: { initiallyOpen: false } };

export const NarrowWithScroll: Story = { args: { narrow: true } };
