import { renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedDto } from "@/api/tauri-commands";
import { useSidebarSources } from "@/components/reader/hooks/sidebar/use-sidebar-sources";

setupBrowserTestDom();

const {
  useAccountsMock,
  useFeedsMock,
  useFoldersMock,
  useTagsMock,
  useTagArticleCountsMock,
  useFeedStarredCountsMock,
  useAccountStarredCountMock,
  useSidebarAccountStatusLabelsMock,
} = vi.hoisted(() => ({
  useAccountsMock: vi.fn(),
  useFeedsMock: vi.fn(),
  useFoldersMock: vi.fn(),
  useTagsMock: vi.fn(),
  useTagArticleCountsMock: vi.fn(),
  useFeedStarredCountsMock: vi.fn(),
  useAccountStarredCountMock: vi.fn(),
  useSidebarAccountStatusLabelsMock: vi.fn(),
}));

vi.mock("@/hooks/use-accounts", () => ({
  useAccounts: (...args: unknown[]) => useAccountsMock(...args),
}));

vi.mock("@/hooks/use-feeds", () => ({
  useFeeds: (...args: unknown[]) => useFeedsMock(...args),
}));

vi.mock("@/hooks/use-folders", () => ({
  useFolders: (...args: unknown[]) => useFoldersMock(...args),
}));

vi.mock("@/hooks/use-tags", () => ({
  useTags: (...args: unknown[]) => useTagsMock(...args),
  useTagArticleCounts: (...args: unknown[]) => useTagArticleCountsMock(...args),
}));

vi.mock("@/hooks/use-articles", () => ({
  useAccountStarredCount: (...args: unknown[]) => useAccountStarredCountMock(...args),
}));

vi.mock("@/hooks/use-feed-starred-counts", () => ({
  useFeedStarredCounts: (...args: unknown[]) => useFeedStarredCountsMock(...args),
}));

vi.mock("@/components/reader/hooks/sidebar/use-sidebar-account-status-labels", () => ({
  useSidebarAccountStatusLabels: (...args: unknown[]) => useSidebarAccountStatusLabelsMock(...args),
}));

const makeFeed = (overrides: Partial<FeedDto> & { id: string }): FeedDto => ({
  account_id: "acc-1",
  folder_id: null,
  remote_id: null,
  title: "Feed",
  url: "https://example.com/feed.xml",
  site_url: "https://example.com",
  unread_count: 0,
  reader_mode: "on",
  web_preview_mode: "off",
  created_at: null,
  icon_url: null,
  ...overrides,
});

describe("useSidebarSources starredCountByFeedId", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAccountsMock.mockReturnValue({ data: [] });
    useFoldersMock.mockReturnValue({ data: [] });
    useTagsMock.mockReturnValue({ data: [] });
    useTagArticleCountsMock.mockReturnValue({ data: {} });
    useAccountStarredCountMock.mockReturnValue({ data: 0 });
    useSidebarAccountStatusLabelsMock.mockReturnValue({});
  });

  it("shows per-feed starred counts beyond one page of starred articles", async () => {
    useFeedsMock.mockReturnValue({
      data: [makeFeed({ id: "feed-a" }), makeFeed({ id: "feed-b" })],
    });
    useFeedStarredCountsMock.mockReturnValue({
      data: [
        { feed_id: "feed-a", starred_count: 30 },
        { feed_id: "feed-b", starred_count: 21 },
      ],
    });

    const { result } = renderHook(() => useSidebarSources({ selectedAccountId: "acc-1" }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.starredCountByFeedId.get("feed-a")).toBe(30);
    });
    expect(result.current.starredCountByFeedId.get("feed-b")).toBe(21);
    expect(Array.from(result.current.starredCountByFeedId.values()).reduce((sum, count) => sum + count, 0)).toBe(51);
  });

  it("omits feeds with a zero starred count", async () => {
    useFeedsMock.mockReturnValue({
      data: [makeFeed({ id: "feed-a" }), makeFeed({ id: "feed-b" })],
    });
    useFeedStarredCountsMock.mockReturnValue({
      data: [
        { feed_id: "feed-a", starred_count: 0 },
        { feed_id: "feed-b", starred_count: 4 },
      ],
    });

    const { result } = renderHook(() => useSidebarSources({ selectedAccountId: "acc-1" }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.starredCountByFeedId.has("feed-b")).toBe(true);
    });
    expect(result.current.starredCountByFeedId.has("feed-a")).toBe(false);
  });
});
