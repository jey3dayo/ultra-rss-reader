import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import type { TFunction } from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { CredentialStorageDto } from "@/api/schemas";
import * as tauriCommands from "@/api/tauri-commands";
import { useCredentialStorageSetting } from "@/components/settings/hooks/use-credential-storage-setting";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import type { ToastData } from "@/lib/ui/toast.types";

setupBrowserTestDom();

const keychainDto: CredentialStorageDto = { storage: "os_keychain", configurable: true, cleanup_incomplete: false };
const localFileDto: CredentialStorageDto = { storage: "local_file", configurable: true, cleanup_incomplete: false };

function createT(): TFunction<"settings"> {
  return ((key: string, _values?: Record<string, unknown>) => key) as unknown as TFunction<"settings">;
}

type SetCredentialStorageResult = Awaited<ReturnType<typeof tauriCommands.setCredentialStorage>>;

function deferredSetCredentialStorageResult() {
  let resolve: (value: SetCredentialStorageResult) => void = () => undefined;
  const promise = new Promise<SetCredentialStorageResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("useCredentialStorageSetting", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];
  let showToast: (message: string | ToastData) => void;
  const queryClients = new Set<QueryClient>();

  function renderSettingHook() {
    queryClients.add(queryClient);
    return renderHook(() => useCredentialStorageSetting({ t: createT(), showToast }), { wrapper });
  }

  async function loadKeychainSetting() {
    vi.spyOn(tauriCommands, "getCredentialStorage").mockResolvedValue(Result.succeed(keychainDto));
    const rendered = renderSettingHook();
    await waitFor(() => {
      expect(rendered.result.current.loaded).toBe(true);
    });
    return rendered;
  }

  beforeEach(() => {
    const queryWrapper = createQueryWrapper();
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    showToast = vi.fn();
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await Promise.all([...queryClients].map((client) => client.cancelQueries()));
    for (const client of queryClients) {
      client.clear();
    }
    queryClients.clear();
    cleanup();
  });

  it("reports a load failure without toasting and keeps the setting unloaded", async () => {
    vi.spyOn(tauriCommands, "getCredentialStorage").mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "keyring unavailable" }),
    );

    const { result } = renderSettingHook();

    await waitFor(() => {
      expect(result.current.loadErrorMessage).toBe("data.credential_storage_load_failed");
    });
    expect(result.current.loaded).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("has no load error after the storage setting loads", async () => {
    const { result } = await loadKeychainSetting();

    expect(result.current.loadErrorMessage).toBeNull();
  });

  it("does not start the plaintext migration when local_file is selected before confirmation", async () => {
    const setCredentialStorageSpy = vi.spyOn(tauriCommands, "setCredentialStorage");
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });

    expect(setCredentialStorageSpy).not.toHaveBeenCalled();
    expect(result.current.pendingStorage).toBe("local_file");
    expect(result.current.storage).toBe("os_keychain");
  });

  it("does not migrate when the plaintext confirmation is canceled", async () => {
    const setCredentialStorageSpy = vi.spyOn(tauriCommands, "setCredentialStorage");
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });
    act(() => {
      result.current.cancelPendingChange();
    });

    expect(setCredentialStorageSpy).not.toHaveBeenCalled();
    expect(result.current.pendingStorage).toBeNull();
    expect(result.current.storage).toBe("os_keychain");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("calls the migration once when the confirmation is triggered twice in flight", async () => {
    const setCredentialStorageSpy = vi.spyOn(tauriCommands, "setCredentialStorage");
    const inFlight = deferredSetCredentialStorageResult();
    setCredentialStorageSpy.mockReturnValueOnce(inFlight.promise);
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });

    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.confirmPendingChange();
      second = result.current.confirmPendingChange();
    });
    expect(result.current.saving).toBe(true);
    expect(result.current.pendingStorage).toBe("local_file");
    expect(setCredentialStorageSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      inFlight.resolve(Result.succeed(localFileDto));
      await Promise.all([first, second]);
    });

    expect(setCredentialStorageSpy).toHaveBeenCalledTimes(1);
    expect(setCredentialStorageSpy).toHaveBeenCalledWith("local_file");
    expect(result.current.pendingStorage).toBeNull();
    expect(result.current.storage).toBe("local_file");
  });

  it("invalidates the root account sync status query after a confirmed storage switch", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const setCredentialStorageSpy = vi
      .spyOn(tauriCommands, "setCredentialStorage")
      .mockResolvedValue(Result.succeed(localFileDto));
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });
    await act(async () => {
      await result.current.confirmPendingChange();
    });

    expect(setCredentialStorageSpy).toHaveBeenCalledWith("local_file");
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: accountSyncStatusQueryKey() });
    expect(showToast).toHaveBeenCalledWith("data.credential_storage_saved");
    expect(result.current.storage).toBe("local_file");
    expect(result.current.saving).toBe(false);
    expect(result.current.errorMessage).toBeNull();
    expect(result.current.cleanupNotice).toBeNull();
    expect(result.current.pendingStorage).toBeNull();
  });

  it("shows the cleanup_incomplete toast and still invalidates account sync status when cleanup is incomplete", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const setCredentialStorageSpy = vi
      .spyOn(tauriCommands, "setCredentialStorage")
      .mockResolvedValue(Result.succeed({ ...localFileDto, cleanup_incomplete: true }));
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });
    await act(async () => {
      await result.current.confirmPendingChange();
    });

    expect(setCredentialStorageSpy).toHaveBeenCalledWith("local_file");
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: accountSyncStatusQueryKey() });
    expect(showToast).toHaveBeenCalledWith({
      message: "data.credential_storage_cleanup_incomplete",
      severity: "warning",
    });
    expect(showToast).not.toHaveBeenCalledWith("data.credential_storage_saved");
    expect(result.current.storage).toBe("local_file");
    expect(result.current.saving).toBe(false);
    expect(result.current.cleanupNotice).toBe("data.credential_storage_cleanup_incomplete");
    expect(result.current.errorMessage).toBeNull();
  });

  it("restores the previous selection and shows the error when the confirmed switch fails", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const setCredentialStorageSpy = vi
      .spyOn(tauriCommands, "setCredentialStorage")
      .mockResolvedValue(Result.fail({ type: "UserVisible", message: "keyring unavailable" }));
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });
    await act(async () => {
      await result.current.confirmPendingChange();
    });

    expect(setCredentialStorageSpy).toHaveBeenCalledWith("local_file");
    expect(invalidateQueriesSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({ message: "data.credential_storage_failed", severity: "error" });
    expect(result.current.saving).toBe(false);
    expect(result.current.pendingStorage).toBeNull();
    expect(result.current.storage).toBe("os_keychain");
    expect(result.current.errorMessage).toBe("data.credential_storage_failed");
    expect(result.current.cleanupNotice).toBeNull();
  });

  it("switches to the OS keychain immediately without a plaintext confirmation", async () => {
    vi.spyOn(tauriCommands, "getCredentialStorage").mockResolvedValue(Result.succeed(localFileDto));
    const setCredentialStorageSpy = vi
      .spyOn(tauriCommands, "setCredentialStorage")
      .mockResolvedValue(Result.succeed(keychainDto));
    const { result } = renderSettingHook();
    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });

    await act(async () => {
      result.current.handleChange("os_keychain");
    });

    expect(setCredentialStorageSpy).toHaveBeenCalledWith("os_keychain");
    expect(result.current.storage).toBe("os_keychain");
    expect(result.current.pendingStorage).toBeNull();
  });

  it("clears a previous failure as soon as the next confirmed change starts", async () => {
    const retry = deferredSetCredentialStorageResult();
    vi.spyOn(tauriCommands, "setCredentialStorage")
      .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "keyring unavailable" }))
      .mockReturnValueOnce(retry.promise);
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });
    await act(async () => {
      await result.current.confirmPendingChange();
    });
    expect(result.current.errorMessage).toBe("data.credential_storage_failed");

    let inFlight: Promise<void> = Promise.resolve();
    act(() => {
      result.current.handleChange("local_file");
    });
    act(() => {
      inFlight = result.current.confirmPendingChange();
    });
    expect(result.current.saving).toBe(true);
    expect(result.current.errorMessage).toBeNull();

    await act(async () => {
      retry.resolve(Result.succeed(localFileDto));
      await inFlight;
    });
  });

  it("clears a previous cleanup notice as soon as the next storage change starts", async () => {
    const next = deferredSetCredentialStorageResult();
    vi.spyOn(tauriCommands, "setCredentialStorage")
      .mockResolvedValueOnce(Result.succeed({ ...localFileDto, cleanup_incomplete: true }))
      .mockReturnValueOnce(next.promise);
    const { result } = await loadKeychainSetting();

    act(() => {
      result.current.handleChange("local_file");
    });
    await act(async () => {
      await result.current.confirmPendingChange();
    });
    expect(result.current.cleanupNotice).toBe("data.credential_storage_cleanup_incomplete");

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = result.current.handleChange("os_keychain");
    });
    expect(result.current.saving).toBe(true);
    expect(result.current.cleanupNotice).toBeNull();

    await act(async () => {
      next.resolve(Result.succeed(keychainDto));
      await inFlight;
    });
  });
});
