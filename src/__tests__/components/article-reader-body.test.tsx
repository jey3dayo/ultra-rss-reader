import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { ArticleDto, FeedDto } from "@/api/tauri-commands";
import { ArticleReaderBody } from "@/components/reader/article-reader-body";
import { useKeyboard } from "@/hooks/use-keyboard";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const openArticleInExternalBrowserMock = vi.fn();

vi.mock("@/components/reader/article-browser-actions", () => ({
  openArticleInExternalBrowser: (url: string) => openArticleInExternalBrowserMock(url),
}));

vi.mock("@/components/reader/article-tag-chips", () => ({
  ArticleTagChips: () => null,
}));

const baseArticle: ArticleDto = {
  id: "article-1",
  feed_id: "feed-1",
  title: "Article title",
  content_sanitized: '<p><a href="/posts/1">Read more</a></p>',
  summary: null,
  url: "https://example.com/articles/source",
  author: null,
  published_at: "2026-04-01T09:00:00Z",
  thumbnail: null,
  is_read: false,
  is_starred: false,
};

const baseFeed: FeedDto = {
  id: "feed-1",
  account_id: "acc-1",
  folder_id: null,
  remote_id: null,
  title: "Tech Blog",
  url: "https://example.com/feed.xml",
  site_url: "https://example.com/blog?token=secret",
  icon_url: null,
  unread_count: 0,
  reader_mode: "inherit",
  web_preview_mode: "inherit",
  created_at: null,
};

describe("ArticleReaderBody", () => {
  afterEach(() => vi.restoreAllMocks());

  beforeEach(() => {
    openArticleInExternalBrowserMock.mockClear();
    useUiStore.setState({ ...useUiStore.getInitialState(), selectedArticleId: baseArticle.id, contentMode: "reader" });
    usePreferencesStore.setState({ prefs: { open_links: "default_browser" } });
  });

  it("resolves relative content links against the article URL", () => {
    render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);

    fireEvent.click(screen.getByRole("link", { name: "Read more" }));

    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/1");
  });

  it("opens the site from the domain on click and middle-click", () => {
    render(<ArticleReaderBody article={baseArticle} feed={baseFeed} feedName="Tech Blog" hasNextArticle={true} />);

    const link = screen.getByRole("link", { name: "example.com" });

    fireEvent.click(link);
    expect(openArticleInExternalBrowserMock).toHaveBeenCalledTimes(1);
    expect(openArticleInExternalBrowserMock).toHaveBeenLastCalledWith("https://example.com/blog?token=secret");

    fireEvent(link, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    expect(openArticleInExternalBrowserMock).toHaveBeenCalledTimes(2);
    expect(openArticleInExternalBrowserMock).toHaveBeenLastCalledWith("https://example.com/blog?token=secret");
  });

  it("keeps the domain as a host-only site link when there is no feed name", () => {
    render(<ArticleReaderBody article={baseArticle} feed={baseFeed} hasNextArticle={true} />);

    const link = screen.getByRole("link", { name: /example\.com/ });
    expect(link).toHaveAttribute("title", "Open in external browser (example.com)");
    expect(screen.queryByRole("button", { name: /Articles from/ })).not.toBeInTheDocument();
  });

  it("lets the reader content expand across the right pane with viewport-responsive padding", () => {
    const { container } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);

    const readerContent = container.querySelector("article");

    expect(readerContent).toHaveClass("w-full", "px-[clamp(1.75rem,3vw,4rem)]");
    expect(readerContent).not.toHaveClass("max-w-[44rem]");
    expect(readerContent).not.toHaveClass("max-w-[72rem]");
  });

  it("delegates content link clicks added after the article body renders", () => {
    const { container } = render(
      <ArticleReaderBody article={{ ...baseArticle, content_sanitized: "<p>Body</p>" }} hasNextArticle={true} />,
    );
    const contentContainer = container.querySelector("[data-article-content-container]");
    const dynamicLink = document.createElement("a");
    dynamicLink.href = "/posts/dynamic";
    dynamicLink.textContent = "Dynamic link";
    contentContainer?.append(dynamicLink);

    fireEvent.click(dynamicLink);

    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/dynamic");
  });

  it("delegates nested element clicks to the owning content link", () => {
    render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized: '<p><a href="/posts/nested"><span>Nested link</span></a></p>',
        }}
        hasNextArticle={true}
      />,
    );

    fireEvent.click(screen.getByText("Nested link"));

    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/nested");
  });

  it.each([{ metaKey: true }, { ctrlKey: true }, { button: 1 }])(
    "routes modified content clicks externally through the reader opener: %j",
    (modifiers) => {
      usePreferencesStore.setState({ prefs: { open_links: "in_app" } });
      render(<ArticleReaderBody article={baseArticle} />);
      const event = new MouseEvent(modifiers.button ? "auxclick" : "click", {
        bubbles: true,
        cancelable: true,
        ...modifiers,
      });
      const defaultAllowed = screen.getByRole("link", { name: "Read more" }).dispatchEvent(event);
      expect(defaultAllowed).toBe(false);
      expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/1");
      expect(useUiStore.getState().browserUrl).toBeNull();
    },
  );

  it("routes title, content, and detail site links in-app by preference", () => {
    usePreferencesStore.setState({ prefs: { open_links: "in_app" } });
    render(<ArticleReaderBody article={baseArticle} feed={baseFeed} />);
    fireEvent.click(screen.getByRole("button", { name: "Article title" }));
    expect(useUiStore.getState().browserUrl).toBe(baseArticle.url);
    fireEvent.click(screen.getByRole("link", { name: "Read more" }));
    expect(useUiStore.getState().browserUrl).toBe("https://example.com/posts/1");
    const site = screen.getByRole("link", { name: /example\.com/ });
    expect(site).toHaveAttribute("title", "Open in app (example.com)");
    fireEvent.click(site);
    expect(useUiStore.getState().browserUrl).toBe(baseFeed.site_url);
    expect(openArticleInExternalBrowserMock).not.toHaveBeenCalled();
  });

  it("opens linked body images in the preview, routes the original link action, and preserves modifier/middle-click links", async () => {
    usePreferencesStore.setState({ prefs: { open_links: "default_browser" } });
    render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized:
            "<p><a href='/posts/original'><img src='https://cdn.example.com/body.jpg' alt='Linked body'></a></p>",
        }}
        hasNextArticle={true}
      />,
    );

    const image = screen.getByRole("img", { name: "Linked body" });
    fireEvent.click(image);
    await screen.findByRole("dialog", { name: "Linked body" });
    expect(openArticleInExternalBrowserMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Open original link" }));
    await waitFor(() =>
      expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/original"),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    openArticleInExternalBrowserMock.mockClear();
    fireEvent.click(image, { metaKey: true });
    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/original");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    openArticleInExternalBrowserMock.mockClear();
    fireEvent(image, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/original");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("routes plain clicks on linked images without a safe source to the link", () => {
    usePreferencesStore.setState({ prefs: { open_links: "default_browser" } });
    render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized:
            "<p><a href='/posts/original'><img src='https://localhost/private.jpg' alt='Broken linked image'></a></p>",
        }}
        hasNextArticle={true}
      />,
    );

    const image = screen.getByRole("img", { name: "Broken linked image" });
    expect(image).not.toHaveAttribute("src");
    expect(image).not.toHaveAttribute("data-reader-image-preview-trigger");
    fireEvent.click(image);
    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/original");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("activates linked body images from the keyboard without opening the link", async () => {
    usePreferencesStore.setState({ prefs: { open_links: "default_browser" } });
    render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized:
            "<p><a href='/posts/original'><img src='https://cdn.example.com/body.jpg' alt='Linked body'></a></p>",
        }}
        hasNextArticle={true}
      />,
    );

    const anchor = screen.getByRole("link", { name: "Linked body" });
    anchor.focus();
    fireEvent.keyDown(anchor, { key: "Enter" });
    expect(await screen.findByRole("dialog", { name: "Linked body" })).toBeInTheDocument();
    expect(openArticleInExternalBrowserMock).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(anchor).toHaveFocus());
  });

  it("does not let preview keyboard events scroll the article behind the dialog", async () => {
    const { container } = render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized:
            "<p><a href='/posts/original'><img src='https://cdn.example.com/body.jpg' alt='Linked body'></a></p>",
        }}
        hasNextArticle={true}
      />,
    );
    const viewport = container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!viewport) throw new Error("Expected the article scroll viewport");
    viewport.scrollTop = 120;

    fireEvent.click(screen.getByRole("img", { name: "Linked body" }));
    const dialog = await screen.findByRole("dialog", { name: "Linked body" });
    const closeButton = within(dialog).getByRole("button", { name: "Close image preview" });
    const linkButton = within(dialog).getByRole("button", { name: "Open original link" });

    for (const button of [closeButton, linkButton]) {
      for (const key of [" ", "ArrowDown", "ArrowUp"]) {
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
        button.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(viewport.scrollTop).toBe(120);
      }
    }
  });

  it("restores the article scroll position and source focus after closing the image preview", async () => {
    const { container } = render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized:
            "<p>Before</p><p><img src='https://cdn.example.com/body.jpg' alt='Body image'></p><p>After</p>",
        }}
        hasNextArticle={true}
      />,
    );
    const viewport = container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!viewport) throw new Error("Expected the article scroll viewport");
    viewport.scrollTop = 240;

    const image = screen.getByRole("img", { name: "Body image" });
    fireEvent.click(image);
    expect(await screen.findByRole("dialog", { name: "Body image" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(image).toHaveFocus());
    expect(viewport.scrollTop).toBe(240);
  });

  it("requires confirmation for private content and detail site links without exposing URL secrets", () => {
    usePreferencesStore.setState({ prefs: { open_links: "in_app" } });
    render(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          content_sanitized: '<p><a href="http://localhost/private?token=secret">Private content</a></p>',
        }}
        feed={{ ...baseFeed, site_url: "http://localhost/private?token=secret" }}
      />,
    );
    fireEvent.click(screen.getByRole("link", { name: "Private content" }));
    expect(useUiStore.getState().browserUrl).toBeNull();
    const firstConfirm = useUiStore.getState().confirmDialog;
    expect(firstConfirm.message).toContain("localhost");
    expect(firstConfirm.message).not.toMatch(/private\?|token=|secret/);
    useUiStore.getState().closeConfirm();
    firstConfirm.onConfirm?.();
    expect(useUiStore.getState().browserUrl).toBeNull();
    const site = screen.getByRole("link", { name: "localhost" });
    expect(site).toHaveAttribute("title", "Confirmation required for a private host (localhost)");
    fireEvent.click(site);
    useUiStore.getState().confirmDialog.onConfirm?.();
    expect(useUiStore.getState().browserUrl).toBe("http://localhost/private?token=secret");
  });

  it("does not open relative content links without an article URL base", () => {
    render(<ArticleReaderBody article={{ ...baseArticle, url: "" }} hasNextArticle={true} />);

    fireEvent.click(screen.getByRole("link", { name: "Read more" }));

    expect(openArticleInExternalBrowserMock).not.toHaveBeenCalled();
  });

  it("keeps the next-article tooltip and accessible description in sync with the active binding", async () => {
    const user = userEvent.setup();
    const { platform } = usePlatformStore.getState();
    render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);

    const button = screen.getByRole("button", { name: "Next article" });
    expect(button).toHaveAttribute("aria-description", "j");
    await user.hover(button);
    expect(await screen.findByText("Next article (j)")).toBeVisible();

    try {
      act(() => {
        usePlatformStore.setState({ platform: { ...platform, kind: "macos" } });
        usePreferencesStore.setState({ prefs: { shortcut_next_article: "⌘+n" } });
      });
      expect(screen.getByText("Next article (⌘ n)")).toBeVisible();
      act(() => usePlatformStore.setState({ platform: { ...platform, kind: "windows" } }));
      expect(screen.getByText("Next article (Ctrl n)")).toBeVisible();
      expect(button).toHaveAttribute("aria-description", "Ctrl n");

      for (const shortcut of ["", "k", "⌘+r"]) {
        act(() => usePreferencesStore.setState({ prefs: { shortcut_next_article: shortcut } }));
        expect(screen.getByText("Next article")).toBeVisible();
        expect(button).not.toHaveAttribute("aria-description");
      }
    } finally {
      act(() => usePlatformStore.setState({ platform }));
    }
  });

  it.each([
    { shortcut: "?", modifiers: {} },
    { shortcut: "Shift+?", modifiers: { shiftKey: true } },
    { shortcut: "⌘+Shift+?", modifiers: { ctrlKey: true, shiftKey: true } },
  ])("opens help without advertising $shortcut for next article", async ({ shortcut, modifiers }) => {
    const user = userEvent.setup();
    usePreferencesStore.setState({ prefs: { shortcut_next_article: shortcut } });
    renderHook(() => useKeyboard());
    render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);

    fireEvent.keyDown(window, { key: "?", ...modifiers });
    expect(useUiStore.getState().shortcutsHelpOpen).toBe(true);

    const button = screen.getByRole("button", { name: "Next article" });
    await user.hover(button);
    expect(await screen.findByText(/^Next article/)).toHaveTextContent(/^Next article$/);
    expect(button).not.toHaveAttribute("aria-description");
  });

  it("hides the floating next-article button on the last article", () => {
    render(<ArticleReaderBody article={baseArticle} hasNextArticle={false} />);

    expect(screen.queryByRole("button", { name: "Next article" })).not.toBeInTheDocument();
  });

  function getReaderViewport(): HTMLElement {
    const viewport = screen
      .getByTestId("article-reader-scroll-area")
      .querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!viewport) {
      throw new Error("Expected article reader viewport");
    }
    return viewport;
  }

  it.each(["ArrowLeft", "ArrowRight"] as const)(
    "keeps %s in an overflowing article code block for horizontal scrolling",
    (key) => {
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(400);
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
      useUiStore.setState({ focusedPane: "content" });

      render(
        <ArticleReaderBody
          article={{ ...baseArticle, content_sanitized: "<pre><code>wide code</code></pre>" }}
          hasNextArticle={true}
        />,
      );
      const codeBlock = screen.getByText("wide code").closest("pre");
      if (!codeBlock) {
        throw new Error("Expected the article code block");
      }
      const { unmount } = renderHook(() => useKeyboard());
      codeBlock.focus();

      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      const defaultAllowed = codeBlock.dispatchEvent(event);

      expect(defaultAllowed).toBe(true);
      expect(event.defaultPrevented).toBe(false);
      expect(codeBlock).toHaveFocus();
      expect(useUiStore.getState().focusedPane).toBe("content");
      expect(codeBlock).toHaveAttribute("data-reader-horizontal-scroll-region", "true");
      unmount();
    },
  );

  it("does not restore the pruned scroll entry through the unmount cleanup after the article is closed", () => {
    useUiStore.setState({
      articleReaderScrollPositions: new Map([
        ["article-1", 240],
        ["article-2", 480],
      ]),
    });
    const { unmount } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);
    getReaderViewport().scrollTop = 640;

    useUiStore.getState().clearArticle();
    unmount();

    expect(useUiStore.getState().articleReaderScrollPositions.has("article-1")).toBe(false);
    expect(useUiStore.getState().articleReaderScrollPositions.get("article-2")).toBe(480);
  });

  it("does not restore the pruned scroll entry through a pending commit flushed after close", () => {
    const { unmount } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);
    const viewport = getReaderViewport();
    viewport.scrollTop = 280;
    fireEvent.scroll(viewport);

    useUiStore.getState().clearArticle();
    unmount();

    expect(useUiStore.getState().articleReaderScrollPositions.has("article-1")).toBe(false);
  });

  it("persists the viewport scroll position on unmount while the article stays selected", () => {
    const { unmount } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);
    getReaderViewport().scrollTop = 320;

    unmount();

    expect(useUiStore.getState().articleReaderScrollPositions.get("article-1")).toBe(320);
  });

  it("persists the outgoing article scroll when the body unmounts after selecting a cache-miss article", () => {
    useUiStore.setState({
      articleReaderScrollPositions: new Map([["article-2", 480]]),
    });
    const { unmount } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);
    getReaderViewport().scrollTop = 640;

    useUiStore.setState({ selectedArticleId: "article-2" });
    unmount();

    expect(useUiStore.getState().articleReaderScrollPositions.get("article-1")).toBe(640);
    expect(useUiStore.getState().articleReaderScrollPositions.get("article-2")).toBe(480);
  });

  it("flushes a pending scroll commit when the body unmounts after selecting a cache-miss article", () => {
    const { unmount } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);
    const viewport = getReaderViewport();
    viewport.scrollTop = 360;
    fireEvent.scroll(viewport);

    useUiStore.setState({ selectedArticleId: "article-2" });
    unmount();

    expect(useUiStore.getState().articleReaderScrollPositions.get("article-1")).toBe(360);
  });

  it("cleans up delegated content link clicks when switching articles", () => {
    const { rerender } = render(<ArticleReaderBody article={baseArticle} hasNextArticle={true} />);
    const oldLink = screen.getByRole("link", { name: "Read more" });
    oldLink.addEventListener("click", (event) => {
      event.preventDefault();
    });

    rerender(
      <ArticleReaderBody
        article={{
          ...baseArticle,
          id: "article-2",
          content_sanitized: '<p><a href="/posts/2">Second article</a></p>',
        }}
        hasNextArticle={true}
      />,
    );

    fireEvent.click(oldLink);
    fireEvent.click(screen.getByRole("link", { name: "Second article" }));

    expect(openArticleInExternalBrowserMock).toHaveBeenCalledTimes(1);
    expect(openArticleInExternalBrowserMock).toHaveBeenCalledWith("https://example.com/posts/2");
  });
});
