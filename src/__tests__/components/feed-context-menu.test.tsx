import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { MockTauriCommandCall } from "@tests/helpers/tauri-types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedDto } from "@/api/tauri-commands";
import * as tauriCommands from "@/api/tauri-commands";
import { FeedContextMenuContent } from "@/components/reader/feed-context-menu";
import type { SameSiteFeedStats } from "@/hooks/use-same-site-feed-index";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const { deleteFeedMutateAsyncMock, unsubscribeDialogPropsRef } = vi.hoisted(() => ({
  deleteFeedMutateAsyncMock: vi.fn(),
  unsubscribeDialogPropsRef: {
    current: null as null | {
      open: boolean;
      pending?: boolean;
      onConfirm: () => void;
    },
  },
}));

vi.mock("@/components/reader/feed-context-menu-view", () => ({
  FeedContextMenuView: ({
    openSiteLabel,
    hasUnreadArticles,
    markSameSiteFeedsReadLabel,
    hasSameSiteUnread,
    onOpenSite,
    onMarkSameSiteFeedsRead,
    onUnsubscribe,
    displayPresetMenu,
    labelsMenu,
  }: {
    openSiteLabel: string;
    hasUnreadArticles: boolean;
    markSameSiteFeedsReadLabel?: string;
    hasSameSiteUnread?: boolean;
    onOpenSite: () => void;
    onMarkSameSiteFeedsRead?: () => void;
    onUnsubscribe: () => void;
    displayPresetMenu?: ReactNode;
    labelsMenu?: ReactNode;
  }) => (
    <>
      <button type="button" data-has-unread-articles={String(hasUnreadArticles)} onClick={onOpenSite}>
        {openSiteLabel}
      </button>
      {markSameSiteFeedsReadLabel && hasSameSiteUnread && onMarkSameSiteFeedsRead && (
        <button type="button" onClick={onMarkSameSiteFeedsRead}>
          {markSameSiteFeedsReadLabel}
        </button>
      )}
      <button type="button" onClick={onUnsubscribe}>
        Unsubscribe…
      </button>
      {displayPresetMenu}
      {labelsMenu}
    </>
  ),
}));

vi.mock("@/components/reader/feed-display-preset-menu", () => ({
  FeedDisplayPresetMenu: () => <div data-testid="display-preset-menu" />,
}));

vi.mock("@/components/reader/feed-label-menu", () => ({
  FeedLabelMenu: ({ onManage }: { onManage: () => void }) => (
    <button type="button" onClick={onManage}>
      Edit feed tags…
    </button>
  ),
}));

vi.mock("@/components/reader/feed-edit-dialog", () => ({
  FeedEditDialog: () => null,
}));

vi.mock("@/components/reader/unsubscribe-feed-dialog", () => ({
  UnsubscribeDialog: (props: { open: boolean; pending?: boolean; onConfirm: () => void }) => {
    unsubscribeDialogPropsRef.current = props;
    return null;
  },
}));

vi.mock("@/hooks/use-articles", () => ({
  useMarkFeedRead: () => ({ mutate: vi.fn() }),
  useMarkOldUnreadRead: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/hooks/use-confirm-mark-all-read", () => ({
  useConfirmMarkAllRead: () => vi.fn(),
}));

vi.mock("@/hooks/use-delete-feed", () => ({
  useDeleteFeed: () => ({ isPending: false, mutateAsync: deleteFeedMutateAsyncMock }),
}));

vi.mock("@/hooks/use-mark-same-site-feeds-read", () => ({
  useMarkSameSiteFeedsRead: () => vi.fn(),
}));

let sameSiteFeedIndex = new Map<string, SameSiteFeedStats>();

function renderFeedMenu(feed: FeedDto) {
  const { wrapper } = createQueryWrapper();
  return render(<FeedContextMenuContent feed={feed} allFeeds={sampleFeeds} sameSiteFeedIndex={sameSiteFeedIndex} />, {
    wrapper,
  });
}

describe("FeedContextMenuContent", () => {
  let calls: MockTauriCommandCall[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    unsubscribeDialogPropsRef.current = null;
    deleteFeedMutateAsyncMock.mockResolvedValue(undefined);
    sameSiteFeedIndex = new Map();
    calls = [];
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("opens the feed site in the background when the background preference is enabled", async () => {
    usePreferencesStore.setState({ prefs: { open_links_background: "true" }, loaded: true });
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    renderFeedMenu(sampleFeeds[0]);

    fireEvent.click(screen.getByRole("button", { name: "Open example.com" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: "https://example.com", background: true },
      });
    });
  });

  it("surfaces open site failures with a toast", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          throw { type: "UserVisible", message: "Browser unavailable" };
        default:
          return undefined;
      }
    });

    renderFeedMenu(sampleFeeds[0]);

    fireEvent.click(screen.getByRole("button", { name: "Open example.com" }));

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith({ message: "Browser unavailable", severity: "error" });
    });
    expect(calls).toContainEqual({
      cmd: "open_in_browser",
      args: { url: "https://example.com", background: false },
    });
  });

  it("surfaces rejected open site commands with a toast", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    vi.spyOn(tauriCommands, "openInBrowser").mockRejectedValue(new Error("Native command rejected"));

    renderFeedMenu(sampleFeeds[0]);

    fireEvent.click(screen.getByRole("button", { name: "Open example.com" }));

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith({ message: "Native command rejected", severity: "error" });
    });
  });

  it("passes zero unread feeds as unavailable for mark all read", () => {
    const feed = { ...sampleFeeds[0], unread_count: 0 };

    renderFeedMenu(feed);

    expect(screen.getByRole("button", { name: "Open example.com" })).toHaveAttribute(
      "data-has-unread-articles",
      "false",
    );
  });

  it("guards unsubscribe confirmation while the delete mutation is pending", async () => {
    let resolveDelete: () => void = () => {};
    deleteFeedMutateAsyncMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveDelete = resolve;
      }),
    );

    renderFeedMenu(sampleFeeds[0]);

    fireEvent.click(screen.getByRole("button", { name: "Unsubscribe…" }));
    await waitFor(() => expect(unsubscribeDialogPropsRef.current?.open).toBe(true));

    await act(async () => {
      unsubscribeDialogPropsRef.current?.onConfirm();
      unsubscribeDialogPropsRef.current?.onConfirm();
    });

    expect(deleteFeedMutateAsyncMock).toHaveBeenCalledTimes(1);
    expect(unsubscribeDialogPropsRef.current?.pending).toBe(true);

    await act(async () => {
      resolveDelete();
    });
  });

  it.each(["Unsubscribe…", "Edit feed tags…"])("waits for the preview to close before opening %s", async (label) => {
    const close = createDeferred<null>();
    const onEditTags = vi.fn();
    setupTauriMocks((command) => (command === "close_browser_webview" ? close.promise : undefined));
    useUiStore.getState().openBrowser("https://example.com/article");
    const { wrapper } = createQueryWrapper();
    render(
      <FeedContextMenuContent
        feed={sampleFeeds[0]}
        allFeeds={sampleFeeds}
        sameSiteFeedIndex={sameSiteFeedIndex}
        onEditTags={onEditTags}
      />,
      { wrapper },
    );

    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(useUiStore.getState().browserCloseInFlight).toBe(true));
    expect(onEditTags).not.toHaveBeenCalled();
    expect(unsubscribeDialogPropsRef.current?.open).toBe(false);

    await act(async () => close.resolve(null));
    expect(useUiStore.getState().contentMode).not.toBe("browser");
    if (label === "Edit feed tags…") {
      expect(onEditTags).toHaveBeenCalledOnce();
    } else {
      expect(unsubscribeDialogPropsRef.current?.open).toBe(true);
    }
  });

  it("wires the display preset menu into the feed context menu", () => {
    renderFeedMenu(sampleFeeds[0]);

    expect(screen.getByTestId("display-preset-menu")).toBeInTheDocument();
  });

  it("hides mark same-site feeds item when only one feed exists", () => {
    sameSiteFeedIndex = new Map([["example.com", { feedIds: [sampleFeeds[0].id], unreadCount: 5 }]]);

    renderFeedMenu(sampleFeeds[0]);

    expect(screen.queryByRole("button", { name: /mark example\.com as read/i })).not.toBeInTheDocument();
  });

  it("hides mark same-site feeds item when same-site feeds have no unread articles", () => {
    const feed = { ...sampleFeeds[0], site_url: "https://example.com", unread_count: 0 };
    sameSiteFeedIndex = new Map([["example.com", { feedIds: [feed.id, "feed-2"], unreadCount: 0 }]]);

    renderFeedMenu(feed);

    expect(screen.queryByRole("button", { name: /mark example\.com as read/i })).not.toBeInTheDocument();
  });

  it("shows mark same-site feeds item when multiple feeds with unread exist", () => {
    const feed = { ...sampleFeeds[0], site_url: "https://example.com", unread_count: 5 };
    sameSiteFeedIndex = new Map([["example.com", { feedIds: [feed.id, "feed-2"], unreadCount: 10 }]]);

    renderFeedMenu(feed);

    expect(screen.getByRole("button", { name: /mark example\.com as read/i })).toBeInTheDocument();
  });

  it("hides mark same-site feeds item when feed host cannot be determined", () => {
    const feed = { ...sampleFeeds[0], site_url: "", url: "invalid-url", unread_count: 5 };
    sameSiteFeedIndex = new Map();

    renderFeedMenu(feed);

    expect(screen.queryByRole("button", { name: /mark.*as read/i })).not.toBeInTheDocument();
  });
});
