import type { Meta, StoryObj } from "@storybook/react-vite";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { TooltipProvider } from "@/design-system";
import { SelectionSummaryEmptyState } from "./article-selection-summary";

const emptyStats = {
  articleCount: 0,
  feedCount: 0,
  unreadCount: 0,
  todayArticleCount: 0,
  weekArticleCount: 0,
  recentFeeds: [],
  latestArticlePublishedAt: null,
};

const meta = {
  title: "Reader/Article/SelectionSummaryEmptyState",
  component: SelectionSummaryEmptyState,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <StoryQueryClientProvider>
        <TooltipProvider>
          <div className="h-[480px] w-full max-w-3xl">
            <Story />
          </div>
        </TooltipProvider>
      </StoryQueryClientProvider>
    ),
  ],
} satisfies Meta<typeof SelectionSummaryEmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllCaughtUp: Story = {
  args: {
    summary: { ...emptyStats, kind: "smart", smartKind: "unread" },
  },
};

export const Starred: Story = {
  args: {
    summary: {
      ...emptyStats,
      kind: "smart",
      smartKind: "starred",
      articleCount: 42,
      feedCount: 7,
      unreadCount: 3,
      todayArticleCount: 1,
      weekArticleCount: 5,
    },
  },
};

export const FolderInNarrowPane: Story = {
  args: {
    summary: {
      ...emptyStats,
      kind: "folder",
      folder: { id: "engineering", account_id: "reader", name: "Engineering & Developer Tools", sort_order: 0 },
      feedCount: 58,
      articleCount: 2100,
      unreadCount: 1234,
    },
  },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
};
