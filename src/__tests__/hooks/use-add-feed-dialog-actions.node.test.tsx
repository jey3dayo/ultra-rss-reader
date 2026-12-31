import { Result } from "@praha/byethrow";
import { QueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { addLocalFeed, createFolder, discoverFeeds, updateFeedFolder } from "@/api/tauri-commands";
import { createAddedFeedToast } from "@/components/reader/hooks/feed-dialogs/added-feed-toast";
import {
  getAddFeedDialogRestartBlockerSnapshot,
  resolveAddFeedDiscoveryAction,
  useAddFeedDialogActions,
} from "@/components/reader/hooks/feed-dialogs/use-add-feed-dialog-actions";
import i18n from "@/lib/i18n";
import { resolveAddFeedInvalidationQueryKeys } from "@/lib/query/query-invalidation";
import { createSchemaParseAppError } from "@/lib/ui-errors";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/api/tauri-commands", () => ({
  addLocalFeed: vi.fn(),
  createFolder: vi.fn(),
  discoverFeeds: vi.fn(),
  updateFeedFolder: vi.fn(),
}));

const t = i18n.getFixedT("en", "reader");
const apiHtmlAuthErrorMessage =
  "Auth error: The API returned an HTML page. Check the server URL and any access gateway settings.";
const localizedApiHtmlAuthErrorMessage =
  "認証エラー: サーバーから想定外の応答が返されました。サーバーURLとアクセス認証の設定を確認してください。";

setupBrowserTestDom();
const initialUiState = useUiStore.getState();

describe("useAddFeedDialogActions", () => {
  beforeEach(() => {
    vi.mocked(addLocalFeed).mockReset();
    vi.mocked(createFolder).mockReset();
    vi.mocked(discoverFeeds).mockReset();
    vi.mocked(updateFeedFolder).mockReset();
  });

  afterEach(async () => {
    useUiStore.getState().clearToast();
    useUiStore.setState(initialUiState, true);
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it.each([
    {
      feeds: [],
      expected: { type: "discover-empty", requestId: 7 },
    },
    {
      feeds: [{ url: "https://example.com/feed.xml", title: "Example" }],
      expected: {
        type: "discover-single",
        feeds: [{ url: "https://example.com/feed.xml", title: "Example" }],
        requestId: 7,
      },
    },
    {
      feeds: [
        { url: "https://example.com/rss.xml", title: "RSS" },
        { url: "https://example.com/atom.xml", title: "Atom" },
      ],
      expected: {
        type: "discover-multiple",
        feeds: [
          { url: "https://example.com/rss.xml", title: "RSS" },
          { url: "https://example.com/atom.xml", title: "Atom" },
        ],
        requestId: 7,
      },
    },
  ])("resolves discovery fallback action for %# feed result", ({ feeds, expected }) => {
    expect(resolveAddFeedDiscoveryAction(feeds, 7)).toEqual(expected);
  });

  function renderFeedActions(url: string, language: "ja" | "en", isManualUrlValid = true) {
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      useAddFeedDialogActions({
        accountId: "account-1",
        state: {
          url,
          error: null,
          successMessage: null,
          loading: false,
          discovering: false,
          discoveryRequestId: null,
          discoveredFeeds: [],
          selectedFeedUrl: null,
        },
        dispatch,
        derived: {
          hasManualUrl: Boolean(url.trim()),
          isManualUrlValid,
          urlHint: null,
          urlHintTone: "muted",
          isSubmitDisabled: false,
          isDiscoverDisabled: false,
          discoveredFeedOptions: [],
        },
        trimmedUrl: url.trim(),
        folderSelection: {
          selectedFolderId: null,
          isCreatingFolder: false,
          newFolderName: "",
        },
        queryClient: new QueryClient(),
        onOpenChange: vi.fn(),
        showToast: vi.fn(),
        t: i18n.getFixedT(language, "reader"),
      }),
    );

    return { result, dispatch };
  }

  it("ignores a blank URL on submit", async () => {
    const { result, dispatch } = renderFeedActions("  ", "en");

    await result.current.handleSubmit();

    expect(dispatch).not.toHaveBeenCalled();
    expect(addLocalFeed).not.toHaveBeenCalled();
  });

  it("reports an invalid manual URL before adding a feed when none is selected", async () => {
    const { result, dispatch } = renderFeedActions("invalid", "en", false);

    await result.current.handleSubmit();

    expect(dispatch).toHaveBeenCalledWith({ type: "set-submit-error", error: t("invalid_feed_url") });
    expect(addLocalFeed).not.toHaveBeenCalled();
  });

  it.each(["handleDiscover", "handleSubmit"] as const)("localizes reworded URL failures in %s", async (action) => {
    await i18n.changeLanguage("ja");
    const error = createSchemaParseAppError("args", "Changed", "embedded_credentials_url");
    vi.mocked(discoverFeeds).mockResolvedValue(Result.fail(error));
    vi.mocked(addLocalFeed).mockResolvedValue(Result.fail(error));
    const { result, dispatch } = renderFeedActions("https://user@example.com/feed", "ja");
    await act(() => result.current[action]());
    const discovery = action === "handleDiscover";
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: discovery ? "discover-error" : "set-submit-error",
        error: i18n.getFixedT("ja", "reader")(discovery ? "discovery_failed" : "failed_to_add_feed", {
          message: i18n.t("errors.embedded_credentials_url"),
        }),
      }),
    );
  });

  it("normalizes manual URLs before discovery", async () => {
    vi.mocked(discoverFeeds).mockResolvedValue(
      Result.succeed([{ url: "https://example.com/feed.xml", title: "Example Feed" }]),
    );

    const { result, dispatch } = renderFeedActions(" https://example.com ", "en");

    await act(async () => {
      await result.current.handleDiscover();
    });

    expect(discoverFeeds).toHaveBeenCalledWith("https://example.com");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "discover-single",
        feeds: [{ url: "https://example.com/feed.xml", title: "Example Feed" }],
      }),
    );
  });

  it.each(["not-a-url", "//example.com/feed.xml", "https://[malformed"])(
    "keeps malformed manual URL failures on the invalid URL copy without discovering: %s",
    async (url) => {
      const dispatch = vi.fn();
      const { result } = renderHook(() =>
        useAddFeedDialogActions({
          accountId: "account-1",
          state: {
            url,
            error: null,
            successMessage: null,
            loading: false,
            discovering: false,
            discoveryRequestId: null,
            discoveredFeeds: [],
            selectedFeedUrl: null,
          },
          dispatch,
          derived: {
            hasManualUrl: true,
            isManualUrlValid: false,
            urlHint: t("invalid_feed_url"),
            urlHintTone: "error",
            isSubmitDisabled: true,
            isDiscoverDisabled: true,
            discoveredFeedOptions: [],
          },
          trimmedUrl: url,
          folderSelection: {
            selectedFolderId: null,
            isCreatingFolder: false,
            newFolderName: "",
          },
          queryClient: new QueryClient(),
          onOpenChange: vi.fn(),
          showToast: vi.fn(),
          t,
        }),
      );

      await act(async () => {
        await result.current.handleDiscover();
      });

      expect(discoverFeeds).not.toHaveBeenCalled();
      expect(dispatch).toHaveBeenCalledWith({
        type: "set-invalid-url-error",
        error: t("invalid_feed_url"),
      });
    },
  );

  it("ignores stale discovery responses after a newer URL discovery starts", async () => {
    const firstDiscovery = createDeferred<Awaited<ReturnType<typeof discoverFeeds>>>();
    const secondDiscovery = createDeferred<Awaited<ReturnType<typeof discoverFeeds>>>();
    vi.mocked(discoverFeeds).mockReturnValueOnce(firstDiscovery.promise).mockReturnValueOnce(secondDiscovery.promise);

    const dispatch = vi.fn();
    const createProps = (url: string, trimmedUrl: string) => ({
      accountId: "account-1",
      state: {
        url,
        error: null,
        successMessage: null,
        loading: false,
        discovering: false,
        discoveryRequestId: null,
        discoveredFeeds: [],
        selectedFeedUrl: null,
      },
      dispatch,
      derived: {
        hasManualUrl: true,
        isManualUrlValid: true,
        urlHint: null,
        urlHintTone: "muted" as const,
        isSubmitDisabled: false,
        isDiscoverDisabled: false,
        discoveredFeedOptions: [],
      },
      trimmedUrl,
      folderSelection: {
        selectedFolderId: null,
        isCreatingFolder: false,
        newFolderName: "",
      },
      queryClient: new QueryClient(),
      onOpenChange: vi.fn(),
      showToast: vi.fn(),
      t,
    });
    const { result, rerender } = renderHook(
      ({ url, trimmedUrl }) => useAddFeedDialogActions(createProps(url, trimmedUrl)),
      {
        initialProps: {
          url: "https://old.example.com",
          trimmedUrl: "https://old.example.com",
        },
      },
    );

    const firstRequest = result.current.handleDiscover();
    rerender({
      url: "https://new.example.com",
      trimmedUrl: "https://new.example.com",
    });
    const secondRequest = result.current.handleDiscover();

    await act(async () => {
      secondDiscovery.resolve(Result.succeed([{ url: "https://new.example.com/feed.xml", title: "New Feed" }]));
      await secondRequest;
    });
    await act(async () => {
      firstDiscovery.resolve(Result.succeed([{ url: "https://old.example.com/feed.xml", title: "Old Feed" }]));
      await firstRequest;
    });

    expect(discoverFeeds).toHaveBeenNthCalledWith(1, "https://old.example.com");
    expect(discoverFeeds).toHaveBeenNthCalledWith(2, "https://new.example.com");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "discover-single",
        feeds: [{ url: "https://new.example.com/feed.xml", title: "New Feed" }],
      }),
    );
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "discover-single",
        feeds: [{ url: "https://old.example.com/feed.xml", title: "Old Feed" }],
      }),
    );
  });

  it("ignores a discovery response after the URL changes before another discovery starts", async () => {
    const discovery = createDeferred<Awaited<ReturnType<typeof discoverFeeds>>>();
    vi.mocked(discoverFeeds).mockReturnValue(discovery.promise);

    const dispatch = vi.fn();
    const createProps = (url: string, trimmedUrl: string) => ({
      accountId: "account-1",
      state: {
        url,
        error: null,
        successMessage: null,
        loading: false,
        discovering: false,
        discoveryRequestId: null,
        discoveredFeeds: [],
        selectedFeedUrl: null,
      },
      dispatch,
      derived: {
        hasManualUrl: true,
        isManualUrlValid: true,
        urlHint: null,
        urlHintTone: "muted" as const,
        isSubmitDisabled: false,
        isDiscoverDisabled: false,
        discoveredFeedOptions: [],
      },
      trimmedUrl,
      folderSelection: {
        selectedFolderId: null,
        isCreatingFolder: false,
        newFolderName: "",
      },
      queryClient: new QueryClient(),
      onOpenChange: vi.fn(),
      showToast: vi.fn(),
      t,
    });
    const { result, rerender } = renderHook(
      ({ url, trimmedUrl }) => useAddFeedDialogActions(createProps(url, trimmedUrl)),
      {
        initialProps: {
          url: "https://old.example.com",
          trimmedUrl: "https://old.example.com",
        },
      },
    );

    const request = result.current.handleDiscover();
    rerender({
      url: "https://new.example.com",
      trimmedUrl: "https://new.example.com",
    });

    await act(async () => {
      discovery.resolve(Result.succeed([{ url: "https://old.example.com/feed.xml", title: "Old Feed" }]));
      await request;
    });

    expect(discoverFeeds).toHaveBeenCalledWith("https://old.example.com");
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "start-discover" }));
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "discover-single",
        feeds: [{ url: "https://old.example.com/feed.xml", title: "Old Feed" }],
      }),
    );
  });

  it("ignores same-URL discovery responses after the dialog closes and reopens", async () => {
    const staleDiscovery = createDeferred<Awaited<ReturnType<typeof discoverFeeds>>>();
    const latestDiscovery = createDeferred<Awaited<ReturnType<typeof discoverFeeds>>>();
    vi.mocked(discoverFeeds).mockReturnValueOnce(staleDiscovery.promise).mockReturnValueOnce(latestDiscovery.promise);

    const dispatch = vi.fn();
    const createProps = (open: boolean) => ({
      accountId: "account-1",
      open,
      state: {
        url: "https://example.com",
        error: null,
        successMessage: null,
        loading: false,
        discovering: false,
        discoveryRequestId: null,
        discoveredFeeds: [],
        selectedFeedUrl: null,
      },
      dispatch,
      derived: {
        hasManualUrl: true,
        isManualUrlValid: true,
        urlHint: null,
        urlHintTone: "muted" as const,
        isSubmitDisabled: false,
        isDiscoverDisabled: false,
        discoveredFeedOptions: [],
      },
      trimmedUrl: "https://example.com",
      folderSelection: {
        selectedFolderId: null,
        isCreatingFolder: false,
        newFolderName: "",
      },
      queryClient: new QueryClient(),
      onOpenChange: vi.fn(),
      showToast: vi.fn(),
      t,
    });
    const { result, rerender } = renderHook(({ open }) => useAddFeedDialogActions(createProps(open)), {
      initialProps: { open: true },
    });

    const staleRequest = result.current.handleDiscover();
    rerender({ open: false });
    rerender({ open: true });
    const latestRequest = result.current.handleDiscover();

    await act(async () => {
      latestDiscovery.resolve(Result.succeed([{ url: "https://example.com/latest.xml", title: "Latest Feed" }]));
      await latestRequest;
    });
    await act(async () => {
      staleDiscovery.resolve(Result.succeed([{ url: "https://example.com/stale.xml", title: "Stale Feed" }]));
      await staleRequest;
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "discover-single",
        feeds: [{ url: "https://example.com/latest.xml", title: "Latest Feed" }],
      }),
    );
    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "discover-single",
        feeds: [{ url: "https://example.com/stale.xml", title: "Stale Feed" }],
      }),
    );
  });

  it("localizes the known API HTML auth error when discovery rejects", async () => {
    await i18n.changeLanguage("ja");
    vi.mocked(discoverFeeds).mockRejectedValue(new Error(apiHtmlAuthErrorMessage));

    const { result, dispatch } = renderFeedActions("https://example.com", "ja");

    await act(async () => {
      await result.current.handleDiscover();
    });

    expect(discoverFeeds).toHaveBeenCalledWith("https://example.com");
    expect(dispatch).toHaveBeenNthCalledWith(1, {
      type: "start-discover",
      requestId: 1,
    });
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "discover-error",
      error: i18n.getFixedT("ja", "reader")("discovery_failed", { message: localizedApiHtmlAuthErrorMessage }),
      requestId: 1,
    });
  });

  it("adds the chosen feed and opens its All list only on the success action, even with no unread articles", async () => {
    vi.mocked(addLocalFeed).mockResolvedValue(
      Result.succeed({
        id: "feed-new",
        account_id: "account-1",
        folder_id: null,
        remote_id: null,
        title: "Example Feed",
        url: "https://example.com/atom.xml",
        site_url: "https://example.com",
        icon_url: null,
        unread_count: 0,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      }),
    );
    vi.mocked(updateFeedFolder).mockResolvedValue(Result.succeed(null));

    const dispatch = vi.fn();
    const store = useUiStore.getState();
    store.selectAccount("account-1");
    store.selectSmartView("unread");
    store.openAddFeedDialog();
    const onOpenChange = vi.fn(store.closeAddFeedDialog);
    const queryClient = new QueryClient();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() =>
      useAddFeedDialogActions({
        accountId: "account-1",
        state: {
          url: " https://example.com ",
          error: null,
          successMessage: null,
          loading: false,
          discovering: false,
          discoveryRequestId: null,
          discoveredFeeds: [
            { url: "https://example.com/rss.xml", title: "RSS" },
            { url: "https://example.com/atom.xml", title: "Atom" },
          ],
          selectedFeedUrl: "https://example.com/atom.xml",
        },
        dispatch,
        derived: {
          hasManualUrl: true,
          isManualUrlValid: true,
          urlHint: null,
          urlHintTone: "muted",
          isSubmitDisabled: false,
          isDiscoverDisabled: false,
          discoveredFeedOptions: [
            { value: "https://example.com/rss.xml", label: "RSS" },
            { value: "https://example.com/atom.xml", label: "Atom" },
          ],
        },
        trimmedUrl: "https://example.com",
        folderSelection: {
          selectedFolderId: "folder-1",
          isCreatingFolder: false,
          newFolderName: "",
        },
        queryClient,
        onOpenChange,
        showToast: store.showToast,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(addLocalFeed).toHaveBeenCalledWith("account-1", "https://example.com/atom.xml");
    expect(updateFeedFolder).toHaveBeenCalledWith("feed-new", "folder-1");
    expect(invalidateQueriesSpy.mock.calls.map(([options]) => options)).toEqual(
      resolveAddFeedInvalidationQueryKeys({ accountId: "account-1" }).map((queryKey) => ({ queryKey })),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(useUiStore.getState()).toMatchObject({
      selection: { type: "smart", kind: "unread" },
      viewMode: "unread",
      isAddFeedDialogOpen: false,
      toastMessage: { message: t("feed_added"), severity: "success" },
    });

    const actions = useUiStore.getState().toastMessage?.actions;
    expect(actions?.map(({ label }) => label)).toEqual([t("feed_added_open"), t("feed_added_add_another")]);
    actions?.[0]?.onClick();
    expect(useUiStore.getState()).toMatchObject({
      selectedAccountId: "account-1",
      selection: { type: "feed", feedId: "feed-new" },
      viewMode: "all",
      toastMessage: null,
    });
  });

  it("opens the Add Feed dialog again without changing the current selection", () => {
    const store = useUiStore.getState();
    store.selectAccount("account-1");
    store.selectFeed("feed-existing");
    const toast = createAddedFeedToast({ accountId: "account-1", feedId: "feed-new", folderWarning: null, t });
    store.showToast(toast);

    toast.actions?.[1]?.onClick();
    expect(useUiStore.getState()).toMatchObject({
      selectedAccountId: "account-1",
      selection: { type: "feed", feedId: "feed-existing" },
      viewMode: "unread",
      isAddFeedDialogOpen: true,
      toastMessage: null,
    });
  });

  it("does not run a success action in an account that was selected later", () => {
    const store = useUiStore.getState();
    store.selectAccount("account-1");
    const toast = createAddedFeedToast({ accountId: "account-1", feedId: "feed-new", folderWarning: null, t });
    store.showToast(toast);
    store.selectAccount("account-2");
    store.selectFeed("feed-other-account");

    toast.actions?.[0]?.onClick();
    toast.actions?.[1]?.onClick();
    expect(useUiStore.getState()).toMatchObject({
      selectedAccountId: "account-2",
      selection: { type: "feed", feedId: "feed-other-account" },
      viewMode: "unread",
      isAddFeedDialogOpen: false,
    });
  });

  it("leaves the success actions usable after another overlay blocks the first click", () => {
    const store = useUiStore.getState();
    store.selectAccount("account-1");
    const toast = createAddedFeedToast({ accountId: "account-1", feedId: "feed-new", folderWarning: null, t });
    store.showToast(toast);
    store.showConfirm("Confirm", vi.fn());

    toast.actions?.[0]?.onClick();
    toast.actions?.[1]?.onClick();
    expect(useUiStore.getState().toastMessage).toBe(toast);
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
    expect(useUiStore.getState().isAddFeedDialogOpen).toBe(false);

    store.closeConfirm();
    toast.actions?.[0]?.onClick();
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "feed-new" });
  });

  it("keeps the added-feed actions independent of an actionable sync recovery notice", () => {
    const store = useUiStore.getState();
    store.selectAccount("account-1");
    const recovery = { message: "Reconnect this account", variant: "sync-recovery", persistent: true } as const;
    const toast = createAddedFeedToast({ accountId: "account-1", feedId: "feed-new", folderWarning: null, t });
    store.showToast(recovery);
    store.showToast(toast);
    store.showToast("Routine update");
    expect(useUiStore.getState().toastMessage).toBe(recovery);
    expect(useUiStore.getState().operationToast).toBe(toast);

    toast.actions?.[1]?.onClick();
    expect(useUiStore.getState().isAddFeedDialogOpen).toBe(true);
    expect(useUiStore.getState().operationToast).toBeNull();
    expect(useUiStore.getState().toastMessage).toBe(recovery);
  });

  it("keeps add feed successful when selected folder assignment fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(addLocalFeed).mockResolvedValue(
      Result.succeed({
        id: "feed-new",
        account_id: "account-1",
        folder_id: null,
        remote_id: null,
        title: "Example Feed",
        url: "https://example.com/feed.xml",
        site_url: "https://example.com",
        icon_url: null,
        unread_count: 0,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      }),
    );
    vi.mocked(updateFeedFolder).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "folder was deleted",
      }),
    );

    const dispatch = vi.fn();
    const onOpenChange = vi.fn();
    const showToast = vi.fn();

    const { result } = renderHook(() =>
      useAddFeedDialogActions({
        accountId: "account-1",
        state: {
          url: "https://example.com/feed.xml",
          error: null,
          successMessage: null,
          loading: false,
          discovering: false,
          discoveryRequestId: null,
          discoveredFeeds: [],
          selectedFeedUrl: null,
        },
        dispatch,
        derived: {
          hasManualUrl: true,
          isManualUrlValid: true,
          urlHint: null,
          urlHintTone: "muted",
          isSubmitDisabled: false,
          isDiscoverDisabled: false,
          discoveredFeedOptions: [],
        },
        trimmedUrl: "https://example.com/feed.xml",
        folderSelection: {
          selectedFolderId: "folder-1",
          isCreatingFolder: false,
          newFolderName: "",
        },
        queryClient: new QueryClient(),
        onOpenChange,
        showToast,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(addLocalFeed).toHaveBeenCalledWith("account-1", "https://example.com/feed.xml");
    expect(updateFeedFolder).toHaveBeenCalledWith("feed-new", "folder-1");
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: t("feed_added_folder_failed", { message: "folder was deleted" }),
        severity: "warning",
        actions: [
          expect.objectContaining({ label: t("feed_added_open") }),
          expect.objectContaining({ label: t("feed_added_add_another") }),
        ],
      }),
    );
    expect(consoleError).toHaveBeenCalledWith("Failed to assign folder:", "UserVisible");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows folder creation failures as an error toast before adding the feed", async () => {
    vi.mocked(createFolder).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "folder name taken",
      }),
    );

    const showToast = vi.fn();

    const { result } = renderHook(() =>
      useAddFeedDialogActions({
        accountId: "account-1",
        state: {
          url: "https://example.com/feed.xml",
          error: null,
          successMessage: null,
          loading: false,
          discovering: false,
          discoveryRequestId: null,
          discoveredFeeds: [],
          selectedFeedUrl: null,
        },
        dispatch: vi.fn(),
        derived: {
          hasManualUrl: true,
          isManualUrlValid: true,
          urlHint: null,
          urlHintTone: "muted",
          isSubmitDisabled: false,
          isDiscoverDisabled: false,
          discoveredFeedOptions: [],
        },
        trimmedUrl: "https://example.com/feed.xml",
        folderSelection: {
          selectedFolderId: null,
          isCreatingFolder: true,
          newFolderName: "News",
        },
        queryClient: new QueryClient(),
        onOpenChange: vi.fn(),
        showToast,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(addLocalFeed).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({
      message: t("failed_to_create_folder", { message: "folder name taken" }),
      severity: "error",
    });
  });

  it("ignores repeated submit calls while the first add feed request is in flight", async () => {
    const addFeed = createDeferred<Awaited<ReturnType<typeof addLocalFeed>>>();
    vi.mocked(addLocalFeed).mockReturnValue(addFeed.promise);

    const dispatch = vi.fn();
    const onOpenChange = vi.fn();
    const { result } = renderHook(() =>
      useAddFeedDialogActions({
        accountId: "account-1",
        state: {
          url: "https://example.com/feed.xml",
          error: null,
          successMessage: null,
          loading: false,
          discovering: false,
          discoveryRequestId: null,
          discoveredFeeds: [],
          selectedFeedUrl: null,
        },
        dispatch,
        derived: {
          hasManualUrl: true,
          isManualUrlValid: true,
          urlHint: null,
          urlHintTone: "muted",
          isSubmitDisabled: false,
          isDiscoverDisabled: false,
          discoveredFeedOptions: [],
        },
        trimmedUrl: "https://example.com/feed.xml",
        folderSelection: {
          selectedFolderId: null,
          isCreatingFolder: false,
          newFolderName: "",
        },
        queryClient: new QueryClient(),
        onOpenChange,
        showToast: vi.fn(),
        t,
      }),
    );

    const firstSubmit = result.current.handleSubmit();
    const secondSubmit = result.current.handleSubmit();

    await vi.waitFor(() => {
      expect(addLocalFeed).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      addFeed.resolve(
        Result.succeed({
          id: "feed-new",
          account_id: "account-1",
          folder_id: null,
          remote_id: null,
          title: "Example Feed",
          url: "https://example.com/feed.xml",
          site_url: "https://example.com",
          icon_url: null,
          unread_count: 0,
          reader_mode: "inherit",
          web_preview_mode: "inherit",
          created_at: null,
        }),
      );
      await firstSubmit;
      await secondSubmit;
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(dispatch).toHaveBeenCalledWith({
      type: "set-loading",
      loading: true,
    });
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "set-loading",
      loading: false,
    });
  });

  it("exposes dirty and pending add feed state for restart guards", async () => {
    const addFeed = createDeferred<Awaited<ReturnType<typeof addLocalFeed>>>();
    vi.mocked(addLocalFeed).mockReturnValue(addFeed.promise);

    const { result, rerender, unmount } = renderHook(
      ({ loading, url }) =>
        useAddFeedDialogActions({
          accountId: "account-1",
          open: true,
          state: {
            url,
            error: null,
            successMessage: null,
            loading,
            discovering: false,
            discoveryRequestId: null,
            discoveredFeeds: [],
            selectedFeedUrl: null,
          },
          dispatch: vi.fn(),
          derived: {
            hasManualUrl: true,
            isManualUrlValid: true,
            urlHint: null,
            urlHintTone: "muted",
            isSubmitDisabled: false,
            isDiscoverDisabled: false,
            discoveredFeedOptions: [],
          },
          trimmedUrl: url.trim(),
          folderSelection: {
            selectedFolderId: null,
            isCreatingFolder: false,
            newFolderName: "",
          },
          queryClient: new QueryClient(),
          onOpenChange: vi.fn(),
          showToast: vi.fn(),
          t,
        }),
      {
        initialProps: {
          loading: false,
          url: " https://example.com/feed.xml ",
        },
      },
    );

    expect(getAddFeedDialogRestartBlockerSnapshot()).toEqual({
      dirty: true,
      pending: false,
    });

    const submit = result.current.handleSubmit();
    await vi.waitFor(() => {
      expect(addLocalFeed).toHaveBeenCalledTimes(1);
    });
    rerender({
      loading: true,
      url: " https://example.com/feed.xml ",
    });

    expect(getAddFeedDialogRestartBlockerSnapshot()).toEqual({
      dirty: true,
      pending: true,
    });

    await act(async () => {
      addFeed.resolve(
        Result.succeed({
          id: "feed-new",
          account_id: "account-1",
          folder_id: null,
          remote_id: null,
          title: "Example Feed",
          url: "https://example.com/feed.xml",
          site_url: "https://example.com",
          icon_url: null,
          unread_count: 0,
          reader_mode: "inherit",
          web_preview_mode: "inherit",
          created_at: null,
        }),
      );
      await submit;
    });
    unmount();

    expect(getAddFeedDialogRestartBlockerSnapshot()).toEqual({
      dirty: false,
      pending: false,
    });
  });

  it("clears loading and keeps the submit error when adding a feed fails", async () => {
    vi.mocked(addLocalFeed).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "network down",
      }),
    );

    const dispatch = vi.fn();
    const showToast = vi.fn();
    const onOpenChange = vi.fn();
    const queryClient = new QueryClient();

    const { result } = renderHook(() =>
      useAddFeedDialogActions({
        accountId: "account-1",
        state: {
          url: "https://example.com/feed.xml",
          error: null,
          successMessage: null,
          loading: false,
          discovering: false,
          discoveryRequestId: null,
          discoveredFeeds: [],
          selectedFeedUrl: null,
        },
        dispatch,
        derived: {
          hasManualUrl: true,
          isManualUrlValid: true,
          urlHint: null,
          urlHintTone: "muted",
          isSubmitDisabled: false,
          isDiscoverDisabled: false,
          discoveredFeedOptions: [],
        },
        trimmedUrl: "https://example.com/feed.xml",
        folderSelection: {
          selectedFolderId: null,
          isCreatingFolder: false,
          newFolderName: "",
        },
        queryClient,
        onOpenChange,
        showToast,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSubmit();
    });

    expect(dispatch).toHaveBeenNthCalledWith(1, {
      type: "set-loading",
      loading: true,
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "set-submit-error",
      error: t("failed_to_add_feed", { message: "network down" }),
    });
    expect(dispatch).toHaveBeenLastCalledWith({
      type: "set-loading",
      loading: false,
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("keeps late submit success quiet after the dialog is externally closed while pending", async () => {
    const addFeed = createDeferred<Awaited<ReturnType<typeof addLocalFeed>>>();
    vi.mocked(addLocalFeed).mockReturnValue(addFeed.promise);

    const dispatch = vi.fn();
    const onOpenChange = vi.fn();
    const showToast = vi.fn();
    const queryClient = new QueryClient();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

    const createProps = (open: boolean) => ({
      accountId: "account-1",
      open,
      state: {
        url: "https://example.com/feed.xml",
        error: null,
        successMessage: null,
        loading: false,
        discovering: false,
        discoveryRequestId: null,
        discoveredFeeds: [],
        selectedFeedUrl: null,
      },
      dispatch,
      derived: {
        hasManualUrl: true,
        isManualUrlValid: true,
        urlHint: null,
        urlHintTone: "muted" as const,
        isSubmitDisabled: false,
        isDiscoverDisabled: false,
        discoveredFeedOptions: [],
      },
      trimmedUrl: "https://example.com/feed.xml",
      folderSelection: {
        selectedFolderId: null,
        isCreatingFolder: false,
        newFolderName: "",
      },
      queryClient,
      onOpenChange,
      showToast,
      t,
    });
    const { result, rerender } = renderHook(({ open }) => useAddFeedDialogActions(createProps(open)), {
      initialProps: { open: true },
    });

    const submit = result.current.handleSubmit();
    rerender({ open: false });

    await act(async () => {
      addFeed.resolve(
        Result.succeed({
          id: "feed-new",
          account_id: "account-1",
          folder_id: null,
          remote_id: null,
          title: "Example Feed",
          url: "https://example.com/feed.xml",
          site_url: "https://example.com",
          icon_url: null,
          unread_count: 0,
          reader_mode: "inherit",
          web_preview_mode: "inherit",
          created_at: null,
        }),
      );
      await submit;
    });

    expect(invalidateQueriesSpy).toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({
      type: "set-loading",
      loading: true,
    });
  });
});
