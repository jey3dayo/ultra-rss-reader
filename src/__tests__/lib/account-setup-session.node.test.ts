import { beforeEach, describe, expect, it } from "vite-plus/test";
import type { AccountSetupSessionOwner } from "@/lib/account/account-setup-session.types";
import { useUiStore } from "@/stores/ui-store";

function startAccountSetup(accountId: string, owner: AccountSetupSessionOwner): number {
  const attemptId = useUiStore.getState().startAccountSetup(accountId, owner);
  expect(attemptId).not.toBeNull();
  if (attemptId === null) {
    throw new Error("Expected account setup to start");
  }
  return attemptId;
}

function getAccountSetupSession() {
  const session = useUiStore.getState().accountSetupSession;
  if (session === null) {
    throw new Error("Expected an account setup session");
  }
  return session;
}

describe("account setup session", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("locks verification to the add-account owner until a created account session starts", () => {
    useUiStore.getState().startAccountSetupVerification();

    const verifyingSession = getAccountSetupSession();
    expect(verifyingSession).toMatchObject({
      owner: "add-account",
      state: "verifying",
    });

    useUiStore.getState().markAccountSetupFailed("acc-new", verifyingSession.attemptId, "Sync failed");
    useUiStore.getState().markAccountSetupSucceeded("acc-new", verifyingSession.attemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual(verifyingSession);

    const attemptId = startAccountSetup("acc-new", "add-account");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-new",
      owner: "add-account",
      state: "syncing",
    });
  });

  it("keeps account setup status updates scoped to the owning account", () => {
    const attemptId = startAccountSetup("acc-1", "account-detail");

    useUiStore.getState().markAccountSetupFailed("acc-2", attemptId, "Wrong account");
    useUiStore.getState().markAccountSetupSucceeded("acc-2", attemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-1",
      owner: "account-detail",
      state: "syncing",
    });

    useUiStore.getState().markAccountSetupFailed("acc-1", attemptId, "Retry available");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-1",
      owner: "account-detail",
      state: "failed",
      errorMessage: "Retry available",
    });
  });

  it("starts a new attempt with the explicit owner on retry and clears on cancel", () => {
    const firstAttemptId = startAccountSetup("acc-1", "add-account");
    useUiStore.getState().markAccountSetupFailed("acc-1", firstAttemptId, "Initial sync failed");

    const retryAttemptId = startAccountSetup("acc-1", "add-account");

    expect(retryAttemptId).not.toBe(firstAttemptId);
    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: retryAttemptId,
      accountId: "acc-1",
      owner: "add-account",
      state: "syncing",
    });

    useUiStore.getState().clearAccountSetup();

    expect(useUiStore.getState().accountSetupSession).toBeNull();
  });

  it("ignores delayed mark actions from an older attempt after a retry starts", () => {
    const firstAttemptId = startAccountSetup("acc-1", "account-detail");
    useUiStore.getState().markAccountSetupFailed("acc-1", firstAttemptId, "first failure");
    const retryAttemptId = startAccountSetup("acc-1", "account-detail");

    useUiStore.getState().markAccountSetupFailed("acc-1", firstAttemptId, "late failure");
    useUiStore.getState().markAccountSetupSucceeded("acc-1", firstAttemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: retryAttemptId,
      accountId: "acc-1",
      owner: "account-detail",
      state: "syncing",
    });

    useUiStore.getState().markAccountSetupSucceeded("acc-1", retryAttemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: retryAttemptId,
      accountId: "acc-1",
      owner: "account-detail",
      state: "succeeded",
    });
  });

  it("ignores delayed mark actions from an attempt cleared before a new session starts", () => {
    const firstAttemptId = startAccountSetup("acc-1", "account-detail");
    useUiStore.getState().clearAccountSetup();
    const secondAttemptId = startAccountSetup("acc-1", "account-detail");

    useUiStore.getState().markAccountSetupFailed("acc-1", firstAttemptId, "late failure");
    useUiStore.getState().markAccountSetupSucceeded("acc-1", firstAttemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: secondAttemptId,
      accountId: "acc-1",
      owner: "account-detail",
      state: "syncing",
    });
  });

  it("does not let a double start overwrite an in-flight account setup session", () => {
    const firstAttemptId = startAccountSetup("acc-1", "add-account");

    expect(useUiStore.getState().startAccountSetup("acc-1", "add-account")).toBeNull();
    expect(useUiStore.getState().startAccountSetup("acc-2", "account-detail")).toBeNull();

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: firstAttemptId,
      accountId: "acc-1",
      owner: "add-account",
      state: "syncing",
    });
  });

  it("ignores blank account ids for account setup state changes", () => {
    expect(useUiStore.getState().startAccountSetup("   ", "account-detail")).toBeNull();
    useUiStore.getState().markAccountSetupFailed("   ", 0, "Blank failure");
    useUiStore.getState().markAccountSetupSucceeded("   ", 0);

    expect(useUiStore.getState().accountSetupSession).toBeNull();

    const attemptId = startAccountSetup("acc-1", "add-account");

    expect(useUiStore.getState().startAccountSetup("   ", "account-detail")).toBeNull();
    useUiStore.getState().markAccountSetupFailed("   ", attemptId, "Blank failure");
    useUiStore.getState().markAccountSetupSucceeded("   ", attemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-1",
      owner: "add-account",
      state: "syncing",
    });
  });

  it("trims account ids before starting or updating account setup sessions", () => {
    const firstAttemptId = startAccountSetup("  acc-trimmed  ", "account-detail");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: firstAttemptId,
      accountId: "acc-trimmed",
      owner: "account-detail",
      state: "syncing",
    });

    useUiStore.getState().markAccountSetupFailed("  acc-trimmed  ", firstAttemptId, "Sync failed");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: firstAttemptId,
      accountId: "acc-trimmed",
      owner: "account-detail",
      state: "failed",
      errorMessage: "Sync failed",
    });

    const retryAttemptId = startAccountSetup("  acc-trimmed  ", "account-detail");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: retryAttemptId,
      accountId: "acc-trimmed",
      owner: "account-detail",
      state: "syncing",
    });

    useUiStore.getState().markAccountSetupSucceeded("  acc-trimmed  ", retryAttemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: retryAttemptId,
      accountId: "acc-trimmed",
      owner: "account-detail",
      state: "succeeded",
    });
  });
});
