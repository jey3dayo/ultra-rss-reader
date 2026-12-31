import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { flushMicrotasksAndRealTimer } from "@tests/helpers/async-flush";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { MockTauriCommandCall } from "@tests/helpers/tauri-types";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ArticleContextMenu } from "@/components/reader/article-context-menu";
import i18n from "@/lib/i18n";
import { keyboardEvents } from "@/lib/keyboard/keyboard-shortcuts";
import { useUiStore } from "@/stores/ui-store";

describe("ArticleContextMenu", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    // sampleFeeds[0].account_id is "acc-1": select that account so the resolved source
    // feed's edit dialog (opened in the first test below) is not immediately treated as
    // stale for an unselected account and auto-closed.
    useUiStore.setState({ ...useUiStore.getInitialState(), selectedAccountId: "acc-1" });
    setupTauriMocks();
  });

  it("opens the right-clicked article's resolved source feed for editing", async () => {
    render(
      <ArticleContextMenu article={sampleArticles[0]} sourceFeed={sampleFeeds[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit source feed…" }));

    expect(await screen.findByRole("heading", { name: "Edit feed" })).toBeInTheDocument();
  });

  async function startPreviewEdit() {
    const close = createDeferred<null>();
    const showToast = vi.fn();
    const requestClose = vi.fn((_args: unknown) => close.promise);
    setupTauriMocks((cmd, args) => (cmd === "close_browser_webview" ? requestClose(args) : undefined));
    useUiStore.setState({ showToast });
    useUiStore.getState().openBrowser("https://example.com/preview");
    render(
      <ArticleContextMenu article={sampleArticles[0]} sourceFeed={sampleFeeds[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );
    const edit = async () => {
      fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
      await userEvent.setup().click(await screen.findByRole("menuitem", { name: "Edit source feed…" }));
    };
    await edit();
    return { close, edit, requestClose, showToast };
  }

  it("keeps the preview and reports a failed close without opening the editor", async () => {
    const { close, showToast } = await startPreviewEdit();
    await act(async () => close.reject(new Error("close failed")));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({
        message: i18n.t("reader:dialog_preview_close_failed"),
        severity: "error",
      }),
    );
    expect(useUiStore.getState().browserCloseInFlight).toBe(false);
    expect(useUiStore.getState().contentMode).toBe("browser");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("coalesces repeated edits and cancels if selection changes during close", async () => {
    const { close, edit, requestClose, showToast } = await startPreviewEdit();
    await edit();
    expect(requestClose).toHaveBeenCalledTimes(1);
    await act(async () => {
      useUiStore.getState().selectArticle(sampleArticles[1].id);
      close.resolve(null);
    });
    expect(useUiStore.getState()).toMatchObject({ browserCloseInFlight: false, contentMode: "reader" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(showToast).toHaveBeenCalledExactlyOnceWith({
      message: i18n.t("reader:dialog_preview_close_in_progress"),
      severity: "warning",
    });
  });

  it("opens one focused editor after a close that does not publish a reader close event", async () => {
    const { close, edit, requestClose } = await startPreviewEdit();
    await edit();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(requestClose).toHaveBeenCalledExactlyOnceWith({ emitClosedEvent: false });
    await act(async () => close.resolve(null));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("toggles feed tags on the article's source feed from the context menu", async () => {
    const feedTag = { id: "ft-1", account_id: sampleFeeds[0].account_id, name: "News", feed_ids: [] as string[] };
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_feed_tags":
          return [feedTag];
        case "add_feed_tag_links":
          feedTag.feed_ids = [sampleFeeds[0].id];
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticleContextMenu article={sampleArticles[0]} sourceFeed={sampleFeeds[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    const trigger = await screen.findByRole("menuitem", { name: "Feed tags" });
    trigger.focus();
    await user.keyboard("{ArrowRight}");

    const feedTagItem = await screen.findByRole("menuitemcheckbox", { name: "News" });
    expect(feedTagItem).not.toBeChecked();
    await user.click(feedTagItem);

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "add_feed_tag_links",
        args: { accountId: sampleFeeds[0].account_id, tagIds: ["ft-1"], feedIds: [sampleFeeds[0].id] },
      });
    });
    await waitFor(() => expect(feedTagItem).toBeChecked());
  });

  it("opens the source feed editor from the feed tags submenu", async () => {
    setupTauriMocks((cmd) => (cmd === "list_feed_tags" ? [] : undefined));

    render(
      <ArticleContextMenu article={sampleArticles[0]} sourceFeed={sampleFeeds[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    const trigger = await screen.findByRole("menuitem", { name: "Feed tags" });
    trigger.focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "Edit feed tags…" }));

    expect(await screen.findByRole("heading", { name: "Edit feed" })).toBeInTheDocument();
  });

  it("does not offer the feed tags submenu when the source feed is not resolved", async () => {
    render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    expect(await screen.findByRole("menuitem", { name: "Tags" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Feed tags" })).toBeNull();
  });

  it("does not offer source-feed editing when the article feed is no longer resolved", async () => {
    render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    await waitFor(() => {
      expect(screen.queryByRole("menuitem", { name: "Open source feed articles" })).toBeNull();
      expect(screen.queryByRole("menuitem", { name: "Edit source feed…" })).toBeNull();
    });
  });

  it("uses browser wording for the external browser action", async () => {
    render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    expect(await screen.findByRole("menuitem", { name: "Open in external browser" })).toBeInTheDocument();
  });

  it("reuses article actions when opening the browser from the context menu", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    await user.click(await screen.findByRole("menuitem", { name: "Open in external browser" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: sampleArticles[0]?.url, background: false },
      });
    });
  });

  it("opens the source feed site in the external browser from the context menu", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticleContextMenu
        article={sampleArticles[0]}
        sourceFeed={{ ...sampleFeeds[0], site_url: "https://feed-site.example.com" }}
      >
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    await user.click(await screen.findByRole("menuitem", { name: "Open feed site" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: "https://feed-site.example.com", background: false },
      });
    });
  });

  it("does not offer to open the feed site when the source feed has no site URL", async () => {
    render(
      <ArticleContextMenu article={sampleArticles[0]} sourceFeed={{ ...sampleFeeds[0], site_url: "" }}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    expect(await screen.findByRole("menuitem", { name: "Open in external browser" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Open feed site" })).toBeNull();
  });

  it("opens the right-clicked article's source feed from a mixed-feed list without opening the external browser", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });
    useUiStore.getState().selectArticle(sampleArticles[0].id);

    render(
      <>
        <ArticleContextMenu article={sampleArticles[0]} sourceFeed={sampleFeeds[0]}>
          <button type="button">First feed row</button>
        </ArticleContextMenu>
        <ArticleContextMenu article={sampleArticles[2]} sourceFeed={sampleFeeds[1]}>
          <button type="button">Second feed row</button>
        </ArticleContextMenu>
      </>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Second feed row" }));
    await user.click(await screen.findByRole("menuitem", { name: "Open source feed articles" }));

    await waitFor(() => {
      expect(useUiStore.getState()).toMatchObject({
        selection: { type: "feed", feedId: sampleFeeds[1].id },
        selectedArticleId: null,
        contentMode: "empty",
      });
    });
    expect(calls.filter(({ cmd }) => cmd === "open_in_browser")).toEqual([]);
  });

  it("offers source feed navigation when the source feed has no site URL", async () => {
    render(
      <ArticleContextMenu article={sampleArticles[0]} sourceFeed={{ ...sampleFeeds[0], site_url: "" }}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    expect(screen.queryByRole("menuitem", { name: "Open feed site" })).toBeNull();
    expect(await screen.findByRole("menuitem", { name: "Edit source feed…" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Open source feed articles" }));

    await waitFor(() => {
      expect(useUiStore.getState()).toMatchObject({
        selection: { type: "feed", feedId: sampleFeeds[0].id },
        selectedArticleId: null,
        contentMode: "empty",
      });
    });
  });

  it("does not offer to open the feed site when the source feed site URL contains credentials", async () => {
    render(
      <ArticleContextMenu
        article={sampleArticles[0]}
        sourceFeed={{ ...sampleFeeds[0], site_url: "https://user:pass@feed-site.example.com" }}
      >
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    expect(await screen.findByRole("menuitem", { name: "Open in external browser" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Open feed site" })).toBeNull();
  });

  it("does not offer to open the feed site when the source feed site URL is not http(s)", async () => {
    render(
      <ArticleContextMenu
        article={sampleArticles[0]}
        sourceFeed={{ ...sampleFeeds[0], site_url: "ftp://feed-site.example.com" }}
      >
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    expect(await screen.findByRole("menuitem", { name: "Open in external browser" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Open feed site" })).toBeNull();
  });

  it("does not register row context menus as global external-browser shortcut targets", () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <>
        <ArticleContextMenu article={sampleArticles[0]}>
          <button type="button">First article row</button>
        </ArticleContextMenu>
        <ArticleContextMenu article={sampleArticles[1]}>
          <button type="button">Second article row</button>
        </ArticleContextMenu>
        <ArticleContextMenu article={sampleArticles[2]}>
          <button type="button">Third article row</button>
        </ArticleContextMenu>
      </>,
      { wrapper: createWrapper() },
    );

    window.dispatchEvent(new Event(keyboardEvents.openExternalBrowser));

    expect(calls.filter(({ cmd }) => cmd === "open_in_browser")).toHaveLength(0);
  });

  it("row context menus do not handle toggleRead/toggleStar shortcuts", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "mark_article_read":
        case "toggle_article_star":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <>
        <ArticleContextMenu article={sampleArticles[0]}>
          <button type="button">First article row</button>
        </ArticleContextMenu>
        <ArticleContextMenu article={sampleArticles[1]}>
          <button type="button">Second article row</button>
        </ArticleContextMenu>
      </>,
      { wrapper: createWrapper() },
    );

    window.dispatchEvent(new Event(keyboardEvents.toggleRead));
    window.dispatchEvent(new Event(keyboardEvents.toggleStar));
    await flushMicrotasksAndRealTimer();

    expect(calls.filter(({ cmd }) => cmd === "mark_article_read" || cmd === "toggle_article_star")).toEqual([]);
  });

  it("copies the article URL from the context menu", async () => {
    const calls: MockTauriCommandCall[] = [];
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "copy_to_clipboard":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
    await user.click(await screen.findByRole("menuitem", { name: "Copy link" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "copy_to_clipboard",
        args: { text: sampleArticles[0]?.url },
      });
      expect(showToast).toHaveBeenCalledWith("Link copied");
    });
  });

  it("keeps the right-clicked article as the action target when selection data updates while the menu is open", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    const { rerender } = render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    rerender(
      <ArticleContextMenu article={sampleArticles[1]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
    );

    await user.click(await screen.findByRole("menuitem", { name: "Open in external browser" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: sampleArticles[0]?.url, background: false },
      });
    });
    expect(calls).not.toContainEqual({
      cmd: "open_in_browser",
      args: { url: sampleArticles[1]?.url, background: false },
    });
  });

  it("keeps the right-clicked article URL as the copy target when selection data updates while the menu is open", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "copy_to_clipboard":
          return null;
        default:
          return undefined;
      }
    });

    const { rerender } = render(
      <ArticleContextMenu article={sampleArticles[0]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));

    rerender(
      <ArticleContextMenu article={sampleArticles[2]}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
    );

    await user.click(await screen.findByRole("menuitem", { name: "Copy link" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "copy_to_clipboard",
        args: { text: sampleArticles[0]?.url },
      });
    });
    expect(calls).not.toContainEqual({
      cmd: "copy_to_clipboard",
      args: { text: sampleArticles[2]?.url },
    });
  });
});
