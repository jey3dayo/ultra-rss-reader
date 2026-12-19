import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelPendingUpdate,
  isUpdatePending,
  resetPendingUpdateForTests,
  retryPendingUpdate,
  startPendingUpdate,
} from "@/hooks/updater/updater-pending-coordinator";
import { useUpdaterPendingStore } from "@/hooks/updater/updater-pending-store";
import { useUiStore } from "@/stores/ui-store";

describe("pending updater coordinator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useUiStore.setState({ syncProgress: { ...useUiStore.getState().syncProgress, active: true } });
  });
  afterEach(() => {
    resetPendingUpdateForTests();
    vi.useRealTimers();
  });
  it("retries a failed command directly when no retry callback is registered", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ type: "failed", reason: "offline" })
      .mockResolvedValue({ type: "done" });
    startPendingUpdate({ kind: "restart", version: "1", run });
    await vi.advanceTimersByTimeAsync(0);
    expect(useUpdaterPendingStore.getState().pending).toMatchObject({ status: "failed", reason: "offline" });
    expect(isUpdatePending()).toBe(false);

    retryPendingUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("idle");
  });

  it("clears a thrown command failure before handing retry to the callback", async () => {
    const run = vi.fn().mockRejectedValue(new Error("IPC closed"));
    const onRetry = vi.fn(() => useUpdaterPendingStore.getState().pending.status);
    startPendingUpdate({ kind: "restart", version: "1", run, onRetry });
    await vi.advanceTimersByTimeAsync(0);
    expect(useUpdaterPendingStore.getState().pending).toMatchObject({ status: "failed", reason: "IPC closed" });

    retryPendingUpdate();
    expect(onRetry).toHaveReturnedWith("idle");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("clears a blocked command and notifies the caller", async () => {
    const run = vi.fn().mockResolvedValue({ type: "blocked" });
    const onBlocked = vi.fn();
    startPendingUpdate({ kind: "restart", version: "1", run, onBlocked });
    await vi.advanceTimersByTimeAsync(0);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("idle");
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it("defers an initially busy update and ignores competing starts while waiting and attempting", async () => {
    const run = vi.fn().mockResolvedValue({ type: "done" });
    const competing = vi.fn();
    startPendingUpdate({ kind: "restart", version: "1", run }, true);
    expect(isUpdatePending()).toBe(true);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("waiting");
    startPendingUpdate({ kind: "restart", version: "2", run: competing });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).not.toHaveBeenCalled();

    useUiStore.setState({ syncProgress: { ...useUiStore.getState().syncProgress, active: false } });
    expect(isUpdatePending()).toBe(true);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("attempting");
    startPendingUpdate({ kind: "restart", version: "2", run: competing });
    await vi.advanceTimersByTimeAsync(0);
    expect(competing).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    expect(isUpdatePending()).toBe(false);
  });

  it("preserves cancellation across toast changes and ignores later triggers", async () => {
    const run = vi.fn().mockResolvedValue({ type: "busy" });
    const onCancel = vi.fn();
    startPendingUpdate({ kind: "restart", version: "1", run, onCancel });
    await vi.advanceTimersByTimeAsync(0);
    useUiStore.getState().showToast("another notification");
    useUiStore.getState().clearToast();
    expect(useUpdaterPendingStore.getState().pending.status).toBe("waiting");
    cancelPendingUpdate();
    useUiStore.setState({ syncProgress: { ...useUiStore.getState().syncProgress, active: false } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
  it("does not retry while sync is active and retries once on completion", async () => {
    const run = vi.fn().mockResolvedValueOnce({ type: "busy" }).mockResolvedValue({ type: "done" });
    startPendingUpdate({ kind: "restart", version: "1", run });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(1);
    useUiStore.setState({ syncProgress: { ...useUiStore.getState().syncProgress, active: false } });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("idle");
  });
  it("ignores results after reset and locks cancellation while issuing a command", async () => {
    let finish: ((value: { type: "busy" }) => void) | undefined;
    const run = vi.fn(
      () =>
        new Promise<{ type: "busy" }>((resolve) => {
          finish = resolve;
        }),
    );
    const onCancel = vi.fn();
    startPendingUpdate({ kind: "restart", version: "1", run, onCancel });
    cancelPendingUpdate();
    expect(useUpdaterPendingStore.getState().pending.status).toBe("attempting");
    expect(onCancel).not.toHaveBeenCalled();
    resetPendingUpdateForTests();
    finish?.({ type: "busy" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("idle");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
