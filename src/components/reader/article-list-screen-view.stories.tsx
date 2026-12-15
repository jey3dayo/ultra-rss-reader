import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { fn } from "storybook/test";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import { ArticleListItem } from "./article-list-item";
import { ArticleListScreenView } from "./article-list-screen-view";

function DarkStoryCanvas({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.add("dark");
    return () => {
      if (!wasDark) root.classList.remove("dark");
    };
  }, []);

  return children;
}

const darkCanvasParameters = { docs: { story: { inline: false, height: "calc(480px + 2rem)" } } };

function withDarkCanvas(Story: () => ReactNode) {
  return (
    <DarkStoryCanvas>
      <Story />
    </DarkStoryCanvas>
  );
}

const articleFixture = {
  id: "art-1",
  feed_id: "feed-1",
  title: "First Article",
  content_sanitized: "<p>Hello world</p>",
  summary: "A hello world article",
  url: "https://example.com/1",
  author: "Alice",
  published_at: "2026-03-25T10:00:00Z",
  thumbnail: null,
  is_read: false,
  is_starred: false,
};

const selectedJapaneseArticleFixture = {
  id: "art-selected-japanese",
  feed_id: "feed-1",
  title: "爆裂インフレ麻雀ローグライク『Hell Wait』発表。ジョーカー牌で点数爆盛り、敗北すれば“指…”",
  content_sanitized: "<p>個人ゲーム開発者のMondbekker氏は5月6日、『Hell Wait』を発表した。</p>",
  summary: "個人ゲーム開発者のMondbekker氏は5月6日、『Hell Wait』を発表した。",
  url: "https://example.com/hell-wait",
  author: null,
  published_at: "2026-05-06T07:30:00Z",
  thumbnail: null,
  is_read: false,
  is_starred: false,
};

const selectedShortJapaneseArticleFixture = {
  id: "art-selected-short-japanese",
  feed_id: "feed-1",
  title: "第57話",
  content_sanitized: "<p>三郷さんは甘すぎ上司にちょっとキビしい</p>",
  summary: "三郷さんは甘すぎ上司にちょっとキビしい",
  url: "https://example.com/episode-57",
  author: null,
  published_at: "2026-05-15T07:30:00Z",
  thumbnail: null,
  is_read: false,
  is_starred: false,
};

const garminWrapRegressionArticleFixture = {
  id: "art-garmin-wrap-regression",
  feed_id: "feed-1",
  title: "ガーミン（Garmin）のスポーツウォッチがAmazonでタイムセール中 トレーニング支援機能を備えた…",
  content_sanitized:
    "<p>Amazon.co.jpのガーミン（Garmin）ストアページでは同社のスポーツウォッチがタイムセール中だ。</p>",
  summary: "Amazon.co.jpのガーミン（Garmin）ストアページでは同社のスポーツウォッチがタイムセール中だ。",
  url: "https://example.com/garmin-sale",
  author: null,
  published_at: "2026-07-01T04:00:00Z",
  thumbnail: null,
  is_read: false,
  is_starred: false,
};

const scrollbarFillerArticles = Array.from({ length: 7 }, (_, index) => ({
  id: `art-scrollbar-${index + 1}`,
  feed_id: "feed-1",
  title: `スクロール確認用の記事 ${index + 1}`,
  content_sanitized: "<p>Scrollbar filler article.</p>",
  summary: "スクロールバーが出る高さを確保するための確認用テキストです。",
  url: `https://example.com/scrollbar-${index + 1}`,
  author: null,
  published_at: `2026-05-0${Math.min(index + 1, 9)}T08:00:00Z`,
  thumbnail: null,
  is_read: index % 2 === 0,
  is_starred: false,
}));

const meta = {
  title: "Reader/Article List/ArticleListScreenView",
  component: ArticleListScreenView,
  tags: ["autodocs"],
  args: {
    listAriaLabel: "Article list",
    listRef: { current: null },
    isLoading: false,
    loadingMessage: "Loading articles",
    emptyMessage: "No articles",
    groups: [
      {
        id: "today",
        label: "Today",
        showLabel: true,
        items: [
          {
            article: articleFixture,
            feedName: "Tech Blog",
            isSelected: false,
            isRecentlyRead: false,
          },
        ],
      },
    ],
    isActivePane: true,
    dimArchived: "true",
    textPreview: "true",
    imagePreviews: "off",
    selectionStyle: "modern",
    onSelectArticle: fn(),
  },
  decorators: [
    (Story) => (
      <div className="h-[480px] w-full max-w-[380px] overflow-hidden border border-border bg-card text-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ArticleListScreenView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Loading: Story = {
  args: {
    isLoading: true,
    groups: [],
  },
};

export const Empty: Story = {
  args: {
    groups: [],
  },
};

export const SetupEmpty: Story = {
  args: {
    groups: [],
    emptyStateVariant: "setup",
    emptyMessage: "New articles from sites you follow will appear here.",
  },
};

export const SelectedJapaneseUnreadWithScrollbar: Story = {
  args: {
    groups: [
      {
        id: "today",
        label: "今日",
        showLabel: true,
        items: [
          {
            article: selectedJapaneseArticleFixture,
            feedName: "AUTOMATON",
            isSelected: true,
            isRecentlyRead: false,
          },
          ...scrollbarFillerArticles.map((article) => ({
            article,
            feedName: "AUTOMATON",
            isSelected: false,
            isRecentlyRead: false,
          })),
        ],
      },
    ],
  },
};

export const SelectedJapaneseUnreadWithoutScrollbar: Story = {
  args: {
    listAriaLabel: "記事一覧",
    groups: [
      {
        id: "may-15",
        label: "2026年5月15日",
        showLabel: true,
        items: [
          {
            article: selectedShortJapaneseArticleFixture,
            feedName: "コミック",
            isSelected: true,
            isRecentlyRead: false,
          },
        ],
      },
    ],
  },
};

export const SelectedJapaneseUnreadWithScrollbarLight: Story = {
  args: SelectedJapaneseUnreadWithScrollbar.args,
  name: "Selected Japanese Unread With Scrollbar / Light",
};

export const SelectedJapaneseUnreadWithScrollbarDark: Story = {
  args: SelectedJapaneseUnreadWithScrollbar.args,
  name: "Selected Japanese Unread With Scrollbar / Dark",
  decorators: [withDarkCanvas],
  parameters: darkCanvasParameters,
};

export const DenseNarrowViewport: Story = {
  parameters: denseNarrowViewportParameters,
  args: {
    listAriaLabel: "記事一覧",
    groups: [
      {
        id: "dense-today",
        label: "今日",
        showLabel: true,
        items: [
          {
            article: selectedJapaneseArticleFixture,
            feedName: "AUTOMATON",
            isSelected: true,
            isRecentlyRead: false,
          },
          ...scrollbarFillerArticles.slice(0, 5).map((article) => ({
            article,
            feedName: "テックニュースまとめ",
            isSelected: false,
            isRecentlyRead: false,
          })),
        ],
      },
    ],
  },
};

function ClassicSelectionClickToggleRegressionStory() {
  const [selectedArticleId, setSelectedArticleId] = useState("art-garmin-toggle-a");
  const articleIds = ["art-garmin-toggle-a", "art-garmin-toggle-b"] as const;

  return (
    <div role="listbox" aria-label="Articles">
      {articleIds.map((articleId) => (
        <ArticleListItem
          key={articleId}
          article={{ ...garminWrapRegressionArticleFixture, id: articleId }}
          isSelected={selectedArticleId === articleId}
          isActivePane={selectedArticleId === articleId}
          isRecentlyRead={false}
          dimArchived="true"
          textPreview="true"
          imagePreviews="off"
          selectionStyle="classic"
          feedName="INTERNET Watch"
          onSelect={() => setSelectedArticleId(articleId)}
        />
      ))}
    </div>
  );
}

export const ClassicSelectionClickToggleRegression: Story = {
  name: "Classic Selection Click Toggle Regression",
  decorators: [withDarkCanvas],
  parameters: darkCanvasParameters,
  render: () => <ClassicSelectionClickToggleRegressionStory />,
};
