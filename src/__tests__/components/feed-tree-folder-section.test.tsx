import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { FeedTreeFolderViewModel, FeedTreePresenceFolderViewModel } from "@/components/reader/feed-tree.types";
import { FeedTreeFolderSection } from "@/components/reader/feed-tree-folder-section";

const baseFolder: FeedTreePresenceFolderViewModel = {
  id: "folder-1",
  name: "Comic",
  accountId: "acc-1",
  sortOrder: 0,
  unreadCount: 9274,
  isExpanded: false,
  isSelected: true,
  feeds: [],
  isLeaving: false,
};

describe("FeedTreeFolderSection", () => {
  it("keeps some inset between the selected folder border and its label", () => {
    render(
      <FeedTreeFolderSection
        folder={baseFolder}
        folderIndex={0}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });

    expect(folderButton).toHaveAccessibleName("Comic Select folder 9,274");
    expect(folderButton).not.toHaveAttribute("aria-label");
    expect(folderButton).toHaveClass("pl-0.5");
    expect(folderButton).not.toHaveClass("pr-1.5");
    expect(folderButton).not.toHaveClass("-ml-1");
    expect(folderButton.querySelector("span")).not.toHaveClass("-ml-1");
    expect(folderButton).toHaveClass("rounded-lg");
    expect(folderButton).not.toHaveClass("pl-0");
    expect(folderButton).toHaveClass("motion-contextual-surface", "bg-[image:var(--sidebar-selection-gradient)]");
    expect(folderButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Comic")).toHaveClass("font-medium");
    expect(screen.getByText("9,274")).toHaveClass(
      "min-w-8",
      "shrink-0",
      "justify-end",
      "text-right",
      "text-[0.72rem]",
      "text-[var(--sidebar-foreground-tertiary)]",
    );
    expect(screen.getByText("9,274")).not.toHaveClass("mr-1");
    expect(folderButton.querySelector(".motion-disclosure-icon")).toHaveClass("size-3.5", "-rotate-90");
    expect(folderButton.querySelector(".motion-disclosure-icon")?.parentElement).toHaveClass(
      "text-sidebar-foreground/54",
    );
  });

  it("uses the exact unread count in the accessible name when the visible badge is capped", () => {
    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, unreadCount: 12_345 }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    const folderButton = screen.getByRole("button", { name: "Comic Select folder 12,345" });

    expect(folderButton).toHaveAccessibleName("Comic Select folder 12,345");
    expect(folderButton).not.toHaveAccessibleName(/9,999\+/);
    expect(folderButton).not.toHaveAttribute("aria-label");
    expect(screen.getByText("9,999+").closest("[aria-hidden='true']")).toBeInTheDocument();
  });

  it("uses only the disclosure chevron slot even when feed favicons are visible", () => {
    render(
      <FeedTreeFolderSection
        folder={baseFolder}
        folderIndex={0}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={true}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });

    expect(folderButton).toHaveClass("pl-0.5");
    expect(folderButton).not.toHaveClass("pr-1.5");
    expect(folderButton).not.toHaveClass("-ml-1");
    expect(folderButton.querySelector("span")).not.toHaveClass("-ml-1");
    expect(folderButton.querySelector(".motion-disclosure-icon")).toHaveClass("size-3.5");
    expect(folderButton.querySelector(".motion-disclosure-icon")?.parentElement).toHaveClass(
      "text-sidebar-foreground/54",
    );
    expect(folderButton.querySelectorAll("svg")).toHaveLength(1);
  });

  it("keeps the folder toggle in normal row flow so the selection bar stays off the chevron rail", () => {
    render(
      <FeedTreeFolderSection
        folder={baseFolder}
        folderIndex={0}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });
    const selectedIndicator = document.querySelector<HTMLElement>("[data-folder-row-selected-indicator='folder-1']");

    expect(folderButton).toHaveClass("pl-0.5");
    expect(folderButton).not.toHaveClass("pr-1.5");
    expect(folderButton).not.toHaveClass("pl-7");
    expect(selectedIndicator?.parentElement).toHaveClass("flex", "items-center", "gap-0.5");
    expect(selectedIndicator).toHaveClass("left-0", "z-[1]", "inset-y-1.5", "w-0.5", "rounded-full", "bg-primary/85");
    expect(selectedIndicator).not.toHaveClass("z-0", "opacity-0");
  });

  it("aligns the child rail with the disclosure chevron wire", () => {
    render(
      <FeedTreeFolderSection
        folder={{
          ...baseFolder,
          isExpanded: true,
          feeds: [
            {
              id: "feed-1",
              accountId: "acc-1",
              folderId: "folder-1",
              title: "Alpha",
              url: "https://example.com/feed.xml",
              siteUrl: "https://example.com",
              unreadCount: 1,
              readerMode: "on",
              webPreviewMode: "off",
              isSelected: false,
              grayscaleFavicon: false,
              isLeaving: false,
            },
          ],
        }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={true}
      />,
    );

    const folderPanel = document.getElementById("feed-tree-folder-panel-folder-1");
    const childRail = folderPanel?.querySelector(".border-l");

    expect(childRail).toHaveClass("ml-3", "pl-3.5");
    expect(childRail).not.toHaveClass("ml-[1.125rem]");
  });

  it("uses a wider child rail inset in spacious density so the rail offset stays inside the guide line", () => {
    render(
      <FeedTreeFolderSection
        sidebarDensity="spacious"
        folder={{
          ...baseFolder,
          isExpanded: true,
          feeds: [
            {
              id: "feed-1",
              accountId: "acc-1",
              folderId: "folder-1",
              title: "Alpha",
              url: "https://example.com/feed.xml",
              siteUrl: "https://example.com",
              unreadCount: 1,
              readerMode: "on",
              webPreviewMode: "off",
              isSelected: false,
              grayscaleFavicon: false,
              isLeaving: false,
            },
          ],
        }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={true}
      />,
    );

    const folderPanel = document.getElementById("feed-tree-folder-panel-folder-1");
    const childRail = folderPanel?.querySelector(".border-l");

    expect(childRail).toHaveClass("ml-3", "pl-6");
  });

  it("does not mark a zero-unread folder read on middle click", () => {
    const onSelectFolder = vi.fn();
    const onMarkFolderRead = vi.fn();

    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, unreadCount: 0, isSelected: false }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={onSelectFolder}
        onSelectFeed={vi.fn()}
        onMarkFolderRead={onMarkFolderRead}
        displayFavicons={false}
      />,
    );

    fireEvent.mouseDown(screen.getByRole("button", { name: /^Comic/ }), { button: 1 });

    expect(onMarkFolderRead).not.toHaveBeenCalled();
    expect(onSelectFolder).not.toHaveBeenCalled();
  });

  it("keeps the right-clicked folder as the context menu target when folder data updates while open", () => {
    const renderFolderContextMenu = vi.fn((folder: FeedTreeFolderViewModel) => (
      <div data-testid="folder-context-target">{folder.name}</div>
    ));

    const { rerender } = render(
      <FeedTreeFolderSection
        folder={baseFolder}
        folderIndex={0}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
        renderFolderContextMenu={renderFolderContextMenu}
      />,
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: /^Comic/ }));

    rerender(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, name: "Renamed folder" }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
        renderFolderContextMenu={renderFolderContextMenu}
      />,
    );

    expect(screen.getByTestId("folder-context-target")).toHaveTextContent("Comic");
  });

  it("uses a softer active drop tone for folder targets", () => {
    render(
      <FeedTreeFolderSection
        folder={baseFolder}
        activeDropTarget={{ kind: "folder", folderId: "folder-1" }}
        draggedFeedId="feed-2"
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
        canDragFeeds={true}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });
    const row = folderButton.closest("div.rounded-md");

    expect(row).toHaveClass("bg-[var(--feed-tree-active-folder-surface)]");
    expect(folderButton).toHaveClass("bg-[var(--feed-tree-drop-target-surface)]");
  });

  it("keeps the drag drop overlay inset from the folder disclosure control", () => {
    render(
      <FeedTreeFolderSection
        folder={baseFolder}
        activeDropTarget={{ kind: "folder", folderId: "folder-1" }}
        draggedFeedId="feed-2"
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
        canDragFeeds={true}
      />,
    );

    const dropOverlay = screen.getByRole("button", { name: "Move to Comic" });

    expect(dropOverlay).toHaveClass("left-8", "right-0", "rounded-r-md");
    expect(dropOverlay).not.toHaveClass("inset-0");
  });

  it("keeps the folder feed panel mounted with animated collapse state", () => {
    render(
      <FeedTreeFolderSection
        folder={{
          ...baseFolder,
          isExpanded: false,
          feeds: [
            {
              id: "feed-1",
              accountId: "acc-1",
              folderId: "folder-1",
              title: "Alpha",
              url: "https://example.com/feed.xml",
              siteUrl: "https://example.com",
              unreadCount: 1,
              readerMode: "on",
              webPreviewMode: "off",
              isSelected: false,
              grayscaleFavicon: false,
              isLeaving: false,
            },
          ],
        }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });
    const folderPanel = document.getElementById("feed-tree-folder-panel-folder-1");

    expect(folderButton.querySelector(".motion-disclosure-trigger")).toBeInTheDocument();
    expect(folderButton.querySelector("svg")).toHaveClass("motion-disclosure-icon");
    expect(folderPanel).toHaveAttribute("aria-hidden", "true");
    expect(folderPanel).toHaveAttribute("inert");
    expect(folderPanel).toHaveClass("motion-disclosure-panel");
  });

  it("pairs the folder row control with the collapsed panel aria state", () => {
    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, isExpanded: false }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });
    const panelId = folderButton.getAttribute("aria-controls");
    expect(panelId).toBe("feed-tree-folder-panel-folder-1");
    expect(folderButton).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(panelId ?? "")).toHaveAttribute("aria-hidden", "true");
    expect(document.getElementById(panelId ?? "")).toHaveAttribute("inert");
  });

  it("pairs the folder row control with the expanded panel aria state when children exist", () => {
    render(
      <FeedTreeFolderSection
        folder={{
          ...baseFolder,
          isExpanded: true,
          feeds: [
            {
              id: "feed-1",
              accountId: "acc-1",
              folderId: "folder-1",
              title: "Alpha",
              url: "https://example.com/feed.xml",
              siteUrl: "https://example.com",
              unreadCount: 1,
              readerMode: "on",
              webPreviewMode: "off",
              isSelected: false,
              grayscaleFavicon: false,
              isLeaving: false,
            },
          ],
        }}
        activeDropTarget={null}
        onToggleFolder={vi.fn()}
        onSelectFolder={vi.fn()}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    const folderButton = screen.getByRole("button", {
      name: /^Comic/,
    });
    const panelId = folderButton.getAttribute("aria-controls");
    const panel = document.getElementById(panelId ?? "");
    expect(folderButton).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("aria-hidden", "false");
    expect(panel).not.toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: /Alpha/ }).closest(`#${panelId}`)).toBeInTheDocument();
  });

  it("toggles an expanded folder closed from the folder row", () => {
    const onToggleFolder = vi.fn();
    const onSelectFolder = vi.fn();

    render(
      <FeedTreeFolderSection
        folder={{
          ...baseFolder,
          isExpanded: true,
          feeds: [
            {
              id: "feed-1",
              accountId: "acc-1",
              folderId: "folder-1",
              title: "Alpha",
              url: "https://example.com/feed.xml",
              siteUrl: "https://example.com",
              unreadCount: 1,
              readerMode: "on",
              webPreviewMode: "off",
              isSelected: false,
              grayscaleFavicon: false,
              isLeaving: false,
            },
          ],
        }}
        activeDropTarget={null}
        onToggleFolder={onToggleFolder}
        onSelectFolder={onSelectFolder}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Comic/ }));

    expect(onToggleFolder).toHaveBeenCalledWith("folder-1");
    expect(onSelectFolder).not.toHaveBeenCalled();
  });

  it("ignores the click that follows a folder drag instead of collapsing the selected folder", () => {
    const onToggleFolder = vi.fn();
    const onSelectFolder = vi.fn();
    const consumeSuppressedHandleClick = vi.fn(() => true);

    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, isExpanded: true }}
        activeDropTarget={null}
        onToggleFolder={onToggleFolder}
        onSelectFolder={onSelectFolder}
        onSelectFeed={vi.fn()}
        consumeSuppressedHandleClick={consumeSuppressedHandleClick}
        displayFavicons={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Comic/ }));

    expect(consumeSuppressedHandleClick).toHaveBeenCalledTimes(1);
    expect(onToggleFolder).not.toHaveBeenCalled();
    expect(onSelectFolder).not.toHaveBeenCalled();
  });

  it("expands and selects a collapsed folder from the folder row", () => {
    const onToggleFolder = vi.fn();
    const onSelectFolder = vi.fn();

    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, isExpanded: false, isSelected: false }}
        activeDropTarget={null}
        onToggleFolder={onToggleFolder}
        onSelectFolder={onSelectFolder}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Comic/ }));

    expect(onToggleFolder).toHaveBeenCalledWith("folder-1");
    expect(onSelectFolder).toHaveBeenCalledWith("folder-1");
  });

  it("does not toggle collapsed state when selecting an already-expanded, unselected folder", () => {
    const onToggleFolder = vi.fn();
    const onSelectFolder = vi.fn();

    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, isExpanded: true, isSelected: false }}
        activeDropTarget={null}
        onToggleFolder={onToggleFolder}
        onSelectFolder={onSelectFolder}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Comic/ }));

    expect(onToggleFolder).not.toHaveBeenCalled();
    expect(onSelectFolder).toHaveBeenCalledWith("folder-1");
  });

  it("reopens and selects a selected folder that was collapsed", () => {
    const onToggleFolder = vi.fn();
    const onSelectFolder = vi.fn();

    render(
      <FeedTreeFolderSection
        folder={{ ...baseFolder, isExpanded: false, isSelected: true }}
        activeDropTarget={null}
        onToggleFolder={onToggleFolder}
        onSelectFolder={onSelectFolder}
        onSelectFeed={vi.fn()}
        displayFavicons={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Comic/ }));

    expect(onToggleFolder).toHaveBeenCalledWith("folder-1");
    expect(onSelectFolder).toHaveBeenCalledWith("folder-1");
  });
});
