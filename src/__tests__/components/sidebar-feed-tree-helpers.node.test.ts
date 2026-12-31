import { describe, expect, it } from "vite-plus/test";
import type { FeedDto, FolderDto } from "@/api/tauri-commands";
import {
  buildSidebarFeedTreeFolders,
  getVisibleSidebarFeeds,
  getVisibleSidebarFeedTreeData,
  mapFeedsToFeedTreeViewModels,
  sortSidebarSubscriptionFeeds,
} from "@/lib/sidebar/sidebar-feed-tree";

const folders: FolderDto[] = [
  { id: "folder-1", account_id: "acc-1", name: "Folder 1", sort_order: 0 },
  { id: "folder-2", account_id: "acc-1", name: "Folder 2", sort_order: 1 },
];

const feeds: FeedDto[] = [
  {
    id: "feed-a",
    account_id: "acc-1",
    folder_id: "folder-1",
    remote_id: null,
    title: "Feed A",
    url: "https://example.com/a.xml",
    site_url: "https://example.com/a",
    icon_url: null,
    unread_count: 3,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-b",
    account_id: "acc-1",
    folder_id: "folder-1",
    remote_id: null,
    title: "Feed B",
    url: "https://example.com/b.xml",
    site_url: "https://example.com/b",
    icon_url: null,
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-c",
    account_id: "acc-1",
    folder_id: null,
    remote_id: null,
    title: "Feed C",
    url: "https://example.com/c.xml",
    site_url: "https://example.com/c",
    icon_url: null,
    unread_count: 1,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
];

const feedsByFolder = new Map<string, FeedDto[]>([["folder-1", feeds.filter((feed) => feed.folder_id === "folder-1")]]);

describe("getVisibleSidebarFeedTreeData", () => {
  it("preserves incoming sidebar feed order for newest-first subscription sorting", () => {
    expect(sortSidebarSubscriptionFeeds([feeds[1], feeds[0], feeds[2]], "newest_first").map((feed) => feed.id)).toEqual(
      ["feed-b", "feed-a", "feed-c"],
    );
  });

  it("sorts sidebar feeds by title for alphabetical subscription sorting", () => {
    expect(sortSidebarSubscriptionFeeds([feeds[2], feeds[1], feeds[0]], "alphabetical").map((feed) => feed.id)).toEqual(
      ["feed-a", "feed-b", "feed-c"],
    );
  });

  it("sorts feeds before applying the unread filter", () => {
    expect(
      getVisibleSidebarFeeds(feeds, "unread", (candidateFeeds) => [...candidateFeeds].reverse()).map((feed) => feed.id),
    ).toEqual(["feed-c", "feed-a"]);
  });

  it("filters starred view by per-feed starred counts", () => {
    expect(
      getVisibleSidebarFeeds(
        feeds,
        "starred",
        (candidateFeeds) => candidateFeeds,
        null,
        new Map([
          ["feed-a", 0],
          ["feed-b", 2],
          ["feed-c", 1],
        ]),
      ).map((feed) => feed.id),
    ).toEqual(["feed-b", "feed-c"]);
  });

  it("keeps the selected feed visible in unread view once its unread count reaches zero", () => {
    expect(
      getVisibleSidebarFeeds(feeds, "unread", (candidateFeeds) => candidateFeeds, "feed-b").map((feed) => feed.id),
    ).toEqual(["feed-a", "feed-b", "feed-c"]);
  });

  it("still hides an unselected feed in unread view once its unread count reaches zero", () => {
    expect(
      getVisibleSidebarFeeds(feeds, "unread", (candidateFeeds) => candidateFeeds, "feed-c").map((feed) => feed.id),
    ).toEqual(["feed-a", "feed-c"]);
  });

  it("keeps the selected feed visible in starred view even with zero starred count", () => {
    expect(
      getVisibleSidebarFeeds(
        feeds,
        "starred",
        (candidateFeeds) => candidateFeeds,
        "feed-a",
        new Map([
          ["feed-a", 0],
          ["feed-b", 2],
          ["feed-c", 1],
        ]),
      ).map((feed) => feed.id),
    ).toEqual(["feed-a", "feed-b", "feed-c"]);
  });

  it("uses starred counts for feed view model unread badges in starred mode", () => {
    expect(
      mapFeedsToFeedTreeViewModels(feeds.slice(0, 2), {
        selectedFeedId: null,
        grayscaleFavicons: false,
        viewMode: "starred",
        starredCountByFeedId: new Map([
          ["feed-a", 4],
          ["feed-b", 0],
        ]),
      }).map((feed) => ({ id: feed.id, unreadCount: feed.unreadCount })),
    ).toEqual([
      { id: "feed-a", unreadCount: 4 },
      { id: "feed-b", unreadCount: 0 },
    ]);
  });

  it("maps feeds to feed tree view models with display settings", () => {
    expect(
      mapFeedsToFeedTreeViewModels(
        [
          feeds[0],
          {
            ...feeds[1],
            reader_mode: "on",
            web_preview_mode: "off",
            created_at: null,
          },
        ],
        {
          selectedFeedId: "feed-b",
          grayscaleFavicons: true,
          viewMode: "all",
          starredCountByFeedId: new Map(),
        },
      ),
    ).toMatchObject([
      {
        id: "feed-a",
        readerMode: "inherit",
        webPreviewMode: "inherit",
        isSelected: false,
        grayscaleFavicon: true,
      },
      {
        id: "feed-b",
        readerMode: "on",
        webPreviewMode: "off",
        isSelected: true,
        grayscaleFavicon: true,
      },
    ]);
  });

  it("collects feed ids in the current order", () => {
    expect(
      getVisibleSidebarFeedTreeData({
        sortedFolderList: [],
        feedsByFolder: new Map(),
        unfolderedFeeds: feeds,
        getVisibleFeeds: (candidateFeeds) => candidateFeeds,
      }).orderedFeedIds,
    ).toEqual(["feed-a", "feed-b", "feed-c"]);
  });

  it("builds ordered ids from visible folder and unfoldered feeds", () => {
    const result = getVisibleSidebarFeedTreeData({
      sortedFolderList: folders,
      feedsByFolder,
      unfolderedFeeds: feeds.filter((feed) => feed.folder_id === null),
      getVisibleFeeds: (candidateFeeds) => candidateFeeds.filter((feed) => feed.unread_count > 0),
    });

    expect(result.visibleFolderFeedsById.get("folder-1")?.map((feed) => feed.id)).toEqual(["feed-a"]);
    expect(result.visibleFolderFeedsById.get("folder-2")).toEqual([]);
    expect(result.visibleUnfolderedFeeds.map((feed) => feed.id)).toEqual(["feed-c"]);
    expect(result.orderedFeedIds).toEqual(["feed-a", "feed-c"]);
  });

  it("keeps other folders visible when a folder is selected", () => {
    const result = getVisibleSidebarFeedTreeData({
      sortedFolderList: folders,
      feedsByFolder,
      unfolderedFeeds: feeds.filter((feed) => feed.folder_id === null),
      getVisibleFeeds: (candidateFeeds) => candidateFeeds,
    });

    expect(result.visibleFolderFeedsById.get("folder-1")?.map((feed) => feed.id)).toEqual(["feed-a", "feed-b"]);
    expect(result.visibleFolderFeedsById.get("folder-2")).toEqual([]);
    expect(result.visibleUnfolderedFeeds.map((feed) => feed.id)).toEqual(["feed-c"]);
    expect(result.orderedFeedIds).toEqual(["feed-a", "feed-b", "feed-c"]);
  });

  it("keeps folders with visible unread feeds visible even when another folder is selected", () => {
    const result = getVisibleSidebarFeedTreeData({
      sortedFolderList: folders,
      feedsByFolder: new Map([
        ["folder-1", feeds.filter((feed) => feed.folder_id === "folder-1")],
        [
          "folder-2",
          [
            {
              ...feeds[1],
              id: "feed-d",
              folder_id: "folder-2",
              title: "Feed D",
              url: "https://example.com/d.xml",
              site_url: "https://example.com/d",
              icon_url: null,
              unread_count: 2,
            },
          ],
        ],
      ]),
      unfolderedFeeds: feeds.filter((feed) => feed.folder_id === null),
      getVisibleFeeds: (candidateFeeds) => candidateFeeds.filter((feed) => feed.unread_count > 0),
    });

    expect(result.visibleFolderFeedsById.get("folder-1")?.map((feed) => feed.id)).toEqual(["feed-a"]);
    expect(result.visibleFolderFeedsById.get("folder-2")?.map((feed) => feed.id)).toEqual(["feed-d"]);
    expect(result.visibleUnfolderedFeeds.map((feed) => feed.id)).toEqual(["feed-c"]);
    expect(result.orderedFeedIds).toEqual(["feed-a", "feed-d", "feed-c"]);
  });

  it("builds folder view models from raw and visible feed collections", () => {
    const visibleFolderFeedsById = new Map<string, FeedDto[]>([["folder-1", [feeds[0]]]]);

    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: folders,
      feedsByFolder,
      visibleFolderFeedsById,
      expandedFolderIds: new Set(["folder-1"]),
      selectedFolderId: "folder-2",
      selectedFeedId: "feed-a",
      grayscaleFavicons: true,
      viewMode: "unread",
      starredCountByFeedId: new Map(),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels).toMatchObject([
      {
        id: "folder-1",
        unreadCount: 3,
        isExpanded: true,
        isSelected: false,
        feeds: [{ id: "feed-a", isSelected: true, grayscaleFavicon: true }],
      },
      {
        id: "folder-2",
        unreadCount: 0,
        isExpanded: false,
        isSelected: true,
        feeds: [],
      },
    ]);
  });

  it("preserves folder order, unfoldered feeds, and selected empty folder visibility", () => {
    const sortedFolders: FolderDto[] = [
      { id: "folder-2", account_id: "acc-1", name: "Folder 2", sort_order: 0 },
      { id: "folder-1", account_id: "acc-1", name: "Folder 1", sort_order: 1 },
      { id: "folder-3", account_id: "acc-1", name: "Folder 3", sort_order: 2 },
    ];
    const visibleTreeData = getVisibleSidebarFeedTreeData({
      sortedFolderList: sortedFolders,
      feedsByFolder,
      unfolderedFeeds: feeds.filter((feed) => feed.folder_id === null),
      getVisibleFeeds: (candidateFeeds) => candidateFeeds.filter((feed) => feed.unread_count > 0),
    });

    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: sortedFolders,
      feedsByFolder,
      visibleFolderFeedsById: visibleTreeData.visibleFolderFeedsById,
      expandedFolderIds: new Set(),
      selectedFolderId: "folder-2",
      selectedFeedId: null,
      grayscaleFavicons: false,
      viewMode: "unread",
      starredCountByFeedId: new Map(),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels.map((folder) => ({ id: folder.id, feedIds: folder.feeds.map((feed) => feed.id) }))).toEqual([
      { id: "folder-2", feedIds: [] },
      { id: "folder-1", feedIds: ["feed-a"] },
    ]);
    expect(visibleTreeData.visibleUnfolderedFeeds.map((feed) => feed.id)).toEqual(["feed-c"]);
    expect(visibleTreeData.orderedFeedIds).toEqual(["feed-a", "feed-c"]);
  });

  it("hides empty unselected folders while keeping the selected empty folder visible", () => {
    const visibleFolderFeedsById = new Map<string, FeedDto[]>([
      ["folder-1", []],
      ["folder-2", []],
    ]);

    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: folders,
      feedsByFolder,
      visibleFolderFeedsById,
      expandedFolderIds: new Set(),
      selectedFolderId: "folder-2",
      selectedFeedId: null,
      grayscaleFavicons: false,
      viewMode: "unread",
      starredCountByFeedId: new Map(),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels.map((folder) => ({ id: folder.id, feedIds: folder.feeds.map((feed) => feed.id) }))).toEqual([
      { id: "folder-2", feedIds: [] },
    ]);
  });

  it("keeps last selected folder visible without treating selection as folder expansion", () => {
    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: folders,
      feedsByFolder,
      visibleFolderFeedsById: new Map([
        ["folder-1", []],
        ["folder-2", []],
      ]),
      expandedFolderIds: new Set(),
      selectedFolderId: "folder-2",
      selectedFeedId: null,
      grayscaleFavicons: false,
      viewMode: "unread",
      starredCountByFeedId: new Map(),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels).toMatchObject([
      {
        id: "folder-2",
        isExpanded: false,
        isSelected: true,
        feeds: [],
      },
    ]);
  });

  it("keeps last selected feed separate from folder expansion state", () => {
    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: folders,
      feedsByFolder,
      visibleFolderFeedsById: new Map([["folder-1", feeds.slice(0, 2)]]),
      expandedFolderIds: new Set(),
      selectedFolderId: null,
      selectedFeedId: "feed-a",
      grayscaleFavicons: false,
      viewMode: "all",
      starredCountByFeedId: new Map(),
      hideEmptyFoldersInCurrentView: false,
    });

    expect(folderModels).toMatchObject([
      {
        id: "folder-1",
        isExpanded: false,
        isSelected: false,
        feeds: [
          { id: "feed-a", isSelected: true },
          { id: "feed-b", isSelected: false },
        ],
      },
      {
        id: "folder-2",
        isExpanded: false,
        isSelected: false,
        feeds: [],
      },
    ]);
  });

  it("uses visible feed count as folder badge in starred mode", () => {
    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: folders,
      feedsByFolder,
      visibleFolderFeedsById: new Map([["folder-1", [feeds[1]]]]),
      expandedFolderIds: new Set(["folder-1"]),
      selectedFolderId: null,
      selectedFeedId: null,
      grayscaleFavicons: false,
      viewMode: "starred",
      starredCountByFeedId: new Map([["feed-b", 5]]),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels).toMatchObject([
      {
        id: "folder-1",
        unreadCount: 1,
        feeds: [{ id: "feed-b", unreadCount: 5 }],
      },
    ]);
  });

  it("hides the folder badge in starred mode when its only visible feed is the selected, unstarred feed", () => {
    const soleFolders: FolderDto[] = [{ id: "folder-solo", account_id: "acc-1", name: "Solo", sort_order: 0 }];
    const soleFeedsByFolder = new Map<string, FeedDto[]>([["folder-solo", [feeds[1]]]]);

    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: soleFolders,
      feedsByFolder: soleFeedsByFolder,
      // feed-b has zero stars but is kept visible because it is selected.
      visibleFolderFeedsById: new Map([["folder-solo", [feeds[1]]]]),
      expandedFolderIds: new Set(["folder-solo"]),
      selectedFolderId: null,
      selectedFeedId: "feed-b",
      grayscaleFavicons: false,
      viewMode: "starred",
      starredCountByFeedId: new Map(),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels).toMatchObject([
      {
        id: "folder-solo",
        unreadCount: 0,
        feeds: [{ id: "feed-b", unreadCount: 0, isSelected: true }],
      },
    ]);
  });

  it("counts only actually-starred feeds for the folder badge when the selected feed has zero stars", () => {
    const folderModels = buildSidebarFeedTreeFolders({
      sortedFolderList: folders,
      feedsByFolder,
      // feed-b is kept visible for selection even though it has zero stars.
      visibleFolderFeedsById: new Map([["folder-1", [feeds[0], feeds[1]]]]),
      expandedFolderIds: new Set(["folder-1"]),
      selectedFolderId: null,
      selectedFeedId: "feed-b",
      grayscaleFavicons: false,
      viewMode: "starred",
      starredCountByFeedId: new Map([["feed-a", 3]]),
      hideEmptyFoldersInCurrentView: true,
    });

    expect(folderModels).toMatchObject([
      {
        id: "folder-1",
        unreadCount: 1,
        feeds: [
          { id: "feed-a", unreadCount: 3 },
          { id: "feed-b", unreadCount: 0, isSelected: true },
        ],
      },
    ]);
  });
});
