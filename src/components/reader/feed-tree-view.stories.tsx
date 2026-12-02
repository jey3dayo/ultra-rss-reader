import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { fn } from "storybook/test";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import type { FeedTreeFeedViewModel, FeedTreeFolderViewModel } from "./feed-tree.types";
import { FeedTreeView } from "./feed-tree-view";
import { useFeedMoveMotion } from "./hooks/sidebar/use-feed-move-motion";

const baseFolders: FeedTreeFolderViewModel[] = [
  {
    id: "folder-1",
    name: "Work",
    accountId: "acc-1",
    sortOrder: 0,
    unreadCount: 4,
    isExpanded: true,
    isSelected: false,
    feeds: [
      {
        id: "feed-1",
        accountId: "acc-1",
        folderId: "folder-1",
        title: "Alpha",
        url: "https://example.com/alpha.xml",
        siteUrl: "https://example.com/alpha",
        unreadCount: 4,
        readerMode: "on",
        webPreviewMode: "off",
        isSelected: true,
        grayscaleFavicon: false,
      },
      {
        id: "feed-3",
        accountId: "acc-1",
        folderId: "folder-1",
        title: "Gamma",
        url: "https://example.com/gamma.xml",
        siteUrl: "https://example.com/gamma",
        unreadCount: 2,
        readerMode: "on",
        webPreviewMode: "off",
        isSelected: false,
        grayscaleFavicon: false,
      },
    ],
  },
];

const baseUnfolderedFeeds: FeedTreeFeedViewModel[] = [
  {
    id: "feed-2",
    accountId: "acc-1",
    folderId: null,
    title: "Beta",
    url: "https://example.com/beta.xml",
    siteUrl: "https://example.com/beta",
    unreadCount: 1,
    readerMode: "on",
    webPreviewMode: "off",
    isSelected: false,
    grayscaleFavicon: false,
  },
];

function buildFolderSelectedArgs() {
  return {
    folders: baseFolders.map((folder) => ({
      ...folder,
      isSelected: true,
      feeds: folder.feeds.map((feed) => ({
        ...feed,
        isSelected: false,
      })),
    })),
    unfolderedFeeds: baseUnfolderedFeeds,
  };
}

const meta = {
  title: "Reader/Sidebar/FeedTreeView",
  component: FeedTreeView,
  tags: ["autodocs"],
  args: {
    isOpen: true,
    folders: baseFolders,
    unfolderedFeeds: baseUnfolderedFeeds,
    onToggleFolder: fn(),
    onSelectFeed: fn(),
    displayFavicons: true,
    emptyState: { kind: "message", message: "No feeds yet" },
    renderFolderContextMenu: fn(),
    renderFeedContextMenu: fn(),
  },
  decorators: [
    (Story) => (
      <div className="w-60 bg-sidebar p-2 text-sidebar-foreground">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FeedTreeView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const DenseNarrowA11yState: Story = {
  parameters: denseNarrowViewportParameters,
  decorators: [
    (Story) => (
      <div className="w-[260px] bg-sidebar p-2 text-sidebar-foreground" data-testid="feed-tree-dense-smoke">
        <Story />
      </div>
    ),
  ],
  args: {
    canDragFeeds: true,
    displayFavicons: false,
    draggedFeedId: "feed-dense-2",
    activeDropTarget: { kind: "folder", folderId: "folder-dense-2" },
    onDragStartFeed: fn(),
    onDragEnterFolder: fn(),
    onDragEnterUnfoldered: fn(),
    onDropToFolder: fn(),
    onDropToUnfoldered: fn(),
    onDragEnd: fn(),
    folders: [
      {
        id: "folder-dense-1",
        name: "Engineering and release monitoring",
        accountId: "acc-1",
        sortOrder: 0,
        unreadCount: 128,
        isExpanded: true,
        isSelected: false,
        feeds: [
          {
            id: "feed-dense-1",
            accountId: "acc-1",
            folderId: "folder-dense-1",
            title: "Long product incident reports and deploy notes",
            url: "https://example.com/incidents.xml",
            siteUrl: "https://example.com/incidents",
            unreadCount: 44,
            readerMode: "on",
            webPreviewMode: "off",
            isSelected: true,
            grayscaleFavicon: false,
          },
          {
            id: "feed-dense-2",
            accountId: "acc-1",
            folderId: "folder-dense-1",
            title: "Accessibility regression queue",
            url: "https://example.com/a11y.xml",
            siteUrl: "https://example.com/a11y",
            unreadCount: 84,
            readerMode: "on",
            webPreviewMode: "off",
            isSelected: false,
            grayscaleFavicon: true,
          },
        ],
      },
      {
        id: "folder-dense-2",
        name: "Design review inbox",
        accountId: "acc-1",
        sortOrder: 1,
        unreadCount: 7,
        isExpanded: false,
        isSelected: false,
        feeds: [],
      },
    ],
    unfolderedFeeds: [
      {
        id: "feed-dense-3",
        accountId: "acc-1",
        folderId: null,
        title: "Unsorted mobile screenshots with long titles",
        url: "https://example.com/mobile.xml",
        siteUrl: "https://example.com/mobile",
        unreadCount: 3,
        readerMode: "on",
        webPreviewMode: "off",
        isSelected: false,
        grayscaleFavicon: false,
      },
    ],
  },
};

export const SelectionPriorityReview: Story = {
  render: (args) => (
    <div className="space-y-4">
      <style>{`
        [data-story-preview="selected-hover"] [data-feed-row-id="feed-1"] [data-feed-row-selected-indicator] {
          opacity: 0 !important;
        }
        [data-story-preview="selected-hover"] [data-feed-row-id="feed-1"] .opacity-0 {
          opacity: 1 !important;
        }
        [data-story-preview="unselected-hover"] [data-feed-row-id="feed-3"] .opacity-0 {
          opacity: 1 !important;
        }
      `}</style>
      <div className="space-y-1">
        <p className="text-[var(--sidebar-foreground-muted)] system-micro">Selected idle</p>
        <div className="rounded-md border border-[var(--feed-tree-review-frame-border)] bg-[var(--feed-tree-review-frame-surface)] p-2">
          <FeedTreeView {...args} />
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-[var(--sidebar-foreground-muted)] system-micro">Selected hover priority</p>
        <div
          className="rounded-md border border-[var(--feed-tree-review-frame-border)] bg-[var(--feed-tree-review-frame-surface)] p-2"
          data-story-preview="selected-hover"
        >
          <FeedTreeView {...args} canDragFeeds={true} />
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-[var(--sidebar-foreground-muted)] system-micro">Unselected hover</p>
        <div
          className="rounded-md border border-[var(--feed-tree-review-frame-border)] bg-[var(--feed-tree-review-frame-surface)] p-2"
          data-story-preview="unselected-hover"
        >
          <FeedTreeView {...args} canDragFeeds={true} />
        </div>
      </div>
    </div>
  ),
};

export const FolderSelectionReview: Story = {
  render: (args) => {
    const folderSelectedArgs = buildFolderSelectedArgs();

    return (
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="text-[var(--sidebar-foreground-muted)] system-micro">Folder selected</p>
          <div className="rounded-md border border-[var(--feed-tree-review-frame-border)] bg-[var(--feed-tree-review-frame-surface)] p-2">
            <FeedTreeView {...args} {...folderSelectedArgs} />
          </div>
        </div>
      </div>
    );
  },
};

export const DragEnabled: Story = {
  args: {
    canDragFeeds: true,
    draggedFeedId: null,
    activeDropTarget: null,
    onDragStartFeed: fn(),
    onDragEnterFolder: fn(),
    onDragEnterUnfoldered: fn(),
    onDropToFolder: fn(),
    onDropToUnfoldered: fn(),
    onDragEnd: fn(),
  },
};

export const Empty: Story = {
  args: {
    folders: [],
    unfolderedFeeds: [],
    emptyState: { kind: "action", label: "Add account", onAction: fn() },
  },
};

export const EmptyFolderTarget: Story = {
  args: {
    canDragFeeds: true,
    draggedFeedId: null,
    activeDropTarget: null,
    onDragStartFeed: fn(),
    onDragEnterFolder: fn(),
    onDragEnterUnfoldered: fn(),
    onDropToFolder: fn(),
    onDropToUnfoldered: fn(),
    onDragEnd: fn(),
    folders: [
      {
        id: "folder-empty",
        name: "Empty",
        accountId: "acc-1",
        sortOrder: 1,
        unreadCount: 0,
        isExpanded: false,
        isSelected: false,
        feeds: [],
      },
    ],
  },
};

export const ActiveUnfolderedTarget: Story = {
  args: {
    canDragFeeds: true,
    draggedFeedId: "feed-1",
    activeDropTarget: { kind: "unfoldered" },
    onDragStartFeed: fn(),
    onDragEnterFolder: fn(),
    onDragEnterUnfoldered: fn(),
    onDropToFolder: fn(),
    onDropToUnfoldered: fn(),
    onDragEnd: fn(),
  },
};

const folderReorderDemoFolders: FeedTreeFolderViewModel[] = [
  {
    id: "folder-work",
    name: "Work",
    accountId: "acc-1",
    sortOrder: 0,
    unreadCount: 2,
    isExpanded: false,
    isSelected: false,
    feeds: [],
  },
  {
    id: "folder-personal",
    name: "Personal",
    accountId: "acc-1",
    sortOrder: 1,
    unreadCount: 0,
    isExpanded: false,
    isSelected: false,
    feeds: [],
  },
];

export const FolderReorderInsertionLine: Story = {
  args: {
    folders: folderReorderDemoFolders,
    unfolderedFeeds: [],
    canDragFolders: true,
    draggedFolderId: "folder-personal",
    folderDragInsertionIndex: 0,
    onToggleFolder: fn(),
    onSelectFeed: fn(),
    onDragStartFolder: fn(),
    onDragFolderInsertionChange: fn(),
    onDropFolderReorder: fn(),
    onDragEnd: fn(),
  },
};

export const FolderReorderResult: Story = {
  args: {
    folders: [
      { ...folderReorderDemoFolders[1], sortOrder: 0 },
      { ...folderReorderDemoFolders[0], sortOrder: 1 },
    ],
    unfolderedFeeds: [],
    onToggleFolder: fn(),
    onSelectFeed: fn(),
  },
};

const breakUiLongName = "International news and technology headlines with emoji 📰 and more words to force truncation";

const breakUiWorstCaseFolders: FeedTreeFolderViewModel[] = [
  {
    id: "folder-break-ui",
    name: breakUiLongName,
    accountId: "acc-1",
    sortOrder: 0,
    unreadCount: 12_345_678,
    isExpanded: true,
    isSelected: false,
    feeds: [
      {
        id: "feed-break-ui",
        accountId: "acc-1",
        folderId: "folder-break-ui",
        title: "Global technology and science reporting — 最新の科学技術",
        url: "https://example.com/global.xml",
        siteUrl: "https://example.com/global",
        unreadCount: 12_345_678,
        readerMode: "on",
        webPreviewMode: "off",
        isSelected: true,
        grayscaleFavicon: false,
      },
    ],
  },
];

export const WorstCaseUnreadCounts: Story = {
  name: "Break UI / Unread counts (240px)",
  decorators: [
    (Story) => (
      <div className="w-full min-w-0 bg-sidebar text-sidebar-foreground" data-testid="feed-tree-break-ui-worst-case">
        <Story />
      </div>
    ),
  ],
  args: {
    folders: breakUiWorstCaseFolders,
    unfolderedFeeds: [],
    displayFavicons: true,
  },
};

const motionFolders: FeedTreeFolderViewModel[] = ["最新ニュースと国際情勢 🌏", "科学技術とデザインの調査 🔬"].map(
  (name, folderIndex) => {
    const folderId = `motion-folder-${folderIndex}`;
    return {
      id: folderId,
      name,
      accountId: "acc-1",
      sortOrder: folderIndex,
      unreadCount: 12_345_678,
      isExpanded: true,
      isSelected: false,
      feeds: Array.from({ length: 3 }, (_, feedIndex) => ({
        ...baseFolders[0].feeds[0],
        id: `motion-feed-${folderIndex}-${feedIndex}`,
        folderId,
        title: `世界のニュースと長いフィード名 📰 ${folderIndex + 1}-${feedIndex + 1}`,
        unreadCount: 12_345_678,
        isSelected: false,
      })),
    };
  },
);

function FeedMoveMotionDemo(args: React.ComponentProps<typeof FeedTreeView>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tree, setTree] = useState({ folders: motionFolders, unfolderedFeeds: baseUnfolderedFeeds });
  const move = (feedId: string, folderId: string | null) => {
    setTree((current) => {
      const feed = [...current.folders.flatMap((folder) => folder.feeds), ...current.unfolderedFeeds].find(
        (item) => item.id === feedId,
      );
      if (!feed || feed.folderId === folderId) return current;
      const moved = { ...feed, folderId };
      return {
        folders: current.folders.map((folder) => ({
          ...folder,
          feeds: [...folder.feeds.filter((item) => item.id !== feedId), ...(folder.id === folderId ? [moved] : [])],
        })),
        unfolderedFeeds: [
          ...current.unfolderedFeeds.filter((item) => item.id !== feedId),
          ...(folderId === null ? [moved] : []),
        ],
      };
    });
    return Promise.resolve();
  };
  const motion = useFeedMoveMotion({
    containerRef,
    scopeKey: "feed-move-story",
    moveFeedToFolder: move,
    moveFeedToUnfoldered: (feedId) => move(feedId, null),
  });
  const folderId = tree.folders.find((folder) => folder.feeds.some((feed) => feed.id === "motion-feed-0-0"))?.id;

  return (
    <div data-testid="feed-move-story">
      <div className="mb-2 flex flex-col gap-1">
        <button
          type="button"
          data-testid="move-between-folders"
          onClick={() =>
            void motion.moveFeedToFolder(
              "motion-feed-0-0",
              folderId === "motion-folder-1" ? "motion-folder-0" : "motion-folder-1",
            )
          }
        >
          Move between folders
        </button>
        <button
          type="button"
          data-testid="move-unfoldered"
          onClick={() =>
            void (folderId
              ? motion.moveFeedToUnfoldered("motion-feed-0-0")
              : motion.moveFeedToFolder("motion-feed-0-0", "motion-folder-0"))
          }
        >
          Move to unfoldered / back
        </button>
      </div>
      <div ref={containerRef} className="max-h-[600px] overflow-y-auto">
        <FeedTreeView {...args} {...tree} displayFavicons={false} />
      </div>
    </div>
  );
}

export const FeedMoveMotionWorstCase: Story = {
  name: "Feed move motion / Worst case",
  render: (args) => <FeedMoveMotionDemo {...args} />,
};
