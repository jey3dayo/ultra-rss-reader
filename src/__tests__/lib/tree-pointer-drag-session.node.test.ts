import { describe, expect, it } from "vite-plus/test";
import { createFeedTreePointerDragSession } from "@/lib/sidebar/feed-tree-drag-session";
import { createFolderTreePointerDragSession } from "@/lib/sidebar/folder-tree-drag-session";
import type { FeedTreeFeedViewModel, FeedTreeFolderViewModel } from "@/lib/sidebar/sidebar-feed-tree";
import {
  createTreePointerDragSession,
  getMatchingTreePointerDragSession,
  shouldStartTreePointerDrag,
  updateTreePointerDragSessionPosition,
} from "@/lib/sidebar/tree-pointer-drag-session";

describe("tree pointer drag sessions", () => {
  const feed = {
    id: "feed-1",
    accountId: "account-1",
    folderId: null,
    title: "Tech Feed",
    url: "https://example.com/feed.xml",
    siteUrl: "https://example.com",
    unreadCount: 3,
    readerMode: "inherit",
    webPreviewMode: "inherit",
    isSelected: false,
    grayscaleFavicon: false,
  } as const satisfies FeedTreeFeedViewModel;

  const folder = {
    id: "folder-1",
    name: "Tech",
    accountId: "account-1",
    sortOrder: 0,
    unreadCount: feed.unreadCount,
    isExpanded: true,
    isSelected: false,
    feeds: [feed],
  } satisfies FeedTreeFolderViewModel;

  it.each([
    ["feed", createFeedTreePointerDragSession(feed, 7, 120, 240), { feed, hoverTarget: null }],
    ["folder", createFolderTreePointerDragSession(folder, 7, 120, 240), { folder, dropTarget: null }],
  ] as const)("preserves the %s payload when tracking the active pointer", (_, session, payload) => {
    expect(getMatchingTreePointerDragSession(session, 7)).toBe(session);
    expect(getMatchingTreePointerDragSession(session, 8)).toBeNull();
    expect(session).toMatchObject({ ...payload, currentX: 120, currentY: 240, isDragging: false });

    updateTreePointerDragSessionPosition(session, 150, 275);

    expect(session).toMatchObject({ ...payload, currentX: 150, currentY: 275 });
  });

  it("measures the drag threshold from the initial position, not from the last movement", () => {
    const session = createTreePointerDragSession(7, 100, 100);

    expect(shouldStartTreePointerDrag(session, 104, 104)).toBe(false);
    updateTreePointerDragSessionPosition(session, 105, 100);
    expect(shouldStartTreePointerDrag(session, 105, 100)).toBe(false);
    expect(shouldStartTreePointerDrag(session, 106, 100)).toBe(true);
  });

  it("ignores the pointer if no drag session exists", () => {
    expect(getMatchingTreePointerDragSession(null, 7)).toBeNull();
  });
});
