import "@testing-library/jest-dom/vitest";
import { Result } from "@praha/byethrow";
import { act, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { createInputKeyboardEvent } from "@tests/helpers/typed-test-factories";
import type { KeyboardEvent, RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useAccountDetailNameEditor } from "@/components/settings/hooks/account-detail/use-account-detail-name-editor";
import { scheduleInputFocus } from "@/lib/dom/input-focus";
import { queryKeys } from "@/lib/query/query-invalidation";

const { recordNotificationHistoryEntryMock, renameAccountMock } = vi.hoisted(() => ({
  recordNotificationHistoryEntryMock: vi.fn(),
  renameAccountMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  recordNotificationHistoryEntry: recordNotificationHistoryEntryMock,
  renameAccount: renameAccountMock,
}));

setupBrowserTestDom();

describe("useAccountDetailNameEditor", () => {
  const t = i18n.getFixedT("en", "settings");

  beforeEach(() => {
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
    renameAccountMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("focuses and selects the name input when editing starts", () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const frameSpy = vi.fn((callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    stubWindowGlobal("requestAnimationFrame", frameSpy);
    const input = document.createElement("input");
    input.value = account.name;
    document.body.append(input);

    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    setInputRef(result.current.nameInputRef, input);

    act(() => {
      result.current.startEditingName();
    });

    expect(frameSpy).toHaveBeenCalled();
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(account.name.length);
  });

  it("cancels a scheduled name input focus when the editor unmounts", () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    let runScheduledFrame: FrameRequestCallback = () => {};
    const frameSpy = vi.fn((callback: FrameRequestCallback) => {
      runScheduledFrame = callback;
      return 1;
    });
    const cancelFrameSpy = vi.fn();
    stubWindowGlobal("requestAnimationFrame", frameSpy);
    stubWindowGlobal("cancelAnimationFrame", cancelFrameSpy);
    const input = document.createElement("input");
    input.value = account.name;
    document.body.append(input);

    const { result, unmount } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    setInputRef(result.current.nameInputRef, input);

    act(() => {
      result.current.startEditingName();
    });
    unmount();
    runScheduledFrame(0);

    expect(frameSpy).toHaveBeenCalled();
    expect(cancelFrameSpy).toHaveBeenCalledWith(1);
    expect(input).not.toHaveFocus();
  });

  it("focuses the latest name input ref when a scheduled focus frame runs", () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    let runScheduledFrame: FrameRequestCallback = () => {};
    stubWindowGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      runScheduledFrame = callback;
      return 1;
    });
    const firstInput = document.createElement("input");
    const secondInput = document.createElement("input");
    firstInput.value = "First";
    secondInput.value = "Second";
    document.body.append(firstInput, secondInput);

    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    setInputRef(result.current.nameInputRef, firstInput);
    act(() => {
      result.current.startEditingName();
    });
    setInputRef(result.current.nameInputRef, secondInput);
    runScheduledFrame(0);

    expect(secondInput).toHaveFocus();
    expect(firstInput).not.toHaveFocus();
  });

  it("falls back to a timer when requestAnimationFrame is unavailable", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", undefined);
    vi.stubGlobal("cancelAnimationFrame", undefined);
    const input = document.createElement("input");
    input.value = "FreshRSS";
    document.body.append(input);

    scheduleInputFocus({ current: input });
    vi.runOnlyPendingTimers();

    expect(input).toHaveFocus();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does not save a canceled draft when blur commits after Escape", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Canceled Name");
      result.current.handleNameKeyDown(
        createInputKeyboardEvent({
          key: "Escape",
          preventDefault: vi.fn(),
        }),
      );
    });

    await act(async () => {
      await result.current.commitRename();
    });

    expect(renameAccountMock).not.toHaveBeenCalled();
    expect(result.current.editingName).toBe(false);
  });

  it("does not save a canceled draft when blur uses the pre-Escape commit handler", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Canceled Name");
    });

    const blurCommitFromFocusedInput = result.current.commitRename;

    act(() => {
      result.current.handleNameKeyDown(
        createInputKeyboardEvent({
          key: "Escape",
          preventDefault: vi.fn(),
        }),
      );
    });

    await act(async () => {
      await blurCommitFromFocusedInput();
    });

    expect(renameAccountMock).not.toHaveBeenCalled();
    expect(result.current.editingName).toBe(false);
  });

  it.each([
    { draft: "   ", editing: true, error: "Account name is required" },
    { draft: " FreshRSS ", editing: false, error: null },
  ])("skips rename for draft '$draft' with editing=$editing", async ({ draft, editing, error }) => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const queryClient = createTestQueryClient();
    const { result } = renderHook(() => useAccountDetailNameEditor({ account, queryClient, t }));
    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft(draft);
    });

    await act(async () => {
      await result.current.commitRename();
    });

    expect(renameAccountMock).not.toHaveBeenCalled();
    expect(result.current.editingName).toBe(editing);
    expect(result.current.renameErrorMessage).toBe(error);
  });

  it("shows a rejected rename and releases the saving state for retry", async () => {
    renameAccountMock.mockRejectedValue(new Error("IPC closed"));
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    const { result } = renderHook(() => useAccountDetailNameEditor({ account, queryClient, t }));
    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Work");
    });

    await act(async () => {
      await result.current.commitRename();
    });

    expect(result.current.renameErrorMessage).toBe("Failed to rename account: IPC closed");
    expect(result.current.editingName).toBe(true);
    expect(result.current.savingName).toBe(false);
  });

  it("keeps the editor open and clears saving state when rename fails", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    renameAccountMock.mockResolvedValue(Result.fail({ message: "network down" }));
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("FreshRSS Personal");
    });
    await act(async () => {
      await result.current.commitRename();
    });

    expect(renameAccountMock).toHaveBeenCalledWith(account.id, "FreshRSS Personal");
    expect(result.current.editingName).toBe(true);
    expect(result.current.savingName).toBe(false);
    expect(result.current.nameDraft).toBe("FreshRSS Personal");
  });

  it("clears the rename section error after a successful retry without changing the draft", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    renameAccountMock.mockResolvedValueOnce(Result.fail({ message: "network down" }));
    renameAccountMock.mockResolvedValueOnce(Result.succeed({ ...account, name: "FreshRSS Personal" }));
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("FreshRSS Personal");
    });
    await act(async () => {
      await result.current.commitRename();
    });

    expect(result.current.renameErrorMessage).toBe("Failed to rename account: network down");

    await act(async () => {
      await result.current.commitRename();
    });

    expect(result.current.renameErrorMessage).toBeNull();
    expect(result.current.editingName).toBe(false);
  });

  it("commits the backend-normalized account name instead of the optimistic draft", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    renameAccountMock.mockResolvedValue(Result.succeed({ ...account, name: "Cafe FreshRSS" }));

    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("  Cafe\u0301 FreshRSS  ");
    });
    await act(async () => {
      await result.current.commitRename();
    });

    expect(renameAccountMock).toHaveBeenCalledWith(account.id, "Café FreshRSS");
    expect(result.current.editingName).toBe(false);
    expect(result.current.nameDraft).toBe("Cafe FreshRSS");
    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([{ ...account, name: "Cafe FreshRSS" }]);
  });

  it("ignores a stale rename response after switching accounts and starting a new edit", async () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[2],
      id: "acc-2",
      name: "Local Account",
    };
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [firstAccount, secondAccount]);
    const staleRename = createDeferred<ReturnType<typeof renameAccountMock>>();
    renameAccountMock.mockReturnValue(staleRename.promise);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailNameEditor({
          account,
          queryClient,
          t,
        }),
      { initialProps: { account: firstAccount } },
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Stale Name");
    });
    const saveStaleRename = result.current.commitRename();

    rerender({ account: secondAccount });
    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Current Draft");
    });

    await act(async () => {
      staleRename.resolve(Result.succeed({ ...firstAccount, name: "Stale Name" }));
      await saveStaleRename;
    });

    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([firstAccount, secondAccount]);
    expect(result.current.editingName).toBe(true);
    expect(result.current.savingName).toBe(false);
    expect(result.current.nameDraft).toBe("Current Draft");
  });

  it("ignores a stale rename response when the draft changes before the result returns", async () => {
    const account = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const staleRename = createDeferred<ReturnType<typeof renameAccountMock>>();
    renameAccountMock.mockReturnValue(staleRename.promise);

    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient,
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Stale Name");
    });
    const saveStaleRename = result.current.commitRename();

    act(() => {
      result.current.setNameDraft("Current Draft");
    });

    await act(async () => {
      staleRename.resolve(Result.succeed({ ...account, name: "Stale Name" }));
      await saveStaleRename;
    });

    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual([account]);
    expect(result.current.editingName).toBe(true);
    expect(result.current.savingName).toBe(false);
    expect(result.current.nameDraft).toBe("Current Draft");
  });

  it("clears saving state when a stale rename response arrives after switching accounts", async () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[2],
      id: "acc-2",
      name: "Local Account",
    };
    const staleRename = createDeferred<ReturnType<typeof renameAccountMock>>();
    renameAccountMock.mockReturnValue(staleRename.promise);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailNameEditor({
          account,
          queryClient: createTestQueryClient(),
          t,
        }),
      { initialProps: { account: firstAccount } },
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Stale Name");
    });
    let saveStaleRename: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saveStaleRename = result.current.commitRename();
    });

    expect(result.current.savingName).toBe(true);

    rerender({ account: secondAccount });

    await act(async () => {
      staleRename.resolve(Result.succeed({ ...firstAccount, name: "Stale Name" }));
      await saveStaleRename;
    });

    expect(result.current.savingName).toBe(false);
    expect(result.current.nameDraft).toBe("Stale Name");
  });

  it("ignores Enter and Escape while an IME candidate is being composed", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("あたらしいなまえ");
      result.current.handleNameKeyDown(createInputKeyboardEvent({ key: "Enter", isComposing: true }));
      result.current.handleNameKeyDown(createInputKeyboardEvent({ key: "Escape", isComposing: true }));
    });

    // Composing Enter must not commit, and composing Escape must not discard the edit.
    expect(renameAccountMock).not.toHaveBeenCalled();
    expect(result.current.editingName).toBe(true);
    expect(result.current.nameDraft).toBe("あたらしいなまえ");
  });

  it("does not commit an IME candidate Enter that arrives with isComposing false and legacy keyCode 229", async () => {
    // macOS WebKit fires compositionend before the commit keydown, so keyCode 229 is the only
    // remaining signal that this Enter still belongs to the IME.
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("あたらしいなまえ");
    });
    act(() => {
      result.current.handleNameKeyDown(
        createImeCommitKeyboardEvent({ key: "Enter", isComposing: false, keyCode: 229 }),
      );
    });

    expect(renameAccountMock).not.toHaveBeenCalled();
    expect(result.current.editingName).toBe(true);
    expect(result.current.nameDraft).toBe("あたらしいなまえ");
  });

  it("does not cancel the edit for an IME candidate Escape that arrives with isComposing false and legacy keyCode 229", () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("あたらしいなまえ");
    });
    act(() => {
      result.current.handleNameKeyDown(
        createImeCommitKeyboardEvent({ key: "Escape", isComposing: false, keyCode: 229 }),
      );
    });

    expect(result.current.editingName).toBe(true);
    expect(result.current.nameDraft).toBe("あたらしいなまえ");
  });

  it("commits exactly once on an ordinary Enter that is not an IME commit keystroke", async () => {
    const account = { ...sampleAccounts[1], name: "FreshRSS" };
    renameAccountMock.mockResolvedValue(Result.succeed({ ...account, name: "Renamed Account" }));
    const { result } = renderHook(() =>
      useAccountDetailNameEditor({
        account,
        queryClient: createTestQueryClient(),
        t,
      }),
    );

    act(() => {
      result.current.startEditingName();
      result.current.setNameDraft("Renamed Account");
    });
    act(() => {
      result.current.handleNameKeyDown(createImeCommitKeyboardEvent({ key: "Enter", isComposing: false, keyCode: 13 }));
    });

    await waitFor(() => expect(result.current.editingName).toBe(false));

    expect(renameAccountMock).toHaveBeenCalledTimes(1);
    expect(renameAccountMock).toHaveBeenCalledWith(account.id, "Renamed Account");
  });
});

// createInputKeyboardEvent (tests/helpers/typed-test-factories.ts) does not carry keyCode, so this
// local factory builds the same shape with the legacy IME commit keyCode included.
function createImeCommitKeyboardEvent({
  key,
  isComposing,
  keyCode,
}: {
  key: "Enter" | "Escape";
  isComposing: boolean;
  keyCode?: number;
}): KeyboardEvent<HTMLInputElement> {
  return {
    key,
    preventDefault: vi.fn(),
    nativeEvent: { isComposing, keyCode },
  } as unknown as KeyboardEvent<HTMLInputElement>;
}

function setInputRef(ref: RefObject<HTMLInputElement | null>, input: HTMLInputElement): void {
  Object.defineProperty(ref, "current", {
    configurable: true,
    value: input,
  });
}

function stubWindowGlobal(key: "requestAnimationFrame" | "cancelAnimationFrame", value: unknown): void {
  Object.defineProperty(window, key, {
    configurable: true,
    value,
  });
  vi.stubGlobal(key, value);
}
