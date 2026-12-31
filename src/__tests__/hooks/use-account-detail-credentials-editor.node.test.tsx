import "@testing-library/jest-dom/vitest";
import { Result } from "@praha/byethrow";
import { act, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { suppressConsoleWarn } from "@tests/helpers/console-spies";
import { createQueryWrapper, createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { resetTauriRuntimeFlags, setTauriRuntimeMissing, setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import type { RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import { accountDetailCredentialsEditorReducer } from "@/components/settings/hooks/account-detail/account-detail-credentials-editor-reducer";
import {
  createInitialAccountDetailCredentialsEditorState,
  resolveCredentialChangedFields,
} from "@/components/settings/hooks/account-detail/account-detail-credentials-editor-state";
import { useAccountDetailCredentialsEditor } from "@/components/settings/hooks/account-detail/use-account-detail-credentials-editor";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

const {
  copyToClipboardMock,
  getAccountCloudflareAccessMock,
  recordNotificationHistoryEntryMock,
  testAccountConnectionMock,
  updateAccountCredentialsMock,
} = vi.hoisted(() => ({
  copyToClipboardMock: vi.fn(),
  getAccountCloudflareAccessMock: vi.fn(),
  recordNotificationHistoryEntryMock: vi.fn(),
  testAccountConnectionMock: vi.fn(),
  updateAccountCredentialsMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  copyToClipboard: copyToClipboardMock,
  getAccountCloudflareAccess: getAccountCloudflareAccessMock,
  recordNotificationHistoryEntry: recordNotificationHistoryEntryMock,
  testAccountConnection: testAccountConnectionMock,
  updateAccountCredentials: updateAccountCredentialsMock,
}));

const getLocalMcpAccessMock = vi.hoisted(() => vi.fn());

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({
  getLocalMcpAccess: getLocalMcpAccessMock,
}));

setupBrowserTestDom();

describe("useAccountDetailCredentialsEditor", () => {
  const t = i18n.getFixedT("en", "settings");

  beforeEach(() => {
    setTauriRuntimeMissing();
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
    copyToClipboardMock.mockReset();
    getAccountCloudflareAccessMock.mockReset();
    getAccountCloudflareAccessMock.mockResolvedValue(Result.succeed({ status: "loaded", client_id: null }));
    testAccountConnectionMock.mockReset();
    updateAccountCredentialsMock.mockReset();
    testAccountConnectionMock.mockImplementation((accountId: string) =>
      Result.succeed({
        ...sampleAccounts[1],
        id: accountId,
        connection_verification_status: "verified",
        connection_verified_at: "2026-04-19T05:32:00Z",
        connection_verification_error: null,
      }),
    );
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
    document.body.replaceChildren();
    resetTauriRuntimeFlags();
  });

  it("checks the saved connection without writing or discarding credential drafts", async () => {
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    act(() => result.current.setCredUsername("draft-user"));
    await act(async () => {
      await result.current.handleTestConnection();
    });
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(testAccountConnectionMock).toHaveBeenCalledWith(account.id);
    expect(result.current.credUsername).toBe("draft-user");
    expect(result.current.dirtyState.dirty).toBe(true);
  });

  it.each([
    ["fresh_rss_api_probe_html_response", "New wording", false, "account.connection_failed"],
    ["fresh_rss_api_probe_html_response", "New wording", true, "account.saved_connection_unconfirmed"],
    [
      "fresh_rss_api_probe_auth_rejected",
      "Auth error: tag-list HTTP 403 Forbidden",
      false,
      "account.connection_failed",
    ],
    [undefined, "Auth error: tag-list returned an HTML page", false, "account.connection_failed"],
  ] as const)("shows the probe failure %s without changing the save result", async (kind, message, save, titleKey) => {
    const account = sampleAccounts[1];
    const failure = parseAppErrorOrNull({ type: "UserVisible", kind, message });
    if (failure === null) throw new Error("expected the probe error to parse");
    const detail = kind === "fresh_rss_api_probe_html_response" ? i18n.t("errors.api_html_auth") : message;
    testAccountConnectionMock.mockResolvedValueOnce(Result.fail(failure));
    updateAccountCredentialsMock.mockResolvedValueOnce(Result.succeed({ ...account, username: "reader" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    if (save) {
      act(() => result.current.setCredUsername("reader"));
    }
    await act(async () => {
      const verified = await (save
        ? result.current.handleSaveAndTestConnection()
        : result.current.handleTestConnection());
      expect(verified).toBe(false);
    });

    expect(testAccountConnectionMock).toHaveBeenCalledOnce();
    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(save ? 1 : 0);
    expect(useUiStore.getState().toastMessage).toMatchObject({
      message: t(titleKey, { message: detail }),
      severity: save ? "warning" : "error",
    });
    expect(result.current.connectionTestSucceeded).toBe(false);
  });

  it("waits for an explicit connection after an authorization-required lease and does not retry a denial", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    const denied = { type: "UserVisible" as const, message: "Credential access needs attention" };
    getAccountCloudflareAccessMock.mockResolvedValue(Result.succeed({ status: "authorization_required" }));
    testAccountConnectionMock.mockResolvedValueOnce(Result.fail(denied));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("authorization_required"));
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(1);
    expect(getAccountCloudflareAccessMock).toHaveBeenCalledTimes(1);
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "dummy-restored-id" }),
    );
    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(2);
    expect(result.current.cloudflareAccessClientId).toBe("dummy-restored-id");
    expect(result.current.cloudflareAccessSecret).toBe("");
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
  });

  it("keeps origin changes available and sends no Access operation while authorization is required", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(Result.succeed({ status: "authorization_required" }));
    updateAccountCredentialsMock.mockResolvedValue(
      Result.succeed({ ...account, server_url: "https://different.example.com" }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("authorization_required"));

    act(() => {
      result.current.setCredServerUrl("https://different.example.com");
    });
    await act(async () => {
      await result.current.commitCredentials();
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      "https://different.example.com",
      account.username,
      undefined,
    );
    expect(useUiStore.getState().toastMessage?.message).not.toBe(
      t("account.cloudflare_access_metadata_required_for_origin_change"),
    );
  });

  it.each(["server_url", "username"] as const)("refreshes mounted MCP access after changing %s", async (field) => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    const { wrapper, queryClient } = createQueryWrapper();
    const next = field === "server_url" ? "https://reader2.example.com" : "reader2";
    getLocalMcpAccessMock.mockReset();
    getLocalMcpAccessMock.mockResolvedValueOnce(Result.succeed({ status: "enabled", command: null }));
    getLocalMcpAccessMock.mockResolvedValueOnce(Result.succeed({ status: "blocked", command: null }));
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, [field]: next }));
    const { result, unmount } = renderHook(
      () => ({
        credentials: useAccountDetailCredentialsEditor({ account, queryClient, t }),
        mcp: useLocalMcpAccess(account.id),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.mcp.status).toBe("enabled"));

    act(() => {
      if (field === "server_url") result.current.credentials.setCredServerUrl(next);
      else result.current.credentials.setCredUsername(next);
    });
    await act(async () => {
      await result.current.credentials.commitCredentials();
    });
    await waitFor(() => expect(result.current.mcp.status).toBe("blocked"));
    expect(getLocalMcpAccessMock.mock.calls).toEqual([[account.id], [account.id]]);
    unmount();
    queryClient.clear();
  });

  it("sends the replace payload from authorization-required without loading the old value", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(Result.succeed({ status: "authorization_required" }));
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("authorization_required"));

    act(() => {
      result.current.setCloudflareAccessRecoveryAction("replace");
    });
    act(() => {
      result.current.setCloudflareAccessClientId("new-client-id");
      result.current.setCloudflareAccessSecret("new-client-secret");
    });
    await act(async () => {
      await result.current.commitCredentials();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      {
        action: "replace",
        clientId: "new-client-id",
        clientSecret: "new-client-secret",
      },
    );
    expect(getAccountCloudflareAccessMock).toHaveBeenCalledTimes(1);
  });

  it("sends the remove payload from authorization-required", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(Result.succeed({ status: "authorization_required" }));
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("authorization_required"));

    act(() => {
      result.current.setCloudflareAccessRecoveryAction("remove");
    });
    await act(async () => {
      await result.current.commitCredentials();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      {
        action: "remove",
      },
    );
  });

  it("focuses and selects the first available credential input", () => {
    const account = sampleAccounts[1];
    const serverUrlInput = document.createElement("input");
    const usernameInput = document.createElement("input");
    serverUrlInput.value = "https://reader.example.com";
    usernameInput.value = "alice";
    document.body.append(serverUrlInput, usernameInput);

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    setInputRef(result.current.serverUrlInputRef, serverUrlInput);
    setInputRef(result.current.usernameInputRef, usernameInput);

    act(() => {
      result.current.focusCredentialsEditor();
    });

    expect(serverUrlInput).toHaveFocus();
    expect(serverUrlInput.selectionStart).toBe(0);
    expect(serverUrlInput.selectionEnd).toBe(serverUrlInput.value.length);
    expect(usernameInput).not.toHaveFocus();
  });

  it("falls back to the username input when the server URL input is unavailable", () => {
    const account = sampleAccounts[1];
    const usernameInput = document.createElement("input");
    usernameInput.value = "alice";
    document.body.append(usernameInput);

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    setInputRef(result.current.usernameInputRef, usernameInput);

    act(() => {
      result.current.focusCredentialsEditor();
    });

    expect(usernameInput).toHaveFocus();
    expect(usernameInput.selectionStart).toBe(0);
    expect(usernameInput.selectionEnd).toBe(usernameInput.value.length);
  });

  it("saves a dirty draft and verifies exactly once from the explicit action", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValue(
      Result.succeed({
        ...account,
        server_url: "https://reader.example.com",
        username: "alice",
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredServerUrl("  https://reader.example.com  ");
      result.current.setCredUsername("  alice  ");
    });

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      "acc-2",
      "https://reader.example.com",
      "alice",
      undefined,
    );
    expect(testAccountConnectionMock).toHaveBeenCalledWith("acc-2");
    expect(result.current.dirtyState.dirty).toBe(false);
    expect(result.current.connectionTestSucceeded).toBe(true);
  });

  it("shows connection success only for the current clean credential draft", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    const verification = createDeferred<ReturnType<typeof testAccountConnectionMock>>();
    testAccountConnectionMock.mockReturnValueOnce(verification.promise);
    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountDetailCredentialsEditor({
          account: selectedAccount,
          queryClient,
          t,
        }),
      { initialProps: { selectedAccount: account } },
    );

    let connectionTest: Promise<unknown> = Promise.resolve();
    act(() => {
      connectionTest = result.current.handleSaveAndTestConnection();
    });
    await waitFor(() => expect(testAccountConnectionMock).toHaveBeenCalledOnce());

    expect(result.current.testingConnection).toBe(true);
    expect(result.current.connectionTestSucceeded).toBe(false);

    await act(async () => {
      verification.resolve(
        Result.succeed({
          ...account,
          connection_verification_status: "verified",
          connection_verified_at: "2026-04-19T05:32:00Z",
          connection_verification_error: null,
        }),
      );
      await connectionTest;
    });

    expect(result.current.testingConnection).toBe(false);
    expect(result.current.dirtyState.dirty).toBe(false);
    expect(result.current.connectionTestSucceeded).toBe(true);

    rerender({ selectedAccount: { ...account, id: "acc-next" } });
    expect(result.current.connectionTestSucceeded).toBe(false);
    rerender({ selectedAccount: account });
    expect(result.current.connectionTestSucceeded).toBe(false);

    act(() => {
      result.current.setCredUsername("edited-user");
    });

    expect(result.current.dirtyState.dirty).toBe(true);
    expect(result.current.connectionTestSucceeded).toBe(false);
  });

  it("loads only the saved Access Client ID and keeps a blank Secret unchanged", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "saved-client-id" }),
    );
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, username: "reader" }));

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.cloudflareAccessStatus).toBe("ready");
      expect(result.current.cloudflareAccessEnabled).toBe(true);
      expect(result.current.cloudflareAccessClientId).toBe("saved-client-id");
      expect(result.current.cloudflareAccessSecret).toBe("");
    });

    act(() => {
      result.current.setCredUsername("reader");
    });
    await act(async () => {
      await result.current.commitCredentials();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(account.id, account.server_url, "reader", undefined);
    expect(result.current.cloudflareAccessSecret).toBe("");
  });

  it("enters, reveals, cancels, and saves a new Secret without reading the saved Secret back", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "saved-client-id" }),
    );
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    expect(result.current.cloudflareAccessHasSavedSecret).toBe(true);
    expect(result.current.cloudflareAccessSecret).toBe("");
    act(() => {
      result.current.setCloudflareAccessSecretEditing(true);
      result.current.setCloudflareAccessSecretVisible(true);
      result.current.setCloudflareAccessSecret("replacement-dummy-secret");
    });
    expect(result.current.cloudflareAccessSecret).toBe("replacement-dummy-secret");
    expect(result.current.cloudflareAccessSecretVisible).toBe(true);

    act(() => result.current.setCloudflareAccessSecretEditing(false));
    expect(result.current.cloudflareAccessSecret).toBe("");
    expect(result.current.cloudflareAccessSecretEditing).toBe(false);
    expect(result.current.cloudflareAccessSecretVisible).toBe(false);
    expect(getAccountCloudflareAccessMock).toHaveBeenCalledTimes(1);

    act(() => result.current.setCloudflareAccessSecretEditing(true));
    await act(async () => {
      await result.current.commitCredentials();
    });
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(result.current.cloudflareAccessSecretEditing).toBe(false);

    act(() => {
      result.current.setCloudflareAccessSecretEditing(true);
      result.current.setCloudflareAccessSecret("replacement-dummy-secret");
    });
    await act(async () => {
      await result.current.commitCredentials();
    });

    expect(updateAccountCredentialsMock).toHaveBeenLastCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      {
        action: "replace",
        clientId: "saved-client-id",
        clientSecret: "replacement-dummy-secret",
      },
    );
    expect(result.current.cloudflareAccessSecret).toBe("");
    expect(result.current.cloudflareAccessSecretEditing).toBe(false);
    expect(getAccountCloudflareAccessMock).toHaveBeenCalledTimes(1);
  });

  it.each(["username", "password", "server URL"])(
    "keeps saved Access when %s changes before metadata resolves",
    async (field) => {
      setTauriRuntimePresent();
      const account = sampleAccounts[1];
      const metadata = createDeferred<Result.Result<{ status: "loaded"; client_id: string }, never>>();
      getAccountCloudflareAccessMock.mockReturnValue(metadata.promise);
      updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
      const { result } = renderHook(() =>
        useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
      );

      act(() => {
        if (field === "username") result.current.setCredUsername("reader");
        if (field === "password") result.current.setCredPassword("dummy-password");
        if (field === "server URL") result.current.setCredServerUrl(`${account.server_url}/changed-path`);
      });
      await act(async () => metadata.resolve(Result.succeed({ status: "loaded", client_id: "saved-dummy-id" })));
      await act(async () => {
        await result.current.commitCredentials();
      });

      expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
        account.id,
        field === "server URL" ? `${account.server_url}/changed-path` : account.server_url,
        field === "username" ? "reader" : account.username,
        field === "password" ? "dummy-password" : undefined,
      );
      expect(result.current.cloudflareAccessEnabled).toBe(true);
      expect(result.current.cloudflareAccessClientId).toBe("saved-dummy-id");
      expect(result.current.cloudflareAccessSecret).toBe("");
    },
  );

  it("does not remove Access after password focus while metadata is pending", async () => {
    setTauriRuntimePresent();
    const metadata = createDeferred<Result.Result<{ status: "loaded"; client_id: string }, never>>();
    getAccountCloudflareAccessMock.mockReturnValue(metadata.promise);
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(sampleAccounts[1]));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account: sampleAccounts[1], queryClient: createTestQueryClient(), t }),
    );
    act(() => result.current.onPasswordFocus());
    await act(async () => metadata.resolve(Result.succeed({ status: "loaded", client_id: "saved-dummy-id" })));
    await act(async () => {
      await result.current.commitCredentials();
    });
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(result.current.cloudflareAccessEnabled).toBe(true);
    expect(result.current.dirtyState.dirty).toBe(false);
  });

  it("restores the saved password mask on blur without saving or testing", () => {
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    act(() => result.current.onPasswordFocus());
    expect(result.current.passwordDisplayValue).toBe("");
    act(() => result.current.onPasswordBlur());

    expect(result.current.passwordDisplayValue).toBe("••••••••");
    expect(result.current.dirtyState.dirty).toBe(false);
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
  });

  it("preserves explicit Access replacement edits made before metadata resolves", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    const metadata = createDeferred<Result.Result<{ status: "loaded"; client_id: string }, never>>();
    getAccountCloudflareAccessMock.mockReturnValue(metadata.promise);
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    act(() => {
      result.current.setCloudflareAccessEnabled(true);
      result.current.setCloudflareAccessClientId("new-dummy-id");
      result.current.setCloudflareAccessSecret("new-dummy-secret");
    });
    await act(async () => metadata.resolve(Result.succeed({ status: "loaded", client_id: "saved-dummy-id" })));
    expect(result.current.cloudflareAccessClientId).toBe("new-dummy-id");
    expect(result.current.cloudflareAccessSecret).toBe("new-dummy-secret");
    await act(async () => {
      await result.current.commitCredentials();
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      { action: "replace", clientId: "new-dummy-id", clientSecret: "new-dummy-secret" },
    );
  });

  it("preserves explicit removal selected while metadata is pending", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    const metadata = createDeferred<Result.Result<{ status: "loaded"; client_id: string }, never>>();
    getAccountCloudflareAccessMock.mockReturnValue(metadata.promise);
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    act(() => result.current.setCloudflareAccessEnabled(false));
    await act(async () => metadata.resolve(Result.succeed({ status: "loaded", client_id: "saved-dummy-id" })));
    await act(async () => {
      await result.current.commitCredentials();
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      { action: "remove" },
    );
  });

  it("requires Secret reentry after an origin edit made before metadata resolves", async () => {
    setTauriRuntimePresent();
    const metadata = createDeferred<Result.Result<{ status: "loaded"; client_id: string }, never>>();
    getAccountCloudflareAccessMock.mockReturnValue(metadata.promise);
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account: sampleAccounts[1], queryClient: createTestQueryClient(), t }),
    );
    act(() => result.current.setCredServerUrl("https://different.example.com"));
    await act(async () => metadata.resolve(Result.succeed({ status: "loaded", client_id: "saved-dummy-id" })));
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });
    expect(result.current.cloudflareAccessEnabled).toBe(true);
    expect(result.current.cloudflareAccessValidationError).toBe("client_secret_required");
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
  });

  it.each(["replace", "remove"] satisfies Array<"replace" | "remove">)(
    "ignores metadata read before a newer Access %s save completed",
    async (action) => {
      setTauriRuntimePresent();
      const account = sampleAccounts[1];
      const queryClient = createTestQueryClient();
      const metadata = createDeferred<Result.Result<{ status: "loaded"; client_id: string }, never>>();
      const save = createDeferred<Result.Result<typeof account, never>>();
      getAccountCloudflareAccessMock.mockResolvedValueOnce(
        Result.succeed({ status: "loaded", client_id: "old-dummy-id" }),
      );
      updateAccountCredentialsMock.mockReturnValueOnce(save.promise).mockResolvedValue(Result.succeed(account));
      const { result, rerender } = renderHook(
        ({ account }) => useAccountDetailCredentialsEditor({ account, queryClient, t }),
        { initialProps: { account } },
      );
      await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
      act(() => {
        if (action === "replace") {
          result.current.setCloudflareAccessClientId("new-dummy-id");
          result.current.setCloudflareAccessSecret("new-dummy-secret");
        } else {
          result.current.setCloudflareAccessEnabled(false);
        }
      });
      let pendingSave: Promise<boolean> = Promise.resolve(false);
      act(() => {
        pendingSave = result.current.commitCredentials();
      });
      getAccountCloudflareAccessMock.mockReturnValueOnce(metadata.promise);
      rerender({ account: { ...account, server_url: `${account.server_url}/new-path` } });
      await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("loading"));
      await act(async () => {
        save.resolve(Result.succeed(account));
        expect(await pendingSave).toBe(true);
      });
      await act(async () => metadata.resolve(Result.succeed({ status: "loaded", client_id: "old-dummy-id" })));
      expect(result.current.cloudflareAccessStatus).toBe("ready");
      expect(result.current.cloudflareAccessEnabled).toBe(action === "replace");
      expect(result.current.cloudflareAccessClientId).toBe(action === "replace" ? "new-dummy-id" : "");
      expect(result.current.cloudflareAccessSecret).toBe("");
      act(() => result.current.setCredUsername("reader"));
      await act(async () => {
        await result.current.commitCredentials();
      });
      expect(updateAccountCredentialsMock).toHaveBeenLastCalledWith(
        account.id,
        `${account.server_url}/new-path`,
        "reader",
        undefined,
      );
    },
  );

  it("requires a replacement Secret for ID or origin changes and sends the full replacement", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "saved-client-id" }),
    );
    updateAccountCredentialsMock.mockResolvedValue(
      Result.succeed({ ...account, server_url: "https://other.example.com" }),
    );

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCloudflareAccessClientId("new-client-id");
    });
    expect(result.current.cloudflareAccessValidationError).toBe("client_secret_required");
    let saved = true;
    await act(async () => {
      saved = await result.current.commitCredentials();
    });
    expect(saved).toBe(false);
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();

    act(() => {
      result.current.setCloudflareAccessSecret("dummy-access-secret");
      result.current.setCredServerUrl("https://other.example.com");
    });
    expect(result.current.cloudflareAccessValidationError).toBeNull();
    await act(async () => {
      saved = await result.current.commitCredentials();
    });

    expect(saved).toBe(true);
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      "https://other.example.com",
      account.username,
      undefined,
      {
        action: "replace",
        clientId: "new-client-id",
        clientSecret: "dummy-access-secret",
      },
    );
    expect(result.current.cloudflareAccessSecret).toBe("");
  });

  it("removes saved Access only after the switch is explicitly turned off", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "saved-client-id" }),
    );
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessEnabled).toBe(true));

    act(() => {
      result.current.setCloudflareAccessEnabled(false);
    });
    await act(async () => {
      await result.current.commitCredentials();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      {
        action: "remove",
      },
    );
    expect(result.current.cloudflareAccessEnabled).toBe(false);
  });

  it("surfaces Access metadata read errors and preserves Access on unrelated credential saves", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "keyring unavailable" }),
    );
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, username: "reader" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("error"));
    act(() => {
      result.current.setCredUsername("reader");
    });
    await act(async () => {
      await result.current.commitCredentials();
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(account.id, account.server_url, "reader", undefined);
    updateAccountCredentialsMock.mockClear();

    act(() => {
      result.current.setCredServerUrl("https://different.example.com");
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.commitCredentials();
    });
    expect(saved).toBe(false);
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(useUiStore.getState().toastMessage?.message).toBe(
      t("account.cloudflare_access_metadata_required_for_origin_change"),
    );
    expect(result.current.cloudflareAccessStatus).toBe("error");
  });

  it("requires both new Access credentials to recover unreadable metadata and retains drafts on save failure", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "invalid bundle" }));
    updateAccountCredentialsMock.mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "keyring unavailable" }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("error"));

    act(() => {
      result.current.setCloudflareAccessRecoveryAction("replace");
      result.current.setCloudflareAccessClientId("replacement-client");
    });
    expect(result.current.dirtyState.dirty).toBe(true);
    expect(result.current.cloudflareAccessValidationError).toBe("client_secret_required");
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();

    act(() => {
      result.current.setCloudflareAccessSecret("dummy-recovery-secret");
      result.current.setCredServerUrl("https://new.example.com");
    });
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      "https://new.example.com",
      account.username,
      undefined,
      {
        action: "replace",
        clientId: "replacement-client",
        clientSecret: "dummy-recovery-secret",
      },
    );
    expect(result.current.cloudflareAccessStatus).toBe("error");
    expect(result.current.cloudflareAccessRecoveryAction).toBe("replace");
    expect(result.current.cloudflareAccessClientId).toBe("replacement-client");
    expect(result.current.cloudflareAccessSecret).toBe("dummy-recovery-secret");
    expect(result.current.dirtyState.dirty).toBe(true);

    updateAccountCredentialsMock.mockResolvedValue(
      Result.succeed({ ...account, server_url: "https://new.example.com" }),
    );
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(true);
    });
    expect(result.current.cloudflareAccessStatus).toBe("ready");
    expect(result.current.cloudflareAccessRecoveryAction).toBeNull();
    expect(result.current.cloudflareAccessEnabled).toBe(true);
    expect(result.current.cloudflareAccessSecret).toBe("");
  });

  it("removes unreadable Access only after a deliberate selection and retains that selection on failure", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockRejectedValue(new Error("invalid bundle"));
    updateAccountCredentialsMock.mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "keyring unavailable" }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("error"));
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(true);
    });
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(result.current.cloudflareAccessStatus).toBe("error");
    act(() => result.current.setCloudflareAccessRecoveryAction("remove"));
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      { action: "remove" },
    );
    expect(result.current.cloudflareAccessStatus).toBe("error");
    expect(result.current.cloudflareAccessRecoveryAction).toBe("remove");
    expect(result.current.dirtyState.dirty).toBe(true);

    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(true);
    });
    expect(result.current.cloudflareAccessStatus).toBe("ready");
    expect(result.current.cloudflareAccessEnabled).toBe(false);
    expect(result.current.dirtyState.dirty).toBe(false);
  });

  it("reads Access metadata in the installed built-in browser mock runtime", async () => {
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;
    window.__TAURI_INTERNALS__ = { invoke: vi.fn() };
    getAccountCloudflareAccessMock.mockResolvedValue(Result.succeed({ status: "loaded", client_id: "preview-client" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account: sampleAccounts[1], queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
    expect(result.current.cloudflareAccessClientId).toBe("preview-client");
  });

  it("guards Access metadata when mock flags exist without an installed IPC runtime", async () => {
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account: sampleAccounts[1], queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("unavailable"));
    expect(getAccountCloudflareAccessMock).not.toHaveBeenCalled();
  });

  it("ignores metadata reads when Tauri is unavailable in browser preview", async () => {
    setTauriRuntimeMissing();
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account: sampleAccounts[1],
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("unavailable"));
    expect(getAccountCloudflareAccessMock).not.toHaveBeenCalled();
  });

  it.each(["ready", "error"] as const)(
    "does not let a stale Access save clear a newer local Secret draft from metadata state %s",
    async (metadataStatus) => {
      setTauriRuntimePresent();
      const account = sampleAccounts[1];
      getAccountCloudflareAccessMock.mockResolvedValue(
        metadataStatus === "ready"
          ? Result.succeed({ status: "loaded", client_id: "saved-client-id" })
          : Result.fail({ type: "UserVisible", message: "invalid bundle" }),
      );
      const staleSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
      updateAccountCredentialsMock.mockReturnValue(staleSave.promise);
      const { result } = renderHook(() =>
        useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
      );
      await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe(metadataStatus));

      act(() => {
        if (metadataStatus === "error") {
          result.current.setCloudflareAccessRecoveryAction("replace");
          result.current.setCloudflareAccessClientId("replacement-client");
        }
        result.current.setCloudflareAccessSecret("first-dummy-secret");
      });
      const pendingSave = result.current.commitCredentials();
      await waitFor(() =>
        expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
          account.id,
          account.server_url,
          account.username,
          undefined,
          expect.objectContaining({ action: "replace", clientSecret: "first-dummy-secret" }),
        ),
      );

      act(() => {
        result.current.setCloudflareAccessSecret("newer-dummy-secret");
      });
      staleSave.resolve(Result.succeed(account));
      await act(async () => {
        await pendingSave;
      });

      expect(result.current.cloudflareAccessSecret).toBe("newer-dummy-secret");
    },
  );

  it("returns the shared dirty-state shape for credential drafts", () => {
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    expect(result.current.dirtyState).toEqual({
      owner: "account",
      dirty: false,
      pending: false,
      blockingReason: null,
    });

    act(() => {
      result.current.setCredUsername("alice");
    });

    expect(result.current.dirtyState).toEqual({
      owner: "account",
      dirty: true,
      pending: false,
      blockingReason: "account-credentials-dirty",
    });
  });

  it("trims the copied server URL and skips whitespace-only drafts", async () => {
    const account = {
      ...sampleAccounts[1],
      server_url: "  https://freshrss.example.com/api  ",
    };
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    await act(async () => {
      await result.current.handleCopyServerUrl();
    });

    expect(copyToClipboardMock).toHaveBeenCalledWith("https://freshrss.example.com/api");

    act(() => {
      result.current.setCredServerUrl("  https://draft.example.com/api  ");
    });
    await act(async () => {
      await result.current.handleCopyServerUrl();
    });

    expect(copyToClipboardMock).toHaveBeenLastCalledWith("https://draft.example.com/api");

    act(() => {
      result.current.setCredServerUrl("   ");
    });
    await act(async () => {
      await result.current.handleCopyServerUrl();
    });

    expect(copyToClipboardMock).toHaveBeenCalledTimes(2);
  });

  it("blocks credential save and connection test when the server URL is invalid", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredServerUrl("not a url");
      result.current.setCredUsername("alice");
    });

    let saved = true;
    await act(async () => {
      saved = await result.current.commitCredentials();
    });

    expect(saved).toBe(false);
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(testAccountConnectionMock).not.toHaveBeenCalled();
  });

  it.each([
    { field: "username", value: "", toastKey: "account.error_username_required" },
    { field: "username", value: "   ", toastKey: "account.error_username_required" },
    { field: "server URL", value: "", toastKey: "account.error_server_url_required" },
    { field: "server URL", value: "   ", toastKey: "account.error_server_url_required" },
  ] as const)(
    "keeps credential edits and skips save and test when $field is blank",
    async ({ field, value, toastKey }) => {
      setTauriRuntimePresent();
      const account = sampleAccounts[1];
      updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
      testAccountConnectionMock.mockResolvedValue(Result.succeed(account));
      const { result } = renderHook(() =>
        useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
      );

      await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

      act(() => {
        if (field === "username") result.current.setCredUsername(value);
        if (field === "server URL") result.current.setCredServerUrl(value);
        result.current.setCredPassword("changed-dummy-password");
      });

      await act(async () => {
        await result.current.handleSaveAndTestConnection();
      });

      expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
      expect(testAccountConnectionMock).not.toHaveBeenCalled();
      expect(result.current.credUsername).toBe(field === "username" ? value : null);
      expect(result.current.credServerUrl).toBe(field === "server URL" ? value : null);
      expect(result.current.credPassword).toBe("changed-dummy-password");
      expect(result.current.dirtyState.dirty).toBe(true);
      expect(useUiStore.getState().toastMessage?.message).toBe(t(toastKey));
    },
  );

  it("surfaces rejected credential saves, keeps drafts, and allows retry", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockRejectedValueOnce(new Error("keychain unavailable")).mockResolvedValueOnce(
      Result.succeed({
        ...account,
        server_url: "https://reader.example.com",
        username: "alice",
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredServerUrl("https://reader.example.com");
      result.current.setCredUsername("alice");
    });

    let firstSaved = true;
    await act(async () => {
      firstSaved = await result.current.commitCredentials();
    });

    expect(firstSaved).toBe(false);
    expect(useUiStore.getState().toastMessage?.message).toBe("Couldn’t save credentials: keychain unavailable");
    expect(result.current.credServerUrl).toBe("https://reader.example.com");
    expect(result.current.credUsername).toBe("alice");

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(2);
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the password draft and cached account unchanged when keyring update fails", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    updateAccountCredentialsMock.mockRejectedValue(new Error("keychain unavailable"));

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.setCredPassword("new-secret");
    });

    let saved = true;
    await act(async () => {
      saved = await result.current.commitCredentials();
    });

    expect(saved).toBe(false);
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      "new-secret",
    );
    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([account]);
    expect(result.current.credPassword).toBe("new-secret");
    expect(result.current.passwordDisplayValue).toBe("new-secret");
    expect(useUiStore.getState().toastMessage?.message).toBe("Couldn’t save credentials: keychain unavailable");
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
  });

  it("records a successful save when the single connection verification fails", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    updateAccountCredentialsMock.mockResolvedValue(
      Result.succeed({
        ...account,
        username: "alice",
      }),
    );
    testAccountConnectionMock.mockResolvedValue(Result.fail({ message: "invalid credentials" }));

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("alice");
      result.current.setCredPassword("bad-secret");
    });

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(account.id, account.server_url, "alice", "bad-secret");
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(1);
    expect(testAccountConnectionMock).toHaveBeenCalledWith(account.id);
    expect(result.current.credUsername).toBeNull();
    expect(result.current.credPassword).toBeNull();
    expect(result.current.dirtyState.dirty).toBe(false);
    expect(useUiStore.getState().toastMessage?.message).toBe(
      "Saved, but the connection couldn’t be confirmed: invalid credentials",
    );

    testAccountConnectionMock.mockResolvedValue(
      Result.succeed({
        ...account,
        username: "alice",
        connection_verification_status: "verified",
        connection_verified_at: "2026-04-19T05:32:00Z",
        connection_verification_error: null,
      }),
    );
    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(1);
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["canceled", "cloudflare_access"],
    ["not_allowed", "cloudflare_access"],
    ["write_failed", "password"],
    ["unverified", "password"],
  ] as const)("keeps a structured %s save failure for %s inline and retries the save", async (cause, target) => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target, cause },
      }),
    );
    updateAccountCredentialsMock.mockResolvedValueOnce(Result.succeed({ ...account, username: "reader" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
    act(() => {
      result.current.setCredUsername("reader");
    });

    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });

    expect(result.current.credentialFailure).toEqual({ target, cause, operation: "save" });
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(result.current.credUsername).toBe("reader");

    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(true);
    });
    expect(result.current.credentialFailure).toBeNull();
  });

  it("reports a structured connection failure after a successful save as saved but unconfirmed", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, username: "reader" }));
    testAccountConnectionMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target: "password", cause: "not_allowed" },
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
    act(() => {
      result.current.setCredUsername("reader");
    });

    await act(async () => {
      expect(await result.current.handleSaveAndTestConnection()).toBe(false);
    });

    expect(result.current.credentialFailure).toEqual({
      target: "password",
      cause: "not_allowed",
      operation: "check_after_save",
    });
    expect(useUiStore.getState().toastMessage).toBeNull();

    await act(async () => {
      expect(await result.current.handleSaveAndTestConnection()).toBe(true);
    });
    expect(result.current.credentialFailure).toBeNull();
  });

  it("keeps a structured Access read failure after a metadata load and clears it when the retry loads", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target: "cloudflare_access", cause: "not_allowed" },
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("error"));
    expect(result.current.cloudflareAccessLoadFailure).toEqual({
      target: "cloudflare_access",
      cause: "not_allowed",
      operation: "load",
    });

    act(() => {
      result.current.discardCredentialDrafts();
    });
    expect(result.current.cloudflareAccessLoadFailure?.operation).toBe("load");

    getAccountCloudflareAccessMock.mockResolvedValueOnce(Result.succeed({ status: "loaded", client_id: "dummy-id" }));
    act(() => {
      result.current.retryCloudflareAccessLoad();
    });
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
    expect(result.current.cloudflareAccessLoadFailure).toBeNull();
    expect(result.current.cloudflareAccessClientId).toBe("dummy-id");
  });

  it("keeps the Access read failure and a password save failure side by side, and retrying the load leaves the password notice", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target: "cloudflare_access", cause: "not_allowed" },
      }),
    );
    updateAccountCredentialsMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target: "password", cause: "write_failed" },
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("error"));
    act(() => {
      result.current.setCredUsername("reader");
    });

    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });

    expect(result.current.credentialFailure).toEqual({ target: "password", cause: "write_failed", operation: "save" });
    expect(result.current.cloudflareAccessLoadFailure).toEqual({
      target: "cloudflare_access",
      cause: "not_allowed",
      operation: "load",
    });

    getAccountCloudflareAccessMock.mockResolvedValueOnce(Result.succeed({ status: "loaded", client_id: "dummy-id" }));
    act(() => {
      result.current.retryCloudflareAccessLoad();
    });
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
    expect(result.current.cloudflareAccessLoadFailure).toBeNull();
    expect(result.current.credentialFailure).toEqual({ target: "password", cause: "write_failed", operation: "save" });
  });

  it("does not rewrite saved Access credentials when retrying a failed connection check", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "saved-client-id" }),
    );
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    testAccountConnectionMock.mockResolvedValueOnce(Result.fail({ message: "invalid credentials" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCloudflareAccessClientId("replacement-client-id");
      result.current.setCloudflareAccessSecret("replacement-dummy-secret");
    });
    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      account.id,
      account.server_url,
      account.username,
      undefined,
      {
        action: "replace",
        clientId: "replacement-client-id",
        clientSecret: "replacement-dummy-secret",
      },
    );
    expect(result.current.dirtyState.dirty).toBe(false);

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });
    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(1);
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(2);
  });

  it("keeps connection verification single-flight", async () => {
    const account = sampleAccounts[1];
    const verification = createDeferred<ReturnType<typeof testAccountConnectionMock>>();
    testAccountConnectionMock.mockReturnValue(verification.promise);
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    let firstTest: Promise<unknown> = Promise.resolve();
    let secondTest: Promise<unknown> = Promise.resolve();
    act(() => {
      firstTest = result.current.handleSaveAndTestConnection();
      secondTest = result.current.handleSaveAndTestConnection();
    });
    await waitFor(() => expect(testAccountConnectionMock).toHaveBeenCalledTimes(1));

    await act(async () => {
      verification.resolve(
        Result.succeed({
          ...account,
          connection_verification_status: "verified",
          connection_verified_at: "2026-04-19T05:32:00Z",
          connection_verification_error: null,
        }),
      );
      await Promise.all([firstTest, secondTest]);
    });
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(1);
    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
  });

  it("does not start a connection test after a rejected credential save", async () => {
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockRejectedValue(new Error("keychain unavailable"));

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("alice");
    });

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(testAccountConnectionMock).not.toHaveBeenCalled();
    expect(result.current.testingConnection).toBe(false);
  });

  it.each([
    {
      label: "Result failure",
      arrangeFailure: () => {
        testAccountConnectionMock.mockResolvedValue(Result.fail({ message: "test account not found" }));
      },
    },
    {
      label: "thrown error",
      arrangeFailure: () => {
        testAccountConnectionMock.mockRejectedValue(new Error("test account not found"));
      },
    },
  ])("surfaces connection test $label with the same failure feedback", async ({ arrangeFailure }) => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    arrangeFailure();

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(result.current.testingConnection).toBe(false);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.accounts.root });
    expect(useUiStore.getState().toastMessage?.message).toBe("Connection failed: test account not found");
  });

  it("clears the credentials section error after a successful connection test retry", async () => {
    const account = sampleAccounts[1];
    testAccountConnectionMock.mockResolvedValueOnce(Result.fail({ message: "invalid credentials" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(result.current.credentialsSectionErrorMessage).toBe("Connection failed: invalid credentials");

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(result.current.credentialsSectionErrorMessage).toBeNull();
    expect(result.current.connectionTestSucceeded).toBe(true);
  });

  it("clears the credentials section error after a successful server URL copy retry", async () => {
    const account = sampleAccounts[1];
    copyToClipboardMock.mockResolvedValueOnce(Result.fail({ message: "clipboard denied" }));
    copyToClipboardMock.mockResolvedValueOnce(Result.succeed(null));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await act(async () => {
      await result.current.handleCopyServerUrl();
    });

    expect(result.current.credentialsSectionErrorMessage).toBe("Failed to copy server URL: clipboard denied");

    await act(async () => {
      await result.current.handleCopyServerUrl();
    });

    expect(result.current.credentialsSectionErrorMessage).toBeNull();
  });

  it("clears the credentials section error after a successful credential save retry", async () => {
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockRejectedValueOnce(new Error("network unavailable"));
    updateAccountCredentialsMock.mockResolvedValueOnce(Result.succeed({ ...account, username: "reader" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    act(() => {
      result.current.setCredUsername("reader");
    });

    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });

    expect(result.current.credentialsSectionErrorMessage).toBe("Couldn’t save credentials: network unavailable");

    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(true);
    });

    expect(result.current.credentialsSectionErrorMessage).toBeNull();
  });

  it("invalidates the account sync status query after a successful connection test and not after a failure", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    testAccountConnectionMock.mockResolvedValueOnce(Result.fail({ message: "invalid credentials" }));
    const { result } = renderHook(() => useAccountDetailCredentialsEditor({ account, queryClient, t }));

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(testAccountConnectionMock).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: accountSyncStatusQueryKey(account.id),
    });

    await act(async () => {
      await result.current.handleSaveAndTestConnection();
    });

    expect(testAccountConnectionMock).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: accountSyncStatusQueryKey(account.id),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.accounts.root });
  });

  it("ignores a stale connection success when the draft changes before the result returns", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const staleConnection = createDeferred<ReturnType<typeof testAccountConnectionMock>>();
    testAccountConnectionMock.mockReturnValue(staleConnection.promise);

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    let testConnection: Promise<unknown> = Promise.resolve();
    await act(async () => {
      testConnection = result.current.handleSaveAndTestConnection();
      await Promise.resolve();
    });
    expect(testAccountConnectionMock).toHaveBeenCalledWith(account.id);

    act(() => {
      result.current.setCredUsername("new-draft");
    });

    await act(async () => {
      staleConnection.resolve(Result.succeed({ ...account, username: "stale-user" }));
      await testConnection;
    });

    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([account]);
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(result.current.credUsername).toBe("new-draft");
    expect(result.current.testingConnection).toBe(false);
  });

  it("ignores a stale connection failure after switching accounts", async () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[0],
      id: "acc-2",
      name: "Local Account",
    };
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const staleConnection = createDeferred<ReturnType<typeof testAccountConnectionMock>>();
    testAccountConnectionMock.mockReturnValue(staleConnection.promise);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailCredentialsEditor({
          account,
          queryClient,
          t,
        }),
      { initialProps: { account: firstAccount } },
    );

    let testConnection: Promise<unknown> = Promise.resolve();
    await act(async () => {
      testConnection = result.current.handleSaveAndTestConnection();
      await Promise.resolve();
    });
    expect(testAccountConnectionMock).toHaveBeenCalledWith(firstAccount.id);

    rerender({ account: secondAccount });

    await act(async () => {
      staleConnection.resolve(Result.fail({ message: "stale failure" }));
      await testConnection;
    });

    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(result.current.testingConnection).toBe(false);
  });

  it("records a persisted revision without testing or clearing a newer draft", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const staleSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValue(staleSave.promise);

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("stale-user");
    });
    const saveCredentials = result.current.handleSaveAndTestConnection();

    act(() => {
      result.current.setCredUsername("current-draft");
    });

    await act(async () => {
      staleSave.resolve(Result.succeed({ ...account, username: "stale-user" }));
      await saveCredentials;
    });

    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([{ ...account, username: "stale-user" }]);
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(result.current.credUsername).toBe("current-draft");
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
  });

  it("clears a saved password while keeping an unrelated newer edit", async () => {
    const account = sampleAccounts[1];
    const save = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValue(save.promise);
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    act(() => result.current.setCredPassword("first-dummy-password"));
    const saving = result.current.commitCredentials();
    act(() => result.current.setCredUsername("newer-username"));

    await act(async () => {
      save.resolve(Result.succeed(account));
      await saving;
    });

    expect(result.current.credPassword).toBeNull();
    expect(result.current.credUsername).toBe("newer-username");
    expect(result.current.dirtyState.dirty).toBe(true);
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
  });

  it("reuses an in-flight credential save for the same draft", async () => {
    const account = sampleAccounts[1];
    const pendingSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValue(pendingSave.promise);

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("alice");
    });

    const firstSave = result.current.commitCredentials();
    const secondSave = result.current.commitCredentials();

    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingSave.resolve(Result.succeed({ ...account, username: "alice" }));
      await expect(firstSave).resolves.toBe(true);
      await expect(secondSave).resolves.toBe(true);
    });
  });

  it("queues a changed credential draft until the in-flight save settles", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const firstSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValueOnce(firstSave.promise).mockResolvedValueOnce(
      Result.succeed({
        ...account,
        username: "current-draft",
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("stale-user");
    });
    const staleSave = result.current.commitCredentials();

    act(() => {
      result.current.setCredUsername("current-draft");
    });
    const currentSave = result.current.commitCredentials();

    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      firstSave.resolve(Result.succeed({ ...account, username: "stale-user" }));
      await staleSave;
      await currentSave;
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(2);
    expect(updateAccountCredentialsMock).toHaveBeenLastCalledWith(
      account.id,
      account.server_url,
      "current-draft",
      undefined,
    );
    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([{ ...account, username: "current-draft" }]);
    expect(result.current.credUsername).toBeNull();
  });

  it("drops a queued credential draft when the account changes before the in-flight save settles", async () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[1],
      id: "acc-2",
      name: "FreshRSS Personal",
    };
    const firstSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValue(firstSave.promise);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailCredentialsEditor({
          account,
          queryClient: createTestQueryClient(),
          t,
        }),
      { initialProps: { account: firstAccount } },
    );

    act(() => {
      result.current.setCredUsername("stale-user");
    });
    const staleSave = result.current.commitCredentials();

    act(() => {
      result.current.setCredUsername("queued-user");
    });
    const queuedSave = result.current.commitCredentials();

    rerender({ account: secondAccount });

    await act(async () => {
      firstSave.resolve(Result.succeed({ ...firstAccount, username: "stale-user" }));
      await staleSave;
      await queuedSave;
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledTimes(1);
    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      firstAccount.id,
      firstAccount.server_url,
      "stale-user",
      undefined,
    );
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("does not test a stale account after credential persistence finishes on a previous account", async () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[1],
      id: "acc-2",
      name: "FreshRSS Personal",
    };
    const staleSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValue(staleSave.promise);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailCredentialsEditor({
          account,
          queryClient: createTestQueryClient(),
          t,
        }),
      { initialProps: { account: firstAccount } },
    );

    act(() => {
      result.current.setCredUsername("alice");
    });
    const testConnection = result.current.handleSaveAndTestConnection();

    rerender({ account: secondAccount });

    await act(async () => {
      staleSave.resolve(Result.succeed({ ...firstAccount, username: "alice" }));
      await testConnection;
    });

    expect(updateAccountCredentialsMock).toHaveBeenCalledWith(
      firstAccount.id,
      firstAccount.server_url,
      "alice",
      undefined,
    );
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("does not invalidate cache or toast after credential persistence finishes on a closed detail", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const staleSave = createDeferred<ReturnType<typeof updateAccountCredentialsMock>>();
    updateAccountCredentialsMock.mockReturnValue(staleSave.promise);

    const { result, unmount } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("closed-detail-user");
    });
    const saveCredentials = result.current.commitCredentials();

    unmount();

    await act(async () => {
      staleSave.resolve(Result.succeed({ ...account, username: "closed-detail-user" }));
      await saveCredentials;
    });

    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([account]);
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("keeps credential save success visible when account invalidation rejects", async () => {
    const consoleWarn = suppressConsoleWarn();
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(new Error("refetch unavailable"));
    const updated = { ...account, username: "alice" };
    const verified = {
      ...updated,
      connection_verification_status: "verified" as const,
      connection_verified_at: "2026-04-19T05:32:00Z",
      connection_verification_error: null,
    };
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(updated));
    testAccountConnectionMock.mockResolvedValue(Result.succeed(verified));

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.setCredUsername("alice");
    });

    let saved = false;
    await act(async () => {
      saved = await result.current.commitCredentials();
      await Promise.resolve();
    });

    expect(saved).toBe(true);
    expect(consoleWarn).toHaveBeenCalledWith(
      "Query invalidation failed:",
      expect.objectContaining({
        failures: [
          expect.objectContaining({
            actionOwner: "unknown",
            queryKey: queryKeys.accounts.root,
            error: expect.any(Error),
          }),
        ],
      }),
    );
    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([updated]);
    expect(useUiStore.getState().toastMessage?.message).toBe("Credentials saved");
  });

  it("does not restore focus from a stale account detail handler", () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[1],
      id: "acc-2",
      name: "FreshRSS Personal",
    };
    const staleInput = document.createElement("input");
    const currentInput = document.createElement("input");
    document.body.append(staleInput, currentInput);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailCredentialsEditor({
          account,
          queryClient: createTestQueryClient(),
          t,
        }),
      { initialProps: { account: firstAccount } },
    );

    const staleFocusCredentialsEditor = result.current.focusCredentialsEditor;
    setInputRef(result.current.serverUrlInputRef, staleInput);

    rerender({ account: secondAccount });
    setInputRef(result.current.serverUrlInputRef, currentInput);

    act(() => {
      staleFocusCredentialsEditor();
    });

    expect(staleInput).not.toHaveFocus();
    expect(currentInput).not.toHaveFocus();
  });

  it("keeps the masked password for a FreshRSS account with a non-keyring verification error", () => {
    const account = {
      ...sampleAccounts[1],
      connection_verification_status: "error" as const,
      connection_verification_error: "Auth error: invalid credentials",
    };

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    expect(result.current.passwordDisplayValue).toBe("••••••••");
  });

  it("does not show the masked password for a FreshRSS account with a missing saved password", () => {
    const account = {
      ...sampleAccounts[1],
      connection_verification_status: "error" as const,
      connection_verification_error:
        "Validation error: Password is not configured. Re-enter your password in account settings, save it, and try again.",
    };

    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    expect(result.current.passwordDisplayValue).toBe("");
  });

  it("marks only credential fields edited away from saved values as changed", () => {
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    expect(result.current.changedFields).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: false,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(result.current.dirtyState.dirty).toBe(false);

    act(() => {
      result.current.setCredServerUrl("https://other.example.com");
    });

    expect(result.current.changedFields).toEqual({
      serverUrl: true,
      username: false,
      password: false,
      cloudflareAccess: false,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(result.current.dirtyState.dirty).toBe(true);
  });

  it("treats a value edited back to the saved value, including surrounding whitespace, as unchanged", () => {
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    act(() => {
      result.current.setCredServerUrl("  https://freshrss.example.com  ");
      result.current.setCredUsername("  user  ");
    });

    expect(result.current.changedFields).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: false,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(result.current.dirtyState.dirty).toBe(false);

    act(() => {
      result.current.setCredServerUrl("https://other.example.com");
      result.current.setCredUsername("alice");
      result.current.setCredPassword("new-dummy-password");
    });

    expect(result.current.changedFields).toEqual({
      serverUrl: true,
      username: true,
      password: true,
      cloudflareAccess: false,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(result.current.dirtyState.dirty).toBe(true);

    act(() => {
      result.current.setCredPassword("");
    });

    expect(result.current.changedFields.password).toBe(false);
    expect(result.current.changedFields.username).toBe(true);
    expect(result.current.dirtyState.dirty).toBe(true);
  });

  it("resolves the connection test true after the save and verification succeed", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, username: "alice" }));
    testAccountConnectionMock.mockResolvedValue(
      Result.succeed({
        ...account,
        username: "alice",
        connection_verification_status: "verified",
        connection_verified_at: "2026-04-19T05:32:00Z",
        connection_verification_error: null,
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredUsername("alice");
    });

    let tested = false;
    await act(async () => {
      tested = await result.current.handleSaveAndTestConnection();
    });

    expect(tested).toBe(true);
    expect(result.current.dirtyState.dirty).toBe(false);
    expect(result.current.connectionTestSucceeded).toBe(true);
  });

  it("resolves the connection test false when the credential save fails", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockRejectedValue(new Error("keychain unavailable"));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredUsername("alice");
    });

    let tested = true;
    await act(async () => {
      tested = await result.current.handleSaveAndTestConnection();
    });

    expect(tested).toBe(false);
    expect(testAccountConnectionMock).not.toHaveBeenCalled();
    expect(result.current.connectionTestSucceeded).toBe(false);
  });

  it("resolves the connection test false when the verification fails", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed(account));
    testAccountConnectionMock.mockResolvedValue(Result.fail({ message: "invalid credentials" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredUsername("alice");
    });

    let tested = true;
    await act(async () => {
      tested = await result.current.handleSaveAndTestConnection();
    });

    expect(tested).toBe(false);
    expect(testAccountConnectionMock).toHaveBeenCalledTimes(1);
    expect(result.current.dirtyState.dirty).toBe(false);
  });

  it("discards all credential and Access drafts back to the saved account values", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    getAccountCloudflareAccessMock.mockResolvedValue(
      Result.succeed({ status: "loaded", client_id: "saved-client-id" }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => {
      expect(result.current.cloudflareAccessStatus).toBe("ready");
      expect(result.current.cloudflareAccessClientId).toBe("saved-client-id");
    });

    act(() => {
      result.current.setCredServerUrl("https://other.example.com");
      result.current.setCredUsername("alice");
      result.current.setCredPassword("new-dummy-password");
      result.current.setCloudflareAccessClientId("edited-client-id");
      result.current.setCloudflareAccessSecret("draft-dummy-secret");
    });
    expect(result.current.dirtyState.dirty).toBe(true);

    act(() => {
      result.current.discardCredentialDrafts();
    });

    expect(result.current.dirtyState.dirty).toBe(false);
    expect(result.current.changedFields).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: false,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(result.current.credServerUrl).toBeNull();
    expect(result.current.credUsername).toBeNull();
    expect(result.current.credPassword).toBeNull();
    expect(result.current.passwordDisplayValue).toBe("••••••••");
    expect(result.current.cloudflareAccessEnabled).toBe(true);
    expect(result.current.cloudflareAccessClientId).toBe("saved-client-id");
    expect(result.current.cloudflareAccessSecret).toBe("");
    expect(result.current.cloudflareAccessSecretEditing).toBe(false);
    expect(result.current.cloudflareAccessSecretVisible).toBe(false);
  });

  it("resolves changed credential fields from trimmed draft values", () => {
    const account = sampleAccounts[1];

    expect(
      resolveCredentialChangedFields(account, null, null, null, false, {
        clientId: "",
        clientSecret: "",
        savedClientId: null,
      }),
    ).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: false,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(
      resolveCredentialChangedFields(account, "https://other.example.com", "  user  ", "", true, {
        clientId: "saved-client-id",
        clientSecret: "",
        savedClientId: "saved-client-id",
      }),
    ).toEqual({
      serverUrl: true,
      username: false,
      password: false,
      cloudflareAccess: true,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
  });

  it("marks the Cloudflare Access client ID changed only when it differs from the saved value", () => {
    const account = sampleAccounts[1];

    expect(
      resolveCredentialChangedFields(account, null, null, null, true, {
        clientId: "  saved-client-id  ",
        clientSecret: "",
        savedClientId: "saved-client-id",
      }),
    ).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: true,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(
      resolveCredentialChangedFields(account, null, null, null, true, {
        clientId: "edited-client-id",
        clientSecret: "",
        savedClientId: "saved-client-id",
      }),
    ).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: true,
      cloudflareAccessClientId: true,
      cloudflareAccessSecret: false,
    });
  });

  it("marks the Cloudflare Access secret changed when only a secret is typed", () => {
    const account = sampleAccounts[1];

    expect(
      resolveCredentialChangedFields(account, null, null, null, true, {
        clientId: "saved-client-id",
        clientSecret: "",
        savedClientId: "saved-client-id",
      }),
    ).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: true,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: false,
    });
    expect(
      resolveCredentialChangedFields(account, null, null, null, true, {
        clientId: "saved-client-id",
        clientSecret: "draft-dummy-secret",
        savedClientId: "saved-client-id",
      }),
    ).toEqual({
      serverUrl: false,
      username: false,
      password: false,
      cloudflareAccess: true,
      cloudflareAccessClientId: false,
      cloudflareAccessSecret: true,
    });
  });

  it("discards credential drafts through the reducer and restores the saved Access values", () => {
    const account = sampleAccounts[1];
    let state = createInitialAccountDetailCredentialsEditorState(account);
    state = accountDetailCredentialsEditorReducer(state, {
      type: "cloudflare-access-loaded",
      clientId: "saved-client-id",
      serverUrl: account.server_url ?? "",
    });
    state = accountDetailCredentialsEditorReducer(state, { type: "set-cred-username", value: "edited-user" });
    state = accountDetailCredentialsEditorReducer(state, { type: "set-cloudflare-access-status", value: "error" });
    state = accountDetailCredentialsEditorReducer(state, {
      type: "set-cloudflare-access-recovery-action",
      value: "replace",
    });
    state = accountDetailCredentialsEditorReducer(state, { type: "set-cloudflare-access-secret-editing", value: true });
    state = accountDetailCredentialsEditorReducer(state, { type: "set-cloudflare-access-secret-visible", value: true });
    state = accountDetailCredentialsEditorReducer(state, {
      type: "set-cloudflare-access-secret",
      value: "draft-dummy-secret",
    });
    const revisionBeforeDiscard = state.draftRevision;

    const discarded = accountDetailCredentialsEditorReducer(state, { type: "discard-credential-drafts" });

    expect(discarded.credServerUrl).toBeNull();
    expect(discarded.credUsername).toBeNull();
    expect(discarded.credPassword).toBeNull();
    expect(discarded.cloudflareAccessEnabled).toBe(true);
    expect(discarded.cloudflareAccessClientId).toBe("saved-client-id");
    expect(discarded.cloudflareAccessSecret).toBe("");
    expect(discarded.cloudflareAccessSecretEditing).toBe(false);
    expect(discarded.cloudflareAccessSecretVisible).toBe(false);
    expect(discarded.cloudflareAccessRecoveryAction).toBeNull();
    expect(discarded.cloudflareAccessDraftTouched).toBe(false);
    expect(discarded.cloudflareAccessRemovalRequested).toBe(false);
    expect(discarded.draftRevision).toBe(revisionBeforeDiscard + 1);
  });

  it("discards drafts to empty Access state through the reducer when nothing is saved", () => {
    const account = sampleAccounts[1];
    let state = createInitialAccountDetailCredentialsEditorState(account);
    state = accountDetailCredentialsEditorReducer(state, {
      type: "cloudflare-access-loaded",
      clientId: null,
      serverUrl: account.server_url ?? "",
    });
    state = accountDetailCredentialsEditorReducer(state, {
      type: "set-cred-server-url",
      value: "https://other.example.com",
    });
    state = accountDetailCredentialsEditorReducer(state, { type: "set-cloudflare-access-enabled", value: true });

    const discarded = accountDetailCredentialsEditorReducer(state, { type: "discard-credential-drafts" });

    expect(discarded.credServerUrl).toBeNull();
    expect(discarded.cloudflareAccessEnabled).toBe(false);
    expect(discarded.cloudflareAccessClientId).toBe("");
    expect(discarded.draftRevision).toBeGreaterThan(state.draftRevision);
  });

  it("keeps a copy failure inline without requesting a failure reveal", async () => {
    const account = sampleAccounts[1];
    copyToClipboardMock.mockResolvedValueOnce(Result.fail({ message: "clipboard denied" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await act(async () => {
      await result.current.handleCopyServerUrl();
    });

    expect(result.current.credentialsSectionErrorMessage).toBe("Failed to copy server URL: clipboard denied");
    expect(result.current.failureRevealRequest).toBeNull();
  });

  it("requests a section reveal for each connection failure, including the same failure recurring", async () => {
    const account = sampleAccounts[1];
    testAccountConnectionMock.mockResolvedValue(Result.fail({ message: "timeout" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await act(async () => {
      await result.current.handleTestConnection();
    });
    expect(result.current.failureRevealRequest).toEqual({ target: "section", sequence: 1, failure: null });

    await act(async () => {
      await result.current.handleTestConnection();
    });
    expect(result.current.failureRevealRequest).toEqual({ target: "section", sequence: 2, failure: null });
  });

  it.each([
    ["password", "password"],
    ["cloudflare_access", "cloudflare_access"],
  ] as const)("reveals the %s notice for a structured connection failure", async (target, expectedTarget) => {
    const account = sampleAccounts[1];
    testAccountConnectionMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target, cause: "not_allowed" },
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    await act(async () => {
      await result.current.handleTestConnection();
    });

    expect(result.current.credentialFailure).toEqual({ target, cause: "not_allowed", operation: "check" });
    expect(result.current.failureRevealRequest).toEqual({
      target: expectedTarget,
      sequence: 1,
      failure: { target, cause: "not_allowed", operation: "check" },
    });
    expect(result.current.failureRevealRequest?.failure).toBe(result.current.credentialFailure);
  });

  it("requests a section reveal for a rejected credential save and targets structured save failures", async () => {
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockRejectedValueOnce(new Error("network unavailable")).mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target: "cloudflare_access", cause: "canceled" },
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );

    act(() => {
      result.current.setCredUsername("reader");
    });
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });
    expect(result.current.failureRevealRequest).toEqual({ target: "section", sequence: 1, failure: null });

    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });
    expect(result.current.credentialFailure).toEqual({
      target: "cloudflare_access",
      cause: "canceled",
      operation: "save",
    });
    expect(result.current.failureRevealRequest).toEqual({
      target: "cloudflare_access",
      sequence: 2,
      failure: { target: "cloudflare_access", cause: "canceled", operation: "save" },
    });
    expect(result.current.failureRevealRequest?.failure).toBe(result.current.credentialFailure);
  });

  it("reveals the saved-but-unconfirmed warning without treating the saved draft as unsaved", async () => {
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, username: "reader" }));
    testAccountConnectionMock.mockResolvedValueOnce(Result.fail({ message: "invalid credentials" }));
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    act(() => {
      result.current.setCredUsername("reader");
    });

    await act(async () => {
      expect(await result.current.handleSaveAndTestConnection()).toBe(false);
    });

    expect(result.current.dirtyState.dirty).toBe(false);
    expect(result.current.credentialsSectionErrorMessage).toBe(
      "Saved, but the connection couldn’t be confirmed: invalid credentials",
    );
    expect(result.current.failureRevealRequest).toEqual({ target: "section", sequence: 1, failure: null });
  });

  it("reveals the structured notice for a connection failure after a successful save", async () => {
    const account = sampleAccounts[1];
    updateAccountCredentialsMock.mockResolvedValue(Result.succeed({ ...account, username: "reader" }));
    testAccountConnectionMock.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        message: "Keychain error: dummy",
        credential_failure: { target: "password", cause: "not_allowed" },
      }),
    );
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    act(() => {
      result.current.setCredUsername("reader");
    });

    await act(async () => {
      expect(await result.current.handleSaveAndTestConnection()).toBe(false);
    });

    expect(result.current.dirtyState.dirty).toBe(false);
    expect(result.current.credentialFailure).toEqual({
      target: "password",
      cause: "not_allowed",
      operation: "check_after_save",
    });
    expect(result.current.failureRevealRequest).toEqual({
      target: "password",
      sequence: 1,
      failure: { target: "password", cause: "not_allowed", operation: "check_after_save" },
    });
    expect(result.current.failureRevealRequest?.failure).toBe(result.current.credentialFailure);
  });

  it("does not request a reveal for a save validation error", async () => {
    setTauriRuntimePresent();
    const account = sampleAccounts[1];
    const { result } = renderHook(() =>
      useAccountDetailCredentialsEditor({ account, queryClient: createTestQueryClient(), t }),
    );
    await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));

    act(() => {
      result.current.setCredServerUrl("not a url");
      result.current.setCredUsername("alice");
    });
    await act(async () => {
      expect(await result.current.commitCredentials()).toBe(false);
    });

    expect(updateAccountCredentialsMock).not.toHaveBeenCalled();
    expect(result.current.failureRevealRequest).toBeNull();
  });
});

function setInputRef(ref: RefObject<HTMLInputElement | null>, input: HTMLInputElement): void {
  Object.defineProperty(ref, "current", {
    configurable: true,
    value: input,
  });
}
