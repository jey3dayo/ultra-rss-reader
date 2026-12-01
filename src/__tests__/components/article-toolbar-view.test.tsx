import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArticleShareMenu } from "@/components/reader/article-share-menu";
import {
  ARTICLE_TOOLBAR_ACTION_RESOLVER_CONTRACT,
  resolveArticleToolbarActions,
} from "@/components/reader/article-toolbar-actions";
import { ArticleToolbarView } from "@/components/reader/article-toolbar-view";
import {
  MOTION_DATA_ICON_ATTRIBUTE,
  MOTION_DATA_STATE_ATTRIBUTE,
  MOTION_ICON_SWAP_CLASS_NAME,
  MOTION_ICON_SWAP_ICON_A,
  MOTION_ICON_SWAP_ICON_B,
  MOTION_ICON_SWAP_STATE_A,
  MOTION_ICON_SWAP_STATE_B,
} from "@/constants";
import { useUiStore } from "@/stores/ui-store";

const motionIconSwapSelector = `.${MOTION_ICON_SWAP_CLASS_NAME}`;
const motionIconSlotASelector = `[${MOTION_DATA_ICON_ATTRIBUTE}="${MOTION_ICON_SWAP_ICON_A}"]`;
const motionIconSlotBSelector = `[${MOTION_DATA_ICON_ATTRIBUTE}="${MOTION_ICON_SWAP_ICON_B}"]`;

describe("ArticleToolbarView", () => {
  beforeEach(() => {
    useUiStore.setState({ layoutMode: "wide" });
  });

  it("resolves action availability from article, URL, preference, overlay, and layout state", () => {
    expect(
      resolveArticleToolbarActions({
        hasArticle: true,
        hasUrl: true,
        showCopyLinkPreference: true,
        hideBrowserOverlayActions: false,
        layoutMode: "wide",
      }),
    ).toEqual({
      canToggleRead: true,
      canToggleStar: true,
      showCopyLinkButton: true,
      canCopyLink: true,
      showOpenInBrowserButton: true,
      canOpenInBrowser: true,
      showOpenInExternalBrowserButton: true,
      canOpenInExternalBrowser: true,
      showExternalBrowserInMoreMenu: false,
    });

    expect(
      resolveArticleToolbarActions({
        hasArticle: false,
        hasUrl: true,
        showCopyLinkPreference: true,
        hideBrowserOverlayActions: true,
        layoutMode: "mobile",
      }),
    ).toEqual({
      canToggleRead: false,
      canToggleStar: false,
      showCopyLinkButton: true,
      canCopyLink: false,
      showOpenInBrowserButton: false,
      canOpenInBrowser: false,
      showOpenInExternalBrowserButton: false,
      canOpenInExternalBrowser: false,
      showExternalBrowserInMoreMenu: false,
    });
  });

  it("keeps schema fallback article data from enabling toolbar actions", () => {
    expect(
      resolveArticleToolbarActions({
        hasArticle: false,
        hasUrl: false,
        showCopyLinkPreference: true,
        hideBrowserOverlayActions: false,
        layoutMode: "mobile",
      }),
    ).toMatchObject({
      canToggleRead: false,
      canToggleStar: false,
      canCopyLink: false,
      canOpenInBrowser: false,
      canOpenInExternalBrowser: false,
      showExternalBrowserInMoreMenu: false,
    });
  });

  it("keeps resolver outputs aligned with toolbar action options", () => {
    const resolved = resolveArticleToolbarActions({
      hasArticle: true,
      hasUrl: true,
      showCopyLinkPreference: true,
      hideBrowserOverlayActions: false,
      layoutMode: "mobile",
    });
    const contractResultKeys = ARTICLE_TOOLBAR_ACTION_RESOLVER_CONTRACT.flatMap(
      (action) => action.resultKeys,
    ).toSorted();
    const contractActionOptionKeys = ARTICLE_TOOLBAR_ACTION_RESOLVER_CONTRACT.flatMap(
      (action) => action.actionOptionKeys,
    ).toSorted();

    expect(Object.keys(resolved).toSorted()).toEqual(contractResultKeys);
    expect(contractActionOptionKeys).toEqual([
      "canCopyLink",
      "canOpenInBrowser",
      "canOpenInExternalBrowser",
      "canToggleRead",
      "canToggleStar",
      "showCopyLinkButton",
      "showExternalBrowserInMoreMenu",
      "showOpenInBrowserButton",
      "showOpenInExternalBrowserButton",
    ]);
    expect(ARTICLE_TOOLBAR_ACTION_RESOLVER_CONTRACT.map((action) => action.actionId)).toEqual([
      "toggle-read",
      "toggle-star",
      "open-in-browser",
      "open-in-external-browser",
      "copy-link",
    ]);
  });

  it("renders visible actions and calls their handlers", async () => {
    const user = userEvent.setup();
    const onCloseView = vi.fn();
    const onToggleRead = vi.fn();
    const onToggleStar = vi.fn();
    const onCopyLink = vi.fn();
    const onOpenInBrowser = vi.fn();
    const onOpenInExternalBrowser = vi.fn();

    const { container } = render(
      <ArticleToolbarView
        showCloseButton
        articleState={{
          hasArticle: true,
          isRead: true,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={onCloseView}
        onToggleRead={onToggleRead}
        onToggleStar={onToggleStar}
        onCopyLink={onCopyLink}
        onOpenInBrowser={onOpenInBrowser}
        onOpenInExternalBrowser={onOpenInExternalBrowser}
      />,
    );

    expect(container.firstElementChild).toHaveClass("h-12");
    expect(container.firstElementChild).not.toHaveClass("h-10");
    expect(container.firstElementChild).not.toHaveAttribute("data-tauri-drag-region");
    expect(container.firstElementChild).toHaveAttribute(
      "style",
      expect.stringContaining("background-color: var(--reader-toolbar-surface)"),
    );
    expect(container.querySelector("[data-tauri-drag-region]")).not.toBeNull();

    const readButton = screen.getByRole("button", { name: "Toggle read" });
    const starButton = screen.getByRole("button", { name: "Toggle star" });
    const previewButton = screen.getByRole("button", {
      name: "Open Web Preview",
    });
    const readIcon = readButton.querySelector("span");
    const starIcon = starButton.querySelector("svg");
    const previewIconSwap = previewButton.querySelector(motionIconSwapSelector);

    expect(readButton).toHaveClass("text-foreground-soft");
    expect(readButton).toHaveClass("data-[pressed]:bg-transparent");
    expect(readButton).toHaveClass("data-[pressed]:focus-visible:bg-transparent");
    expect(starButton).toHaveClass("text-foreground-soft");
    expect(readButton).toHaveAttribute("aria-pressed", "true");
    expect(starButton).toHaveAttribute("aria-pressed", "false");
    expect(starButton).toHaveClass("data-[pressed]:bg-transparent");
    expect(starButton).toHaveClass("data-[pressed]:focus-visible:bg-transparent");
    expect(previewButton).toHaveAttribute("aria-pressed", "false");
    expect(readIcon).not.toBeNull();
    expect(readIcon).not.toHaveClass("text-[var(--tone-unread)]");
    expect(starIcon).not.toBeNull();
    expect(starIcon).not.toHaveClass("text-[var(--tone-starred)]");
    expect(starIcon).not.toHaveClass("fill-[var(--tone-starred)]");
    expect(previewIconSwap).not.toBeNull();
    expect(previewIconSwap).toHaveAttribute(MOTION_DATA_STATE_ATTRIBUTE, MOTION_ICON_SWAP_STATE_A);
    expect(previewIconSwap?.querySelector(`${motionIconSlotASelector} svg`)).not.toBeNull();
    expect(previewIconSwap?.querySelector(`${motionIconSlotBSelector} svg`)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Close article" }));
    await user.click(readButton);
    await user.click(starButton);
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    await user.click(screen.getByRole("button", { name: "Open Web Preview" }));
    await user.click(screen.getByRole("button", { name: "Open in External Browser" }));

    expect(onCloseView).toHaveBeenCalledTimes(1);
    expect(onToggleRead).toHaveBeenCalledWith(false);
    expect(onToggleStar).toHaveBeenCalledWith(true);
    expect(onCopyLink).toHaveBeenCalledTimes(1);
    expect(onOpenInBrowser).toHaveBeenCalledTimes(1);
    expect(onOpenInExternalBrowser).toHaveBeenCalledTimes(1);
  });

  it("uses compact toolbar chrome when Web Preview owns the content pane", () => {
    const { container } = render(
      <ArticleToolbarView
        showCloseButton={false}
        hideActionStrip
        compactChrome
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: true,
        }}
        actionOptions={{
          canToggleRead: false,
          canToggleStar: false,
          showCopyLinkButton: false,
          canCopyLink: false,
          showOpenInBrowserButton: false,
          canOpenInBrowser: false,
          showOpenInExternalBrowserButton: false,
          canOpenInExternalBrowser: false,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(container.firstElementChild).toHaveClass("h-10");
    expect(container.firstElementChild).not.toHaveClass("h-12");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("applies semantic tones only to active article states in toolbar toggles", () => {
    render(
      <ArticleToolbarView
        showCloseButton
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: true,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: false,
          canCopyLink: false,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: false,
          canOpenInExternalBrowser: false,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    const readIcon = screen.getByRole("button", { name: "Toggle read" }).querySelector("span");
    const readButton = screen.getByRole("button", { name: "Toggle read" });
    const starButton = screen.getByRole("button", { name: "Toggle star" });
    const starIcon = starButton.querySelector("svg");

    expect(readButton).toHaveAttribute("aria-pressed", "false");
    expect(readButton).toHaveClass(
      "bg-transparent",
      "text-[var(--semantic-tone-unread-content-foreground)]",
      "hover:bg-transparent",
      "focus-visible:bg-transparent",
    );
    expect(readIcon).not.toBeNull();
    expect(readIcon).toHaveClass("bg-[var(--tone-unread)]");
    expect(readIcon).toHaveClass("text-[var(--tone-unread)]");

    expect(starButton).toHaveAttribute("aria-pressed", "true");
    expect(starButton).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:text-[var(--semantic-tone-starred-content-foreground)]",
      "data-[pressed]:hover:bg-transparent",
      "data-[pressed]:focus-visible:bg-transparent",
    );
    expect(starIcon).not.toBeNull();
    expect(starIcon).toHaveClass("text-[var(--tone-starred)]");
    expect(starIcon).toHaveClass("fill-current", "stroke-current");
    expect(starIcon).toHaveAttribute("fill", "currentColor");
  });

  it("hides optional actions and the unavailable article action strip", () => {
    render(
      <ArticleToolbarView
        showCloseButton={false}
        articleState={{
          hasArticle: false,
          isRead: false,
          isStarred: true,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: false,
          canToggleStar: false,
          showCopyLinkButton: false,
          canCopyLink: false,
          showOpenInBrowserButton: false,
          canOpenInBrowser: false,
          showOpenInExternalBrowserButton: false,
          canOpenInExternalBrowser: false,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Close article" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Toggle read" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Toggle star" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Web Preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in external browser" })).not.toBeInTheDocument();
  });

  it("omits unavailable article actions before an article is selected", () => {
    render(
      <ArticleToolbarView
        showCloseButton={false}
        articleState={{
          hasArticle: false,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: false,
          canToggleStar: false,
          showCopyLinkButton: true,
          canCopyLink: false,
          showOpenInBrowserButton: true,
          canOpenInBrowser: false,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: false,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    for (const label of ["Toggle read", "Toggle star", "Open Web Preview", "Open in External Browser", "Copy link"]) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }
  });

  it("keeps mobile toolbar labels bounded for 200% text scaling smoke", () => {
    render(
      <div style={{ fontSize: "200%" }}>
        <ArticleToolbarView
          showCloseButton={false}
          layoutMode="mobile"
          articleState={{
            hasArticle: true,
            isRead: false,
            isStarred: true,
            isBrowserOpen: false,
          }}
          actionOptions={{
            canToggleRead: true,
            canToggleStar: true,
            showCopyLinkButton: true,
            canCopyLink: true,
            showOpenInBrowserButton: true,
            canOpenInBrowser: true,
            showOpenInExternalBrowserButton: true,
            canOpenInExternalBrowser: true,
            showExternalBrowserInMoreMenu: true,
          }}
          labels={{
            closeView: "記事ビューを閉じる",
            toggleRead: "この記事を既読または未読に切り替える",
            toggleReadShort: "未読にする",
            toggleStar: "この記事にスターを付けるまたは外す",
            toggleStarShort: "スター付き",
            copyLink: "記事のリンクをコピーする",
            previewToggleOff: "Webプレビューを開く",
            previewToggleOffShort: "プレビューを開く",
            previewToggleOn: "Webプレビューを閉じる",
            previewToggleOnShort: "閉じる",
            openInExternalBrowser: "外部ブラウザーで開く",
            moreActions: "その他の記事操作",
          }}
          onCloseView={vi.fn()}
          onToggleRead={vi.fn()}
          onToggleStar={vi.fn()}
          onCopyLink={vi.fn()}
          onOpenInBrowser={vi.fn()}
          onOpenInExternalBrowser={vi.fn()}
        />
      </div>,
    );

    for (const label of [
      "未読にする: この記事を既読または未読に切り替える",
      "スター付き: この記事にスターを付けるまたは外す",
      "プレビューを開く: Webプレビューを開く",
    ]) {
      const button = screen.getByRole("button", { name: label });
      const visibleLabel = button.querySelector(".max-w-14.truncate");

      expect(button).toHaveClass("h-11", "min-w-6", "px-1.5", "sm:min-w-11", "sm:px-2");
      expect(visibleLabel).not.toBeNull();
      expect(visibleLabel).toHaveClass("min-w-0", "max-w-14", "truncate", "sm:max-w-16");
    }

    expect(screen.getByRole("button", { name: "その他の記事操作" })).toHaveClass("size-8", "touch:size-11");
    expect(screen.getByRole("button", { name: "その他の記事操作" })).not.toHaveClass("md:size-8");
  });

  it("hides the action strip when no article is selected", () => {
    render(
      <ArticleToolbarView
        showCloseButton={false}
        articleState={{
          hasArticle: false,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: false,
          canToggleStar: false,
          showCopyLinkButton: false,
          canCopyLink: false,
          showOpenInBrowserButton: false,
          canOpenInBrowser: false,
          showOpenInExternalBrowserButton: false,
          canOpenInExternalBrowser: false,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Toggle read" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Toggle star" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Web Preview" })).not.toBeInTheDocument();
  });

  it("hides share controls without an article selection even when supplied by the caller", () => {
    render(
      <ArticleToolbarView
        showCloseButton={false}
        articleState={{
          hasArticle: false,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: false,
          canToggleStar: false,
          showCopyLinkButton: true,
          canCopyLink: false,
          showOpenInBrowserButton: true,
          canOpenInBrowser: false,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: false,
        }}
        shareMenuControl={
          <ArticleShareMenu
            article={null}
            supportsReadingList={false}
            showToast={vi.fn()}
            labels={{
              share: "Share",
              copyLink: "Copy link",
              addToReadingList: "Add to Reading List",
              addedToReadingList: "Added to Reading List",
              shareViaEmail: "Share via Email",
              linkCopied: "Link copied",
            }}
          />
        }
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Toggle read" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Toggle star" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Web Preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in External Browser" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
  });

  it("limits the drag region to the center spacer so action buttons stay clickable on overlay title bars", () => {
    const { container } = render(
      <ArticleToolbarView
        showCloseButton
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    const dragRegions = container.querySelectorAll("[data-tauri-drag-region]");
    expect(dragRegions).toHaveLength(1);
    expect(dragRegions[0]).not.toContain(screen.getByRole("button", { name: "Open Web Preview" }));
    expect(dragRegions[0]).not.toContain(screen.getByRole("button", { name: "Open in External Browser" }));
  });

  it("renders a single preview toggle without the legacy display-mode group", () => {
    render(
      <ArticleToolbarView
        showCloseButton
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: true,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Close Web Preview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close Web Preview" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Close Web Preview" })).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:hover:bg-transparent",
      "data-[pressed]:focus-visible:bg-transparent",
    );
    expect(
      screen.getByRole("button", { name: "Close Web Preview" }).querySelector(motionIconSwapSelector),
    ).toHaveAttribute(MOTION_DATA_STATE_ATTRIBUTE, MOTION_ICON_SWAP_STATE_B);
    expect(screen.queryByText("S")).not.toBeInTheDocument();
    expect(screen.queryByText("P")).not.toBeInTheDocument();
  });

  it("keeps browser before copy in the toolbar action order", () => {
    render(
      <ArticleToolbarView
        showCloseButton
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    const toolbarButtons = screen.getAllByRole("button").reduce<string[]>((labels, button) => {
      const label = button.getAttribute("aria-label");
      if (label !== null) {
        labels.push(label);
      }
      return labels;
    }, []);

    expect(toolbarButtons).toEqual([
      "Close article",
      "Toggle read",
      "Toggle star",
      "Open Web Preview",
      "Open in External Browser",
      "Copy link",
    ]);
  });

  it("uses the layoutMode prop for action rendering even when the UI store differs", () => {
    useUiStore.setState({ layoutMode: "mobile" });

    render(
      <ArticleToolbarView
        showCloseButton
        layoutMode="wide"
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in External Browser" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
  });

  it("uses the compact layoutMode prop as a toolbar layout boundary", () => {
    useUiStore.setState({ layoutMode: "mobile" });

    render(
      <ArticleToolbarView
        showCloseButton
        layoutMode="compact"
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in External Browser" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
  });

  it("uses the mobile layoutMode prop for action rendering even when the UI store is wide", () => {
    useUiStore.setState({ layoutMode: "wide" });

    render(
      <ArticleToolbarView
        showCloseButton
        layoutMode="mobile"
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in External Browser" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More actions" })).toBeInTheDocument();
  });

  it("groups secondary link actions under More actions in mobile layout", async () => {
    useUiStore.setState({ layoutMode: "mobile" });
    const user = userEvent.setup();
    const onCopyLink = vi.fn();
    const onOpenInExternalBrowser = vi.fn();

    render(
      <ArticleToolbarView
        showCloseButton
        layoutMode="mobile"
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: true,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={onCopyLink}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={onOpenInExternalBrowser}
      />,
    );

    expect(screen.getByRole("button", { name: "Read: Toggle read" })).toHaveTextContent("Read");
    expect(screen.getByRole("button", { name: "Star: Toggle star" })).toHaveTextContent("Star");
    expect(screen.getByRole("button", { name: "Preview: Open Web Preview" })).toHaveTextContent("Preview");
    expect(screen.getByRole("button", { name: "Read: Toggle read" })).toHaveClass("h-11", "min-w-6", "rounded-md");
    expect(screen.getByRole("button", { name: "Star: Toggle star" })).toHaveClass("h-11", "min-w-6", "rounded-md");
    expect(screen.getByRole("button", { name: "Preview: Open Web Preview" })).toHaveClass(
      "h-11",
      "min-w-6",
      "rounded-md",
    );
    expect(screen.getByRole("button", { name: "Read: Toggle read" })).toHaveClass(
      "bg-transparent",
      "hover:bg-transparent",
      "focus-visible:bg-transparent",
    );
    for (const label of ["Read: Toggle read", "Star: Toggle star", "Preview: Open Web Preview"]) {
      expect(screen.getByRole("button", { name: label })).toHaveClass("inline-flex", "items-center", "justify-center");
    }
    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in External Browser" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Copy link" }));
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Open in External Browser" }));

    expect(onCopyLink).toHaveBeenCalledTimes(1);
    expect(onOpenInExternalBrowser).toHaveBeenCalledTimes(1);
  });

  it("keeps unavailable mobile secondary actions out of the More actions menu", async () => {
    const user = userEvent.setup();
    const onCopyLink = vi.fn();
    const onOpenInExternalBrowser = vi.fn();

    render(
      <ArticleToolbarView
        showCloseButton
        layoutMode="mobile"
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: false,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: true,
          canCopyLink: false,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: true,
          canOpenInExternalBrowser: true,
          showExternalBrowserInMoreMenu: true,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={onCopyLink}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={onOpenInExternalBrowser}
      />,
    );

    await user.click(screen.getByRole("button", { name: "More actions" }));

    expect(screen.queryByRole("menuitem", { name: "Copy link" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("menuitem", { name: "Open in External Browser" }));

    expect(onCopyLink).not.toHaveBeenCalled();
    expect(onOpenInExternalBrowser).toHaveBeenCalledTimes(1);
  });

  it("switches the mobile preview label when Web Preview is already open", () => {
    useUiStore.setState({ layoutMode: "mobile" });

    render(
      <ArticleToolbarView
        showCloseButton
        layoutMode="mobile"
        articleState={{
          hasArticle: true,
          isRead: false,
          isStarred: false,
          isBrowserOpen: true,
        }}
        actionOptions={{
          canToggleRead: true,
          canToggleStar: true,
          showCopyLinkButton: false,
          canCopyLink: false,
          showOpenInBrowserButton: true,
          canOpenInBrowser: true,
          showOpenInExternalBrowserButton: false,
          canOpenInExternalBrowser: false,
        }}
        labels={{
          closeView: "Close article",
          toggleRead: "Toggle read",
          toggleReadShort: "Read",
          toggleStar: "Toggle star",
          toggleStarShort: "Star",
          copyLink: "Copy link",
          previewToggleOff: "Open Web Preview",
          previewToggleOffShort: "Preview",
          previewToggleOn: "Close Web Preview",
          previewToggleOnShort: "Close",
          openInExternalBrowser: "Open in External Browser",
          moreActions: "More actions",
        }}
        onCloseView={vi.fn()}
        onToggleRead={vi.fn()}
        onToggleStar={vi.fn()}
        onCopyLink={vi.fn()}
        onOpenInBrowser={vi.fn()}
        onOpenInExternalBrowser={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Close: Close Web Preview" })).toHaveTextContent("Close");
    expect(screen.getByRole("button", { name: "Close: Close Web Preview" })).toHaveClass(
      "h-11",
      "min-w-6",
      "rounded-md",
    );
    expect(screen.getByRole("button", { name: "Close: Close Web Preview" })).toHaveClass(
      "bg-transparent",
      "hover:bg-transparent",
      "focus-visible:bg-transparent",
    );
    expect(
      screen.getByRole("button", { name: "Close: Close Web Preview" }).querySelector(motionIconSwapSelector),
    ).toHaveAttribute(MOTION_DATA_STATE_ATTRIBUTE, MOTION_ICON_SWAP_STATE_B);
  });
});
