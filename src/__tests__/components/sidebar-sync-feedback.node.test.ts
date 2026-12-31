import { sampleAccounts } from "@tests/helpers/fixtures";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { resolveSidebarSyncFeedbackMessage } from "@/components/reader/sidebar-sync-feedback";
import { formatAccountSyncRetryTime } from "@/lib/account/account-sync-status-format";
import {
  buildManualSyncFailureToast,
  createFetchErrorsToastAction,
  createSyncFeedbackToastActions,
} from "@/lib/actions";
import i18n from "@/lib/i18n";
import { queryClient } from "@/lib/query/query-client";
import { queryKeys } from "@/lib/query/query-invalidation";
import { createSettingsDirtyStateRegistry } from "@/lib/settings/settings-dirty-state-registry";
import type { SyncFeedback } from "@/lib/sync/sync-result-feedback";
import { useUiStore } from "@/stores/ui-store";

function getSidebarT() {
  return i18n.getFixedT(i18n.language, "sidebar");
}

describe("sidebar-sync-feedback", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    queryClient.clear();
  });

  it("formats scheduled retry feedback with the localized retry time", () => {
    const feedback: SyncFeedback = {
      kind: "retry-scheduled",
      accounts: "FreshRSS",
      retryAt: "2026-04-13T03:15:00Z",
      detail: null,
      remainingWarningCount: 0,
    };
    const retryTime = formatAccountSyncRetryTime(feedback.retryAt, i18n.language);

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      retryTime
        ? `Background sync failed for FreshRSS. Retrying at ${retryTime}.`
        : "Background sync failed for FreshRSS. Retrying soon.",
    );
  });

  it("omits the redundant retry detail when background_sync_retry_scheduled is the only warning", async () => {
    await i18n.changeLanguage("ja");
    const feedback: SyncFeedback = {
      kind: "retry-scheduled",
      accounts: "FreshRSS",
      retryAt: "2026-04-13T03:15:00Z",
      detail: { type: "background_sync_retry_scheduled", account_name: "FreshRSS" },
      remainingWarningCount: 0,
    };
    const retryTime = formatAccountSyncRetryTime(feedback.retryAt, i18n.language);

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      retryTime
        ? `FreshRSS の自動同期に失敗しました。${retryTime} に再試行します`
        : "FreshRSS の自動同期に失敗しました。まもなく再試行します",
    );
  });

  it("shows concise credential access guidance without repeating the account name", async () => {
    await i18n.changeLanguage("ja");
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "FreshRss",
      detail: { type: "credential_access_required", account_name: "FreshRss" },
      remainingWarningCount: 0,
      requiresAccountSettings: true,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "「FreshRss」は認証情報へのアクセス許可が必要です。アカウント設定で接続を確認してください",
    );
  });

  it("formats warning feedback with the affected account list", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "FreshRSS, Local",
      detail: null,
      remainingWarningCount: 0,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "Sync completed with warnings for FreshRSS, Local.",
    );
  });

  it("shows a concise localized summary for local feed failures", async () => {
    await i18n.changeLanguage("ja");
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "ローカル",
      detail: null,
      remainingWarningCount: 0,
      localFeedSyncFailureCount: 3,
      localFeedSyncFailureAccountId: "local-account",
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe("一部のフィードを更新できませんでした");
  });

  it("names the only failed local feed instead of counting it", async () => {
    await i18n.changeLanguage("ja");
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "ローカル",
      detail: null,
      remainingWarningCount: 0,
      localFeedSyncFailureCount: 1,
      localFeedSyncFailureFeedTitle: "テックブログ",
      localFeedSyncFailureAccountId: "local-account",
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe("「テックブログ」を更新できませんでした");
  });

  it("keeps other warning feedback and adds the uncounted failed feed summary", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "Local",
      detail: { type: "feed_skipped_entries", feed_title: "News", count: 2 },
      remainingWarningCount: 0,
      localFeedSyncFailureCount: 9,
      localFeedSyncFailureAccountId: "local-account",
      otherWarningCount: 1,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "Sync completed with warnings for Local. 'News' skipped 2 entries. Some feeds could not be updated.",
    );
  });

  it("keeps account recovery alongside local feed recovery without offering remote fetch errors", () => {
    const account = { ...sampleAccounts[1], kind: "FreshRss" };
    queryClient.setQueryData(queryKeys.accounts.root, [account]);

    expect(createFetchErrorsToastAction(account.id, "View details")).toBeNull();

    const localAccount = { ...sampleAccounts[0], id: "local-account", kind: "Local" };
    queryClient.setQueryData(queryKeys.accounts.root, [account, localAccount]);
    expect(
      createSyncFeedbackToastActions(
        {
          kind: "partial-failure",
          accounts: account.name,
          localFeedSyncFailureCount: 1,
          localFeedSyncFailureAccountId: localAccount.id,
        },
        { accountSettings: "Account settings", localFeedErrors: "View details" },
      ).map((action) => action.label),
    ).toEqual(["Account settings", "View details", "Diagnostics and logs"]);
  });

  describe("history and logs toast action", () => {
    const labels = { accountSettings: "Account settings", localFeedErrors: "View details" };

    beforeEach(() => {
      useUiStore.setState({ settingsOpen: false, settingsCategory: "general" });
    });

    afterEach(() => {
      useUiStore.setState({ settingsOpen: false, settingsCategory: "general" });
    });

    it("adds the Diagnostics and logs action to warning and error feedback", () => {
      const feedbacks: SyncFeedback[] = [
        { kind: "partial-failure", accounts: "FreshRSS" },
        { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
        { kind: "retry-pending", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
        { kind: "retry-scheduled", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
      ];

      for (const feedback of feedbacks) {
        const actions = createSyncFeedbackToastActions(feedback, labels);
        expect(actions.at(-1)?.label).toBe("Diagnostics and logs");
      }
    });

    it("omits the Diagnostics and logs action for success and already-in-progress feedback", () => {
      expect(createSyncFeedbackToastActions({ kind: "success" }, labels)).toEqual([]);
      expect(createSyncFeedbackToastActions({ kind: "already-in-progress" }, labels)).toEqual([]);
    });

    it("opens the History and Logs category when activated", () => {
      const actions = createSyncFeedbackToastActions(
        { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
        labels,
      );
      const action = actions.find((candidate) => candidate.label === "Diagnostics and logs");

      action?.onClick();

      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(useUiStore.getState().settingsCategory).toBe("history_and_logs");
    });

    it("adds the Diagnostics and logs action to manual sync failure toasts", () => {
      const toast = buildManualSyncFailureToast("boom");
      const action = toast.actions?.find((candidate) => candidate.label === "Diagnostics and logs");

      expect(action).toBeDefined();
      action?.onClick();

      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(useUiStore.getState().settingsCategory).toBe("history_and_logs");
    });

    it("labels the sync failure action in Japanese and opens diagnostics and logs", async () => {
      await i18n.changeLanguage("ja");

      const actions = createSyncFeedbackToastActions(
        { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
        labels,
      );
      const action = actions.at(-1);

      expect(action?.label).toBe("診断とログ");
      action?.onClick();

      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(useUiStore.getState().settingsCategory).toBe("history_and_logs");
    });

    it("keeps dirty settings open instead of switching to Diagnostics and Logs", () => {
      useUiStore.setState({ settingsOpen: true, settingsCategory: "general" });
      const registry = createSettingsDirtyStateRegistry();
      registry.setEntry({ owner: "preferences", dirty: true, pending: false, blockingReason: null });
      try {
        const actions = createSyncFeedbackToastActions(
          { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
          labels,
        );
        actions.find((candidate) => candidate.label === "Diagnostics and logs")?.onClick();

        expect(useUiStore.getState().settingsCategory).toBe("general");
      } finally {
        registry.deleteEntry("preferences");
      }
    });
  });

  it("formats partial failure feedback with the affected account list", () => {
    const feedback: SyncFeedback = {
      kind: "partial-failure",
      accounts: "FreshRSS, Local",
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe("Sync failed for FreshRSS, Local");
  });

  it("appends the localized detail sentence for a single warning", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "FreshRSS",
      detail: { type: "feed_skipped_entries", feed_title: "Tech News", count: 3 },
      remainingWarningCount: 0,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "Sync completed with warnings for FreshRSS. 'Tech News' skipped 3 entries.",
    );
  });

  it("appends the detail sentence plus a remaining-count suffix for multiple warnings", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "FreshRSS",
      detail: { type: "feed_skipped_entries", feed_title: "Tech News", count: 1 },
      remainingWarningCount: 2,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "Sync completed with warnings for FreshRSS. 'Tech News' skipped 1 entry. +2 more issues",
    );
  });

  it("appends a detail sentence for a retry-pending feedback so retry-only warnings keep detail", () => {
    const feedback: SyncFeedback = {
      kind: "retry-pending",
      accounts: "FreshRSS",
      detail: { type: "pending_mutation_retry", mutation: "mark_read" },
      remainingWarningCount: 0,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "Some changes for FreshRSS will retry on the next sync. 'mark as read' will retry on the next sync.",
    );
  });

  it("localizes the mark_read mutation label instead of leaking the raw protocol value", () => {
    const feedback: SyncFeedback = {
      kind: "retry-pending",
      accounts: "FreshRSS",
      detail: { type: "pending_mutation_retry", mutation: "mark_read" },
      remainingWarningCount: 0,
    };

    const message = resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback);

    expect(message).toContain("mark as read");
    expect(message).not.toContain("mark_read");
  });

  it("localizes the mark_read mutation label in Japanese", async () => {
    await i18n.changeLanguage("ja");
    const feedback: SyncFeedback = {
      kind: "retry-pending",
      accounts: "FreshRSS",
      detail: { type: "pending_mutation_retry", mutation: "mark_read" },
      remainingWarningCount: 0,
    };

    const message = resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback);

    expect(message).toContain("既読にする");
    expect(message).not.toContain("mark_read");
  });

  it("falls back to the raw mutation value when it is not a known label", () => {
    const feedback: SyncFeedback = {
      kind: "retry-pending",
      accounts: "FreshRSS",
      detail: { type: "pending_mutation_retry", mutation: "some_future_mutation" },
      remainingWarningCount: 0,
    };

    const message = resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback);

    expect(message).toContain("some_future_mutation");
  });

  it("localizes the import operation label instead of leaking the raw operation value", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "Local",
      detail: { type: "local_account_sync_operation_failed", operation: "import", message: "boom" },
      remainingWarningCount: 0,
    };

    const message = resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback);

    expect(message).toContain("Local sync import failed");
  });

  it("falls back to the raw operation value when it is not a known label", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "Local",
      detail: { type: "local_account_sync_operation_failed", operation: "some_future_operation", message: "boom" },
      remainingWarningCount: 0,
    };

    const message = resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback);

    expect(message).toContain("some_future_operation");
  });

  it("localizes the detail sentence in Japanese", async () => {
    await i18n.changeLanguage("ja");
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "FreshRSS",
      detail: { type: "feed_skipped_entries", feed_title: "Tech News", count: 3 },
      remainingWarningCount: 0,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "FreshRSS の同期で問題が見つかりました。「Tech News」で 3 件の記事をスキップしました",
    );
  });

  it("omits the detail sentence when every warning normalized to a null detail", () => {
    const feedback: SyncFeedback = {
      kind: "warnings",
      accounts: "FreshRSS",
      detail: null,
      remainingWarningCount: 0,
    };

    expect(resolveSidebarSyncFeedbackMessage(getSidebarT(), feedback)).toBe(
      "Sync completed with warnings for FreshRSS.",
    );
  });
});
