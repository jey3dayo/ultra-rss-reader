import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildOpmlExportFilename,
  useAccountDetailDangerZone,
} from "@/components/settings/hooks/account-detail/use-account-detail-danger-zone";
import { TOAST_AUTO_DISMISS_TIMEOUT_MS } from "@/constants/ui-runtime";
import { queryKeys } from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const TAGS_QUERY_KEY = ["tags"] as const;
const ARTICLE_TAGS_QUERY_KEY = ["articleTags"] as const;
const MUTE_KEYWORD_QUERY_KEY = ["muteKeywords"] as const;

const {
  deleteAccountMock,
  exportLocalAccountSyncOperationsMock,
  exportOpmlToFileMock,
  getLocalAccountSyncSettingsMock,
  getPreferencesMock,
  importLocalAccountSyncOperationsMock,
  importOpmlMock,
  revealExportedOpmlMock,
  setLocalAccountSyncSettingsMock,
  setPreferenceMock,
} = vi.hoisted(() => ({
  deleteAccountMock: vi.fn(),
  exportLocalAccountSyncOperationsMock: vi.fn(),
  exportOpmlToFileMock: vi.fn(),
  getLocalAccountSyncSettingsMock: vi.fn(),
  getPreferencesMock: vi.fn(),
  importLocalAccountSyncOperationsMock: vi.fn(),
  importOpmlMock: vi.fn(),
  revealExportedOpmlMock: vi.fn(),
  setLocalAccountSyncSettingsMock: vi.fn(),
  setPreferenceMock: vi.fn(),
}));

const { showSaveDialogMock } = vi.hoisted(() => ({ showSaveDialogMock: vi.fn() }));

vi.mock("@/api/tauri-commands", () => ({
  deleteAccount: deleteAccountMock,
  exportLocalAccountSyncOperations: exportLocalAccountSyncOperationsMock,
  exportOpmlToFile: exportOpmlToFileMock,
  getLocalAccountSyncSettings: getLocalAccountSyncSettingsMock,
  getPreferences: getPreferencesMock,
  importLocalAccountSyncOperations: importLocalAccountSyncOperationsMock,
  importOpml: importOpmlMock,
  revealExportedOpml: revealExportedOpmlMock,
  setLocalAccountSyncSettings: setLocalAccountSyncSettingsMock,
  setPreference: setPreferenceMock,
}));

vi.mock("@/lib/platform/save-dialog", () => ({ showSaveDialog: showSaveDialogMock }));

setupBrowserTestDom();

const savedOpml = { file_name: "Local-feeds.opml", export_id: "de305d54-75b4-431b-adb2-eb6b9e546014" };

describe("useAccountDetailDangerZone", () => {
  const t = i18n.getFixedT("en", "settings");

  beforeEach(() => {
    exportOpmlToFileMock.mockReset();
    exportOpmlToFileMock.mockResolvedValue(Result.succeed(savedOpml));
    revealExportedOpmlMock.mockReset();
    showSaveDialogMock.mockReset();
    showSaveDialogMock.mockResolvedValue("/tmp/Local-feeds.opml");
    exportLocalAccountSyncOperationsMock.mockReset();
    deleteAccountMock.mockReset();
    getLocalAccountSyncSettingsMock.mockReset();
    getPreferencesMock.mockReset();
    importLocalAccountSyncOperationsMock.mockReset();
    importOpmlMock.mockReset();
    setLocalAccountSyncSettingsMock.mockReset();
    setPreferenceMock.mockReset();
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(null));
    exportLocalAccountSyncOperationsMock.mockResolvedValue(Result.succeed({ operations_written: 0 }));
    importLocalAccountSyncOperationsMock.mockResolvedValue(
      Result.succeed({
        loaded_operations: 0,
        foreign_operations_skipped: 0,
        applied_operations: 0,
        rejected_operations: 0,
        rejected_files: 0,
        conflicted_candidates: 0,
        applied: true,
        folders_upserted: 0,
        feeds_upserted: 0,
        article_states_applied: 0,
        tags_upserted: 0,
        tags_removed: 0,
        article_tags_added: 0,
        article_tags_removed: 0,
        mute_keywords_upserted: 0,
        mute_keywords_removed: 0,
        unmatched_article_keys: 0,
        skipped_removed_tags: 0,
        conflict_count: 0,
      }),
    );
    setLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setPreferenceMock.mockResolvedValue(Result.succeed(null));
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: false });
  });

  afterEach(async () => {
    vi.useRealTimers();
    cleanup();
    await new Promise<void>((resolve) => setImmediate(resolve));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: false });
  });

  it("builds a safe OPML filename and falls back when the account name is empty or only forbidden characters", () => {
    expect(buildOpmlExportFilename("FreshRSS")).toBe("FreshRSS-feeds.opml");
    expect(buildOpmlExportFilename("  ")).toBe("feeds.opml");
    expect(buildOpmlExportFilename('<>:"/\\|?*')).toBe("feeds.opml");
  });

  it("guards repeated OPML exports while the current export is in flight", async () => {
    const exportResult = createDeferred<ReturnType<typeof Result.succeed<typeof savedOpml>>>();
    exportOpmlToFileMock.mockReturnValue(exportResult.promise);
    const queryClient = createTestQueryClient();
    const account = { ...sampleAccounts[0], name: "Local" };

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account,
        queryClient,
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    let firstExport: Promise<void> | undefined;
    let secondExport: Promise<void> | undefined;
    act(() => {
      firstExport = result.current.handleExportOpml();
      secondExport = result.current.handleExportOpml();
    });

    expect(result.current.exportingOpml).toBe(true);
    expect(showSaveDialogMock).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(exportOpmlToFileMock).toHaveBeenCalledTimes(1);
    });
    expect(exportOpmlToFileMock).toHaveBeenCalledWith("acc-1", "/tmp/Local-feeds.opml");

    exportResult.resolve(Result.succeed(savedOpml));
    await firstExport;
    await secondExport;

    await waitFor(() => {
      expect(result.current.exportingOpml).toBe(false);
    });
  });

  it("exposes import pending state and guards repeated OPML imports while in flight", async () => {
    const importResult = createDeferred<ReturnType<typeof Result.succeed<{ feeds: []; duplicate_count: number }>>>();
    importOpmlMock.mockReturnValue(importResult.promise);
    const queryClient = createTestQueryClient();
    const account = { ...sampleAccounts[0], id: "acc-1" };
    const file = new File(["<opml />"], "feeds.opml");

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account,
        queryClient,
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    let firstImport: Promise<void> | undefined;
    let secondImport: Promise<void> | undefined;
    act(() => {
      firstImport = result.current.handleImportOpml(file);
      secondImport = result.current.handleImportOpml(file);
    });

    expect(result.current.importingOpml).toBe(true);
    await waitFor(() => {
      expect(importOpmlMock).toHaveBeenCalledTimes(1);
    });
    expect(importOpmlMock).toHaveBeenCalledWith("acc-1", "<opml />");

    importResult.resolve(Result.succeed({ feeds: [], duplicate_count: 1 }));
    await firstImport;
    await secondImport;

    await waitFor(() => {
      expect(result.current.importingOpml).toBe(false);
    });
  });

  it.each(["unsaved folder", "saving folder", "account confirmation", "sync recovery"])(
    "keeps OPML results on the account screen during %s",
    async (blocker) => {
      const folder = {
        account_id: "acc-1",
        sync_folder_path: "/fixture/saved",
        sync_account_id: "fixture-sync",
        device_id: "fixture-device",
        enabled: true,
      };
      const report = { feeds: [sampleFeeds[0]], duplicate_count: 2 };
      const pendingImport = createDeferred<ReturnType<typeof Result.succeed<typeof report>>>();
      const pendingSave = createDeferred<ReturnType<typeof Result.succeed<typeof folder>>>();
      const account = { ...sampleAccounts[0], kind: "Local" };
      const queryClient = createTestQueryClient();
      getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(folder));
      setLocalAccountSyncSettingsMock.mockReturnValue(pendingSave.promise);
      importOpmlMock.mockReturnValue(pendingImport.promise);
      useUiStore.getState().openSettingsAccount(account.id);

      const { result } = renderHook(() =>
        useAccountDetailDangerZone({ account, queryClient, t, onAccountDeleted: vi.fn() }),
      );
      await waitFor(() => expect(result.current.localSyncFolderPath).toBe(folder.sync_folder_path));

      let importPromise: Promise<void> | undefined;
      let savePromise: Promise<void> | undefined;
      act(() => {
        importPromise = result.current.handleImportOpml(new File(["<opml />"], "feeds.opml"));
      });
      await waitFor(() => expect(importOpmlMock).toHaveBeenCalledOnce());

      act(() => {
        switch (blocker) {
          case "unsaved folder":
            result.current.setLocalSyncFolderPath("/fixture/draft");
            break;
          case "saving folder":
            savePromise = result.current.handleSaveLocalSyncFolder();
            break;
          case "account confirmation":
            result.current.handleRequestDelete();
            break;
          case "sync recovery":
            useUiStore.getState().showToast({ message: "Recover sync", variant: "sync-recovery", persistent: true });
            break;
        }
      });

      await act(async () => {
        pendingImport.resolve(Result.succeed(report));
        await importPromise;
      });
      expect(result.current.opmlImportSummary).toBe("OPML imported: 1 added, 2 duplicates skipped.");
      expect(useUiStore.getState()).toMatchObject({
        settingsOpen: true,
        settingsAccountId: account.id,
        subscriptionsWorkspace: null,
      });

      if (blocker === "unsaved folder") expect(result.current.localSyncFolderPath).toBe("/fixture/draft");
      if (blocker === "saving folder") {
        expect(result.current.savingLocalSyncSettings).toBe(true);
        await act(async () => {
          pendingSave.resolve(Result.succeed(folder));
          await savePromise;
        });
      }
      if (blocker === "account confirmation") expect(useUiStore.getState().confirmDialog.open).toBe(true);
      if (blocker === "sync recovery") expect(useUiStore.getState().toastMessage?.message).toBe("Recover sync");
    },
  );

  it.each(["settings closed", "account switched under sync recovery"])(
    "reports the originating Local import after %s",
    async (context) => {
      const first = { ...sampleAccounts[0], name: "Original account ".repeat(12).trim(), kind: "Local" };
      const next = { ...first, id: "acc-other", name: "Current account" };
      const queryClient = createTestQueryClient();
      const report = { feeds: [sampleFeeds[0]], duplicate_count: 2 };
      const firstResult = createDeferred<ReturnType<typeof Result.succeed<typeof report>>>();
      importOpmlMock
        .mockReturnValueOnce(firstResult.promise)
        .mockResolvedValueOnce(Result.succeed({ feeds: [], duplicate_count: 4 }));
      useUiStore.getState().openSettingsAccount(first.id);
      const initialView = renderHook(() =>
        useAccountDetailDangerZone({ account: first, queryClient, t, onAccountDeleted: vi.fn() }),
      );

      let firstImport: Promise<void> | undefined;
      act(() => {
        firstImport = initialView.result.current.handleImportOpml(new File(["<opml />"], "private-file.opml"));
      });
      await waitFor(() => expect(importOpmlMock).toHaveBeenCalledWith(first.id, "<opml />"));
      initialView.unmount();

      const recoveryAction = vi.fn();
      if (context === "settings closed") {
        useUiStore.getState().closeSettings();
      } else {
        useUiStore.getState().openSettingsAccount(next.id);
        useUiStore.getState().showToast({
          message: "Recover sync",
          variant: "sync-recovery",
          persistent: true,
          actions: [{ label: "Recover", onClick: recoveryAction }],
        });
        const currentView = renderHook(() =>
          useAccountDetailDangerZone({ account: next, queryClient, t, onAccountDeleted: vi.fn() }),
        );
        await act(async () => currentView.result.current.handleImportOpml(new File(["<opml />"], "newer.opml")));
        expect(currentView.result.current.opmlImportSummary).toBe("OPML imported: 0 added, 4 duplicates skipped.");
      }

      await act(async () => {
        firstResult.resolve(Result.succeed(report));
        await firstImport;
      });

      const summary = `OPML imported: 1 added, 2 duplicates skipped. Account: ${first.name}.`;
      const after = useUiStore.getState();
      expect(after.subscriptionsWorkspace).toBeNull();
      expect(after.toastAnnouncements.at(-1)?.message).toBe(summary);
      if (context === "settings closed") {
        expect(after.settingsOpen).toBe(false);
        expect(after.toastMessage?.message).toBe(summary);
      } else {
        expect(after.settingsAccountId).toBe(next.id);
        expect(after.toastMessage).toMatchObject({
          message: "Recover sync",
          variant: "sync-recovery",
          persistent: true,
          completionMessage: summary,
        });
        after.toastMessage?.actions?.[0]?.onClick();
        expect(recoveryAction).toHaveBeenCalledOnce();
      }
    },
  );

  it.each(["success", "failure", "rejection"])(
    "keeps the latest successful import after a newer %s on the same Local account",
    async (outcome) => {
      const account = { ...sampleAccounts[0], kind: "Local" };
      const queryClient = createTestQueryClient();
      const oldReport = { feeds: [sampleFeeds[0]], duplicate_count: 2 };
      const oldResult = createDeferred<ReturnType<typeof Result.succeed<typeof oldReport>>>();
      importOpmlMock.mockReturnValueOnce(oldResult.promise);
      if (outcome === "success") {
        importOpmlMock.mockResolvedValueOnce(Result.succeed({ feeds: [sampleFeeds[0]], duplicate_count: 4 }));
      } else if (outcome === "failure") {
        importOpmlMock.mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "Invalid XML" }));
      } else {
        importOpmlMock.mockRejectedValueOnce(new Error("Invalid XML"));
      }
      const renderImport = () =>
        renderHook(() => useAccountDetailDangerZone({ account, queryClient, t, onAccountDeleted: vi.fn() }));
      useUiStore.getState().openSettingsAccount(account.id);
      const first = renderImport();
      let oldImport: Promise<void> | undefined;
      act(() => {
        oldImport = first.result.current.handleImportOpml(new File(["<opml />"], "first.opml"));
      });
      await waitFor(() => expect(importOpmlMock).toHaveBeenCalledOnce());
      first.unmount();
      useUiStore.getState().closeSettings();
      useUiStore.getState().openSettingsAccount(account.id);

      const newer = renderImport();
      await act(async () => newer.result.current.handleImportOpml(new File(["<opml />"], "second.opml")));
      const newerSummary = "OPML imported: 1 added, 4 duplicates skipped.";
      const failure = "Failed to import OPML: Invalid XML";
      expect(useUiStore.getState().toastMessage?.message).toBe(outcome === "success" ? newerSummary : failure);

      await act(async () => {
        oldResult.resolve(Result.succeed(oldReport));
        await oldImport;
      });
      const ui = useUiStore.getState();
      const expected =
        outcome === "success"
          ? newerSummary
          : `OPML imported: 1 added, 2 duplicates skipped. Account: ${account.name}.`;
      expect(ui.toastMessage?.message).toBe(expected);
      expect(ui.toastAnnouncements.at(-1)?.message).toBe(expected);
      if (outcome !== "success") {
        expect(newer.result.current.dataSectionErrorMessage).toBe(failure);
        expect(ui.settingsOpen).toBe(true);
        expect(ui.subscriptionsWorkspace).toBeNull();
      }
    },
  );

  it("uses the account snapshot from export start for the suggested filename and command", async () => {
    const dialogResult = createDeferred<string | null>();
    showSaveDialogMock.mockReturnValue(dialogResult.promise);
    const firstAccount = { ...sampleAccounts[0], id: "acc-1", name: "Local Work" };
    const secondAccount = { ...sampleAccounts[0], id: "acc-2", name: "Local Personal" };

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailDangerZone({
          account,
          queryClient: createTestQueryClient(),
          t,
          onAccountDeleted: vi.fn(),
        }),
      { initialProps: { account: firstAccount } },
    );

    const exportOpmlPromise = result.current.handleExportOpml();
    rerender({ account: secondAccount });

    dialogResult.resolve("/tmp/Local Work-feeds.opml");
    await exportOpmlPromise;

    expect(showSaveDialogMock).toHaveBeenCalledWith({
      defaultPath: "Local Work-feeds.opml",
      filters: [{ name: "OPML", extensions: ["opml"] }],
    });
    expect(exportOpmlToFileMock).toHaveBeenCalledWith("acc-1", "/tmp/Local Work-feeds.opml");
  });

  it("treats a canceled save dialog as a silent no-op without invoking the export command", async () => {
    showSaveDialogMock.mockResolvedValue(null);

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleExportOpml();
    });

    expect(exportOpmlToFileMock).not.toHaveBeenCalled();
    expect(useUiStore.getState().toastMessage?.message).toBeUndefined();
    expect(result.current.exportingOpml).toBe(false);
  });

  it("skips the export write when the dialog resolves after unmount", async () => {
    const dialogResult = createDeferred<string | null>();
    showSaveDialogMock.mockReturnValue(dialogResult.promise);

    const { result, unmount } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    const exportOpmlPromise = result.current.handleExportOpml();
    unmount();

    dialogResult.resolve("/tmp/Local-feeds.opml");
    await exportOpmlPromise;

    expect(exportOpmlToFileMock).not.toHaveBeenCalled();
  });

  it("surfaces export write failures with the OPML export error toast", async () => {
    exportOpmlToFileMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "disk full" }));

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleExportOpml();
    });

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Failed to export OPML: disk full");
    });
    expect(result.current.exportingOpml).toBe(false);
  });

  it("reports an expired save location without showing a path or claiming the write failed", async () => {
    revealExportedOpmlMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "/tmp/private" }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await act(async () => result.current.handleExportOpml());
    const [action] = useUiStore.getState().toastMessage?.actions ?? [];
    await act(async () => action?.onClick());

    expect(revealExportedOpmlMock).toHaveBeenCalledWith(savedOpml.export_id);
    expect(useUiStore.getState().toastMessage).toMatchObject({
      message: "Couldn't open the save location. Check the folder you chose when saving.",
      severity: "error",
    });
    expect(consoleError).toHaveBeenCalledWith("Could not open the OPML save location.");
  });

  it.each(["primary", "recovery", "new primary"] as const)(
    "keeps a reveal failure visible until dismissed without replacing another notification (%s)",
    async (kind) => {
      vi.useFakeTimers();
      const recovery = { message: "Recover sync", variant: "sync-recovery", persistent: true } as const;
      if (kind !== "primary") useUiStore.getState().showToast(recovery);
      const reveal = createDeferred<ReturnType<typeof Result.fail<{ type: "UserVisible"; message: string }>>>();
      revealExportedOpmlMock.mockReturnValue(reveal.promise);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { result } = renderHook(() =>
        useAccountDetailDangerZone({
          account: sampleAccounts[0],
          queryClient: createTestQueryClient(),
          t,
          onAccountDeleted: vi.fn(),
        }),
      );

      await act(async () => result.current.handleExportOpml());
      const slot = kind === "primary" ? "toastMessage" : "operationToast";
      const [action] = useUiStore.getState()[slot]?.actions ?? [];
      expect(action?.label).toBe("Open save location");
      act(() => {
        action?.onClick();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TOAST_AUTO_DISMISS_TIMEOUT_MS + 1);
      });
      const pendingToast = useUiStore.getState()[slot];
      expect(pendingToast).toMatchObject({
        message: "Opening save location…",
        actions: [{ label: "Open save location", disabled: true, focusableWhenDisabled: true }],
      });
      act(() => {
        pendingToast?.actions?.[0]?.onClick();
      });
      expect(revealExportedOpmlMock).toHaveBeenCalledTimes(1);

      const anotherToast = { message: "Newer warning", severity: "warning", persistent: true } as const;
      if (kind === "new primary") act(() => useUiStore.getState().showToast(anotherToast));
      await act(async () => {
        reveal.resolve(Result.fail({ type: "UserVisible", message: "/tmp/private" }));
        await reveal.promise;
      });

      const failure = useUiStore.getState()[slot];
      expect(failure).toMatchObject({
        severity: "error",
        message: "Couldn't open the save location. Check the folder you chose when saving.",
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TOAST_AUTO_DISMISS_TIMEOUT_MS * 2);
      });
      expect(useUiStore.getState()[slot]).toBe(failure);
      act(() => {
        const { clearToast, clearOperationToast } = useUiStore.getState();
        if (kind === "primary") clearToast();
        else clearOperationToast();
      });
      expect(useUiStore.getState()[slot]).toBeNull();
      if (kind !== "primary") {
        expect(useUiStore.getState().toastMessage).toBe(kind === "recovery" ? recovery : anotherToast);
      }
    },
  );

  it.each(["export", "toast"] as const)("leaves a newer %s in place when reveal fails late", async (kind) => {
    const reveal = createDeferred<ReturnType<typeof Result.fail<{ type: "UserVisible"; message: string }>>>();
    revealExportedOpmlMock.mockReturnValue(reveal.promise);
    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );
    await act(async () => result.current.handleExportOpml());
    const [action] = useUiStore.getState().toastMessage?.actions ?? [];
    act(() => {
      action?.onClick();
    });
    expect(revealExportedOpmlMock).toHaveBeenCalledWith(savedOpml.export_id);

    const nextReceipt = { file_name: "new.opml", export_id: "de305d54-75b4-431b-adb2-eb6b9e546015" };
    if (kind === "export") {
      exportOpmlToFileMock.mockResolvedValue(Result.succeed(nextReceipt));
      await act(async () => result.current.handleExportOpml());
    } else {
      act(() => useUiStore.getState().showToast("Newer notification"));
    }
    await act(async () => {
      reveal.resolve(Result.fail({ type: "UserVisible", message: "/tmp/private" }));
      await reveal.promise;
    });

    expect(useUiStore.getState().toastMessage?.message).toBe(
      kind === "export" ? "Saved to new.opml" : "Newer notification",
    );
  });

  it("shows the export error toast when the native save dialog is unavailable", async () => {
    showSaveDialogMock.mockRejectedValue(new Error("dialog unavailable"));

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleExportOpml();
    });

    expect(exportOpmlToFileMock).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Failed to export OPML: dialog unavailable");
    });
    expect(result.current.exportingOpml).toBe(false);
  });

  it("invalidates reader article caches after account delete succeeds", async () => {
    deleteAccountMock.mockResolvedValue(Result.succeed(null));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, sampleAccounts);
    queryClient.setQueryData(queryKeys.feeds.root, sampleFeeds);
    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.articles.byFeed("feed-2", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-2", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.starredArticles.byAccount("acc-1"), sampleArticles);
    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.search.byAccountAndQuery("acc-1", "hello"), sampleArticles);
    queryClient.setQueryData(
      queryKeys.search.byAccountAndQuery("acc-1", "hello", { kind: "folder", id: "folder-1", mode: "unread" }),
      sampleArticles,
    );
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const onAccountDeleted = vi.fn();
    useUiStore.setState({
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "article-1",
      contentMode: "reader",
      recentlyReadIds: new Set(["article-1"]),
      retainedArticleIds: new Set(["article-1"]),
    });
    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-1" },
      loaded: true,
    });

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient,
        t,
        onAccountDeleted,
      }),
    );

    act(() => {
      result.current.handleRequestDelete();
    });

    expect(useUiStore.getState().confirmDialog).toEqual(
      expect.objectContaining({
        message: expect.stringMatching(
          /Remove "Local" from this app\?.+unsynced changes.+subscriptions, and synced state on the server will not change/,
        ),
        actionAccessibleLabel: 'Delete account "Local". This cannot be undone.',
        variant: "destructive",
      }),
    );

    await act(async () => {
      await useUiStore.getState().confirmDialog.onConfirm?.();
    });

    expect(deleteAccountMock).toHaveBeenCalledWith("acc-1");
    expect(onAccountDeleted).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().selectedAccountId).toBe("acc-2");
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expect(useUiStore.getState().recentlyReadIds).toEqual(new Set());
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());
    expect(queryClient.getQueryData(queryKeys.articles.byFeed("feed-1", "unread"))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toBeUndefined();
    expect(
      queryClient.getQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread")),
    ).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "hello"))).toBeUndefined();
    expect(
      queryClient.getQueryData(
        queryKeys.search.byAccountAndQuery("acc-1", "hello", { kind: "folder", id: "folder-1", mode: "unread" }),
      ),
    ).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.articles.byFeed("feed-2", "unread"))).toEqual(sampleArticles);
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-2", "unread"))).toEqual(sampleArticles);
    expect(usePreferencesStore.getState().prefs.selected_account_id).toBe("acc-2");
    expect(setPreferenceMock).toHaveBeenCalledWith("selected_account_id", "acc-2");
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.accounts.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.feeds.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.articles.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.accountArticles.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.folderArticles.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.tagArticleCounts.root,
    });
  });

  it("surfaces selected account preference save failures after account delete", async () => {
    deleteAccountMock.mockResolvedValue(Result.succeed(null));
    setPreferenceMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "disk full" }));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, sampleAccounts);
    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-1" },
      loaded: true,
    });

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: sampleAccounts[0],
        queryClient,
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    act(() => {
      result.current.handleRequestDelete();
    });
    await act(async () => {
      await useUiStore.getState().confirmDialog.onConfirm?.();
    });

    expect(usePreferencesStore.getState().prefs.selected_account_id).toBe("acc-2");
    expect(setPreferenceMock).toHaveBeenCalledWith("selected_account_id", "acc-2");
    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Failed to save setting: disk full");
    });
  });

  it("invalidates local sync import caches for feeds, articles, tags, and mute keywords", async () => {
    const queryClient = createTestQueryClient();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    importLocalAccountSyncOperationsMock.mockResolvedValue(
      Result.succeed({
        loaded_operations: 4,
        foreign_operations_skipped: 0,
        applied_operations: 4,
        rejected_operations: 0,
        rejected_files: 0,
        conflicted_candidates: 0,
        applied: true,
        folders_upserted: 1,
        feeds_upserted: 1,
        article_states_applied: 1,
        tags_upserted: 1,
        tags_removed: 0,
        article_tags_added: 1,
        article_tags_removed: 0,
        mute_keywords_upserted: 1,
        mute_keywords_removed: 0,
        unmatched_article_keys: 0,
        skipped_removed_tags: 0,
        conflict_count: 0,
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient,
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });
    await act(async () => {
      await result.current.handleImportLocalSyncOperations();
    });

    expect(importLocalAccountSyncOperationsMock).toHaveBeenCalledWith("acc-1");
    for (const queryKey of [
      queryKeys.feeds.root,
      queryKeys.folders.root,
      queryKeys.articles.root,
      queryKeys.accountArticles.root,
      queryKeys.folderArticles.root,
      queryKeys.starredArticles.root,
      queryKeys.recentArticles.root,
      queryKeys.feedArticleSummaries.root,
      TAGS_QUERY_KEY,
      ARTICLE_TAGS_QUERY_KEY,
      queryKeys.articlesByTag.root,
      queryKeys.tagArticleCounts.root,
      MUTE_KEYWORD_QUERY_KEY,
    ]) {
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey });
    }
  });

  it("shows the paused local sync import as a warning toast", async () => {
    const queryClient = createTestQueryClient();
    importLocalAccountSyncOperationsMock.mockResolvedValue(
      Result.succeed({
        loaded_operations: 4,
        foreign_operations_skipped: 0,
        applied_operations: 0,
        rejected_operations: 2,
        rejected_files: 1,
        conflicted_candidates: 1,
        applied: false,
        folders_upserted: 0,
        feeds_upserted: 0,
        article_states_applied: 0,
        tags_upserted: 0,
        tags_removed: 0,
        article_tags_added: 0,
        article_tags_removed: 0,
        mute_keywords_upserted: 0,
        mute_keywords_removed: 0,
        unmatched_article_keys: 0,
        skipped_removed_tags: 0,
        conflict_count: 1,
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient,
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleImportLocalSyncOperations();
    });

    expect(useUiStore.getState().toastMessage).toEqual({
      message: t("account.local_sync_import_blocked", { rejected: 1, conflicted: 1 }),
      severity: "warning",
    });
  });

  it("populates the local sync enabled toggle from loaded settings, defaulting to true when unset", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: false,
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });
    expect(result.current.localSyncEnabled).toBe(false);
  });

  it("defaults the local sync enabled toggle to true when settings are unset", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(getLocalAccountSyncSettingsMock).toHaveBeenCalled();
    });
    expect(result.current.localSyncEnabled).toBe(true);
  });

  it("saves the toggled enabled value instead of a hardcoded true", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setLocalAccountSyncSettingsMock.mockImplementation((accountId: string, syncFolderPath: string, enabled: boolean) =>
      Promise.resolve(
        Result.succeed({
          account_id: accountId,
          sync_folder_path: syncFolderPath,
          sync_account_id: "sync-account-1",
          device_id: "device-1",
          enabled,
        }),
      ),
    );

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    await waitFor(() => {
      expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
    });
    await waitFor(() => {
      expect(result.current.localSyncEnabled).toBe(false);
    });
    // localSyncEnabled is set optimistically before the persist starts, so waiting on it
    // alone can pass while the toggle's own savingLocalSyncSettings is still true.
    // handleSaveLocalSyncFolder returns early on that flag, so wait for it to clear.
    await waitFor(() => {
      expect(result.current.savingLocalSyncSettings).toBe(false);
    });

    setLocalAccountSyncSettingsMock.mockClear();
    await act(async () => {
      await result.current.handleSaveLocalSyncFolder();
    });

    expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
  });

  it("toggling with a saved folder path persists immediately and shows the saved toast", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: false,
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    expect(result.current.localSyncEnabled).toBe(false);
    await waitFor(() => {
      expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
    });
    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Automatic sync disabled");
    });
  });

  it("keeps the toggled value and shows an error toast when saving the toggle fails", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setLocalAccountSyncSettingsMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "disk full" }));

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    // Optimistic value is retained (not rolled back) on persist failure,
    // matching handleSaveLocalSyncFolder's existing failure behavior.
    expect(result.current.localSyncEnabled).toBe(false);
    await waitFor(() => {
      expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
    });
    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Failed to save local sync folder: disk full");
    });
    expect(result.current.localSyncEnabled).toBe(false);
    await waitFor(() => {
      expect(result.current.savingLocalSyncSettings).toBe(false);
    });
  });

  it("toggling without a saved folder path only updates local state without persisting", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() =>
      useAccountDetailDangerZone({
        account: { ...sampleAccounts[0], kind: "Local" },
        queryClient: createTestQueryClient(),
        t,
        onAccountDeleted: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(getLocalAccountSyncSettingsMock).toHaveBeenCalled();
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    expect(result.current.localSyncEnabled).toBe(false);
    expect(setLocalAccountSyncSettingsMock).not.toHaveBeenCalled();
  });
});
