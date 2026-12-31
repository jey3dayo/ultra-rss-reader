import { renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { describe, expect, it } from "vite-plus/test";
import type { FeedDto, FolderDto } from "@/api/tauri-commands";
import { useSidebarFeedTree } from "@/components/reader/hooks/sidebar/use-sidebar-feed-tree";

setupBrowserTestDom();

const folders: FolderDto[] = [
  { id: "folder-z", account_id: "acc-1", name: "Zulu Folder", sort_order: 2 },
  { id: "folder-a", account_id: "acc-1", name: "Alpha Folder", sort_order: 1 },
];

const feeds: FeedDto[] = [
  {
    id: "feed-z-2",
    account_id: "acc-1",
    folder_id: "folder-z",
    remote_id: null,
    title: "Zulu Feed",
    url: "https://example.com/zulu-2.xml",
    site_url: "https://example.com/zulu-2",
    icon_url: null,
    unread_count: 1,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-z-1",
    account_id: "acc-1",
    folder_id: "folder-z",
    remote_id: null,
    title: "Alpha Feed",
    url: "https://example.com/zulu-1.xml",
    site_url: "https://example.com/zulu-1",
    icon_url: null,
    unread_count: 2,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-a-2",
    account_id: "acc-1",
    folder_id: "folder-a",
    remote_id: null,
    title: "Mike Feed",
    url: "https://example.com/alpha-2.xml",
    site_url: "https://example.com/alpha-2",
    icon_url: null,
    unread_count: 3,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-a-1",
    account_id: "acc-1",
    folder_id: "folder-a",
    remote_id: null,
    title: "Bravo Feed",
    url: "https://example.com/alpha-1.xml",
    site_url: "https://example.com/alpha-1",
    icon_url: null,
    unread_count: 4,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-u-2",
    account_id: "acc-1",
    folder_id: null,
    remote_id: null,
    title: "Charlie Feed",
    url: "https://example.com/unfoldered-2.xml",
    site_url: "https://example.com/unfoldered-2",
    icon_url: null,
    unread_count: 5,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-u-1",
    account_id: "acc-1",
    folder_id: null,
    remote_id: null,
    title: "Delta Feed",
    url: "https://example.com/unfoldered-1.xml",
    site_url: "https://example.com/unfoldered-1",
    icon_url: null,
    unread_count: 6,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
];

describe("useSidebarFeedTree", () => {
  it("keeps folders alphabetical while preserving backend feed order for newest-first subscriptions", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds,
        folders,
        selection: { type: "all" },
        viewMode: "all",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "newest_first",
        grayscaleFavicons: false,
        draggedFeedId: null,
      }),
    );

    expect(result.current.sortedFolderList.map((folder) => folder.id)).toEqual(["folder-a", "folder-z"]);
    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a", "folder-z"]);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-2", "feed-a-1"]);
    expect(result.current.feedTreeFolders[1]?.feeds.map((feed) => feed.id)).toEqual(["feed-z-2", "feed-z-1"]);
    expect(result.current.unfolderedFeedViews.map((feed) => feed.id)).toEqual(["feed-u-2", "feed-u-1"]);
  });

  it("uses manual folder order when folder order mode is manual", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds,
        folders,
        selection: { type: "all" },
        viewMode: "all",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "newest_first",
        grayscaleFavicons: false,
        draggedFeedId: null,
        folderOrderMode: "manual",
      }),
    );

    expect(result.current.sortedFolderList.map((folder) => folder.id)).toEqual(["folder-a", "folder-z"]);
  });

  it("does not reorder the caller-owned folders array", () => {
    const originalFolderOrder = folders.map((folder) => folder.id);

    renderHook(() =>
      useSidebarFeedTree({
        feeds,
        folders,
        selection: { type: "all" },
        viewMode: "all",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
      }),
    );

    expect(folders.map((folder) => folder.id)).toEqual(originalFolderOrder);
  });

  it("sorts sidebar subscription feeds by title when alphabetical is selected", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds,
        folders,
        selection: { type: "all" },
        viewMode: "all",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
      }),
    );

    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-1", "feed-a-2"]);
    expect(result.current.feedTreeFolders[1]?.feeds.map((feed) => feed.id)).toEqual(["feed-z-1", "feed-z-2"]);
    expect(result.current.unfolderedFeedViews.map((feed) => feed.id)).toEqual(["feed-u-2", "feed-u-1"]);
  });

  it("shows only unread feeds and folders in unread view", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds: feeds.map((feed) =>
          feed.id === "feed-a-2" || feed.id === "feed-z-2" || feed.id === "feed-u-1"
            ? { ...feed, unread_count: 0 }
            : feed,
        ),
        folders,
        selection: { type: "all" },
        viewMode: "unread",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a", "folder-z"]);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-1"]);
    expect(result.current.feedTreeFolders[1]?.feeds.map((feed) => feed.id)).toEqual(["feed-z-1"]);
    expect(result.current.unfolderedFeedViews.map((feed) => feed.id)).toEqual(["feed-u-2"]);
  });

  it("shows starred feed counts and visible feed counts for folders in starred view", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds,
        folders,
        selection: { type: "all" },
        viewMode: "starred",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
        starredCountByFeedId: new Map([
          ["feed-a-2", 2],
          ["feed-u-1", 1],
        ]),
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a"]);
    expect(result.current.feedTreeFolders[0]?.unreadCount).toBe(1);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-2"]);
    expect(result.current.feedTreeFolders[0]?.feeds[0]?.unreadCount).toBe(2);
    expect(result.current.unfolderedFeedViews.map((feed) => feed.id)).toEqual(["feed-u-1"]);
    expect(result.current.unfolderedFeedViews[0]?.unreadCount).toBe(1);
  });

  it("keeps the selected feed visible in unread view once its unread count reaches zero", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds: feeds.map((feed) =>
          feed.id === "feed-a-2" || feed.id === "feed-z-2" || feed.id === "feed-u-1"
            ? { ...feed, unread_count: 0 }
            : feed,
        ),
        folders,
        selection: { type: "feed", feedId: "feed-a-2" },
        viewMode: "unread",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a", "folder-z"]);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-1", "feed-a-2"]);
    expect(result.current.feedTreeFolders[1]?.feeds.map((feed) => feed.id)).toEqual(["feed-z-1"]);
    expect(result.current.unfolderedFeedViews.map((feed) => feed.id)).toEqual(["feed-u-2"]);
  });

  it("still hides an unselected feed in unread view once its unread count reaches zero", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds: feeds.map((feed) =>
          feed.id === "feed-a-2" || feed.id === "feed-z-2" || feed.id === "feed-u-1"
            ? { ...feed, unread_count: 0 }
            : feed,
        ),
        folders,
        // Some other feed is selected, so the zero-unread feeds must not be
        // exempted from the unread filter.
        selection: { type: "feed", feedId: "feed-a-1" },
        viewMode: "unread",
        expandedFolderIds: new Set(["folder-a", "folder-z"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a", "folder-z"]);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-1"]);
    expect(result.current.feedTreeFolders[1]?.feeds.map((feed) => feed.id)).toEqual(["feed-z-1"]);
    expect(result.current.unfolderedFeedViews.map((feed) => feed.id)).toEqual(["feed-u-2"]);
  });

  it("keeps starred feeds visible even when they have no unread articles", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds: feeds.map((feed) => (feed.id === "feed-a-2" ? { ...feed, unread_count: 0 } : feed)),
        folders,
        selection: { type: "all" },
        viewMode: "starred",
        expandedFolderIds: new Set(["folder-a"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
        starredCountByFeedId: new Map([["feed-a-2", 1]]),
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a"]);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-2"]);
    expect(result.current.feedTreeFolders[0]?.feeds[0]?.unreadCount).toBe(1);
  });

  it("hides the folder badge in starred view when its only visible feed is the selected, unstarred feed", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        // folder-a's only remaining feed is unstarred and selected, so it is
        // kept visible by the selection guard but must not inflate the badge.
        feeds: feeds.filter((feed) => feed.id !== "feed-a-1"),
        folders,
        selection: { type: "feed", feedId: "feed-a-2" },
        viewMode: "starred",
        expandedFolderIds: new Set(["folder-a"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
        starredCountByFeedId: new Map(),
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a"]);
    expect(result.current.feedTreeFolders[0]?.unreadCount).toBe(0);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-2"]);
    expect(result.current.feedTreeFolders[0]?.feeds[0]?.unreadCount).toBe(0);
  });

  it("counts only actually-starred feeds for the folder badge in starred view when the selected feed has zero stars", () => {
    const { result } = renderHook(() =>
      useSidebarFeedTree({
        feeds,
        folders,
        // feed-a-2 is selected but unstarred, so it stays visible without
        // counting toward folder-a's starred badge.
        selection: { type: "feed", feedId: "feed-a-2" },
        viewMode: "starred",
        expandedFolderIds: new Set(["folder-a"]),
        sortSubscriptions: "alphabetical",
        grayscaleFavicons: false,
        draggedFeedId: null,
        starredCountByFeedId: new Map([["feed-a-1", 2]]),
      }),
    );

    expect(result.current.feedTreeFolders.map((folder) => folder.id)).toEqual(["folder-a"]);
    expect(result.current.feedTreeFolders[0]?.unreadCount).toBe(1);
    expect(result.current.feedTreeFolders[0]?.feeds.map((feed) => feed.id)).toEqual(["feed-a-1", "feed-a-2"]);
  });
});
