import { beforeAll, describe, expect, it } from "vite-plus/test";
import type { AccountSyncWarning, AccountSyncWarningDetail } from "@/api/schemas/sync-result";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import {
  buildSyncFeedbackToast,
  getSyncWarningDetailTranslationKey,
  resolveSyncFeedbackMessage,
  summarizeSyncResult,
  summarizeSyncWarnings,
} from "@/lib/sync/sync-result-feedback";

const jaPublicCopy = {
  unknownAccountLabel: "不明なアカウント",
  actionOwnerLabels: {
    credential: "認証情報",
    feed: "フィード",
    scheduler: "スケジューラー",
  },
};

describe("sync-result-feedback", () => {
  it("summarizes an already-running sync", () => {
    expect(
      summarizeSyncResult({
        synced: false,
        total: 0,
        succeeded: 0,
        failed: [],
        warnings: [],
      }),
    ).toEqual({ kind: "already-in-progress" });
  });

  it("prefers partial failure over warnings and deduplicates account names", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 3,
        succeeded: 1,
        failed: [
          { account_id: "acc-1", account_name: "FreshRSS", message: "boom" },
          {
            account_id: "acc-2",
            account_name: "FreshRSS",
            message: "boom again",
          },
        ],
        warnings: [{ account_id: "acc-3", detail: null, account_name: "Local", message: "warn" }],
      }),
    ).toEqual({ kind: "partial-failure", accounts: "FreshRSS" });
  });

  it("keeps failed accounts primary while adding mixed local feed warning metadata", () => {
    const feedback = summarizeSyncResult({
      synced: true,
      total: 2,
      succeeded: 0,
      failed: [{ account_id: "remote-1", account_name: "FreshRSS", message: "authentication failed" }],
      warnings: [
        {
          account_id: "local-1",
          account_name: "Local",
          message: "feed fetch failed",
          detail: { type: "local_feed_sync_failed", feed_title: "News", message: "feed fetch failed" },
        },
        {
          account_id: "local-1",
          account_name: "Local",
          message: "another feed fetch failed",
          detail: { type: "local_feed_sync_failed", feed_title: "Tech", message: "another feed fetch failed" },
        },
        {
          account_id: "other-1",
          account_name: "Other Reader",
          message: "some entries were skipped",
          detail: { type: "account_skipped_entries", account_name: "Other Reader", count: 1 },
        },
      ],
    });

    expect(feedback).toEqual({
      kind: "partial-failure",
      accounts: "FreshRSS",
      accountName: "FreshRSS",
      accountSettingsAccountId: "remote-1",
      localFeedSyncFailureCount: 2,
      localFeedSyncFailureAccountId: "local-1",
      otherWarningCount: 1,
    });
    expect(
      resolveSyncFeedbackMessage(feedback, {
        alreadyInProgress: "already running",
        partialFailure: (accounts) => `partial:${accounts}`,
        retryScheduled: (accounts) => `scheduled:${accounts}`,
        retryPending: (accounts) => `pending:${accounts}`,
        warnings: (accounts) => `warnings:${accounts}`,
        localFeedSyncFailures: { one: (feedTitle) => `local-feed-failure:${feedTitle}`, some: "local-feed-failures" },
        success: "done",
      }),
    ).toBe("partial:FreshRSS local-feed-failures");
  });

  it("shows duplicate failed account names once", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 4,
        succeeded: 1,
        failed: [
          { account_id: "acc-1", account_name: "FreshRSS", message: "boom" },
          {
            account_id: "acc-2",
            account_name: "FreshRSS",
            message: "boom again",
          },
          { account_id: "acc-3", account_name: "Local", message: "local boom" },
          {
            account_id: "acc-4",
            account_name: "Local",
            message: "local boom again",
          },
        ],
        warnings: [],
      }),
    ).toEqual({ kind: "partial-failure", accounts: "FreshRSS, Local" });
  });

  it("uses public fallback copy for blank failed account names while preserving duplicate name dedupe", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 4,
        succeeded: 0,
        failed: [
          { account_id: "acc-1", account_name: "FreshRSS", message: "boom" },
          { account_id: "acc-2", account_name: "", message: "missing name" },
          { account_id: "acc-3", account_name: "   ", message: "blank name" },
          {
            account_id: "acc-4",
            account_name: "FreshRSS",
            message: "boom again",
          },
        ],
        warnings: [],
      }),
    ).toEqual({
      kind: "partial-failure",
      accounts: "FreshRSS, Unknown account",
    });
  });

  it("trims failed account names before projecting them to feedback text", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 3,
        succeeded: 0,
        failed: [
          {
            account_id: "acc-1",
            account_name: "  FreshRSS  ",
            message: "boom",
          },
          {
            account_id: "acc-2",
            account_name: "FreshRSS",
            message: "boom again",
          },
          {
            account_id: "acc-3",
            account_name: "  Local",
            message: "local boom",
          },
        ],
        warnings: [],
      }),
    ).toEqual({ kind: "partial-failure", accounts: "FreshRSS, Local" });
  });

  it("summarizes warning-only sync results", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 2,
        succeeded: 2,
        failed: [],
        warnings: [
          { account_id: "acc-1", detail: null, account_name: "FreshRSS", message: "warn 1" },
          { account_id: "acc-2", detail: null, account_name: "Local", message: "warn 2" },
        ],
      }),
    ).toEqual({ kind: "warnings", accounts: "FreshRSS, Local", detail: null, remainingWarningCount: 0 });
  });

  it("counts failed local feeds without exposing their raw detail as the warning summary", () => {
    const feedback = summarizeSyncWarnings([
      {
        account_id: "local",
        account_name: "Local",
        message: "large raw backend diagnostic",
        detail: {
          type: "local_feed_sync_failed",
          feed_title: "News",
          message: "large raw backend diagnostic",
        },
      },
      {
        account_id: "local",
        account_name: "Local",
        message: "another backend diagnostic",
        detail: {
          type: "local_feed_sync_failed",
          feed_title: "Tech",
          message: "another backend diagnostic",
        },
      },
    ]);

    expect(feedback).toMatchObject({
      kind: "warnings",
      localFeedSyncFailureCount: 2,
      localFeedSyncFailureAccountId: "local",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("names the feed when exactly one local feed failed and states no count otherwise", () => {
    const localFeedFailure = (feedTitle: string): AccountSyncWarning => ({
      account_id: "local",
      account_name: "Local",
      message: "feed fetch failed",
      detail: { type: "local_feed_sync_failed", feed_title: feedTitle, message: "feed fetch failed" },
    });
    const messages = {
      alreadyInProgress: "already running",
      partialFailure: (accounts: string) => `partial:${accounts}`,
      retryScheduled: (accounts: string) => `scheduled:${accounts}`,
      retryPending: (accounts: string) => `pending:${accounts}`,
      warnings: (accounts: string) => `warnings:${accounts}`,
      localFeedSyncFailures: { one: (feedTitle: string) => `couldn't update ${feedTitle}`, some: "some feeds failed" },
      success: "done",
    };

    const single = summarizeSyncWarnings([localFeedFailure("News")]);
    const multiple = summarizeSyncWarnings([localFeedFailure("News"), localFeedFailure("Tech")]);
    const untitled = summarizeSyncWarnings([localFeedFailure("   ")]);

    expect(single).toMatchObject({ localFeedSyncFailureCount: 1, localFeedSyncFailureFeedTitle: "News" });
    expect(resolveSyncFeedbackMessage(single, messages)).toBe("couldn't update News");
    expect(multiple).not.toHaveProperty("localFeedSyncFailureFeedTitle");
    expect(resolveSyncFeedbackMessage(multiple, messages)).toBe("some feeds failed");
    expect(untitled).not.toHaveProperty("localFeedSyncFailureFeedTitle");
    expect(resolveSyncFeedbackMessage(untitled, messages)).toBe("some feeds failed");
  });

  it("preserves retry warning semantics and detail alongside failed local feeds", () => {
    const feedback = summarizeSyncWarnings([
      {
        account_id: "local",
        account_name: "Local",
        message: "large raw backend diagnostic",
        detail: {
          type: "local_feed_sync_failed",
          feed_title: "News",
          message: "large raw backend diagnostic",
        },
      },
      {
        account_id: "remote",
        account_name: "FreshRSS",
        message: "will retry next sync",
        kind: "retry_pending",
        detail: { type: "pending_mutation_retry", mutation: "mark_read" },
      },
    ]);

    expect(feedback).toMatchObject({
      kind: "retry-pending",
      localFeedSyncFailureCount: 1,
      localFeedSyncFailureFeedTitle: "News",
      detail: { type: "pending_mutation_retry", mutation: "mark_read" },
      remainingWarningCount: 0,
    });
  });

  it("excludes failed local feeds from the remaining count for another warning detail", () => {
    const failedFeeds: AccountSyncWarning[] = Array.from({ length: 9 }, (_, index) => ({
      account_id: "local",
      account_name: "Local",
      message: `feed failure ${index}`,
      detail: {
        type: "local_feed_sync_failed",
        feed_title: `Feed ${index}`,
        message: `feed failure ${index}`,
      },
    }));
    const feedback = summarizeSyncWarnings([
      ...failedFeeds,
      {
        account_id: "remote",
        account_name: "FreshRSS",
        message: "skipped entries",
        detail: { type: "feed_skipped_entries", feed_title: "News", count: 2 },
      },
    ]);

    expect(feedback).toMatchObject({
      kind: "warnings",
      localFeedSyncFailureCount: 9,
      otherWarningCount: 1,
      detail: { type: "feed_skipped_entries", feed_title: "News", count: 2 },
      remainingWarningCount: 0,
    });
  });

  it("deduplicates account names for warning-only sync results", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 2,
        succeeded: 2,
        failed: [],
        warnings: [
          { account_id: "acc-1", detail: null, account_name: "FreshRSS", message: "warn 1" },
          { account_id: "acc-2", detail: null, account_name: "FreshRSS", message: "warn 2" },
        ],
      }),
    ).toEqual({ kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 });
  });

  it("keeps warning aggregation distinct by account and action owner", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 4,
        succeeded: 4,
        failed: [],
        warnings: [
          {
            account_id: "acc-1",
            detail: null,
            account_name: "FreshRSS",
            action_owner: "feed",
            message: "Feed skipped",
          },
          {
            account_id: "acc-1",
            detail: null,
            account_name: "FreshRSS",
            action_owner: "feed",
            message: "Feed skipped",
          },
          {
            account_id: "acc-1",
            detail: null,
            account_name: "FreshRSS",
            action_owner: "credential",
            message: "Credential refresh failed",
          },
          {
            account_id: "scheduler",
            detail: null,
            account_name: "Scheduler",
            action_owner: "scheduler",
            message: "Background scheduler skipped",
          },
        ],
      }),
    ).toEqual({
      kind: "warnings",
      accounts: "FreshRSS (feed), FreshRSS (credentials), Scheduler (retryable)",
      requiresAccountSettings: true,
      accountSettingsAccountId: "acc-1",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("keeps failed aggregation distinct for feed-level and credential errors", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 3,
        succeeded: 1,
        failed: [
          {
            account_id: "acc-1",
            account_name: "FreshRSS",
            action_owner: "feed",
            message: "Feed failed",
          },
          {
            account_id: "acc-1",
            account_name: "FreshRSS",
            action_owner: "credential",
            message: "Credential failed",
          },
          {
            account_id: "acc-1",
            account_name: "FreshRSS",
            action_owner: "feed",
            message: "Another feed failed",
          },
        ],
        warnings: [],
      }),
    ).toEqual({
      kind: "partial-failure",
      accounts: "FreshRSS (feed), FreshRSS (credentials)",
      accountName: "FreshRSS",
      accountSettingsAccountId: "acc-1",
    });
  });

  it("labels a manual retryable failure as retryable without promising a scheduled retry", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 1,
        succeeded: 0,
        failed: [
          {
            account_id: "acc-1",
            account_name: "FreshRSS",
            action_owner: "scheduler",
            message: "Network error",
          },
        ],
        warnings: [],
      }),
    ).toEqual({
      kind: "partial-failure",
      accounts: "FreshRSS (retryable)",
      accountName: "FreshRSS",
    });
  });

  it("truncates long warning account lists after grouping by action owner", () => {
    expect(
      summarizeSyncWarnings([
        { account_id: "acc-1", detail: null, account_name: "Account 1", message: "warn 1" },
        {
          account_id: "acc-2",
          detail: null,
          account_name: "Account 2",
          action_owner: "feed",
          message: "warn 2",
        },
        { account_id: "acc-3", detail: null, account_name: "Account 3", message: "warn 3" },
        {
          account_id: "acc-4",
          detail: null,
          account_name: "Account 4",
          action_owner: "credential",
          message: "warn 4",
        },
        { account_id: "acc-5", detail: null, account_name: "Account 5", message: "warn 5" },
      ]),
    ).toEqual({
      kind: "warnings",
      accounts: "Account 1, Account 2 (feed), Account 3, Account 4 (credentials) +1 more",
      requiresAccountSettings: true,
      accountSettingsAccountId: "acc-4",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("keeps many-account failure order stable and caps visible labels", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 6,
        succeeded: 0,
        failed: [
          {
            account_id: "acc-1",
            account_name: "Auth Account",
            action_owner: "credential",
            message: "auth",
          },
          {
            account_id: "acc-2",
            account_name: "Parse Feed",
            action_owner: "feed",
            message: "parse",
          },
          {
            account_id: "acc-3",
            account_name: "Account 3",
            message: "account",
          },
          {
            account_id: "acc-2",
            account_name: "Parse Feed",
            action_owner: "feed",
            message: "parse again",
          },
          {
            account_id: "acc-4",
            account_name: "Account 4",
            message: "account 4",
          },
          {
            account_id: "acc-5",
            account_name: "Account 5",
            message: "account 5",
          },
        ],
        warnings: [
          {
            account_id: "acc-warning",
            detail: null,
            account_name: "Warning",
            message: "warn",
          },
        ],
      }),
    ).toEqual({
      kind: "partial-failure",
      accounts: "Auth Account (credentials), Parse Feed (feed), Account 3, Account 4 +1 more",
    });
  });

  it("prefers retry-pending when warnings include a queued retry", () => {
    expect(
      summarizeSyncResult({
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [
          {
            account_id: "acc-1",
            detail: null,
            account_name: "FreshRSS",
            message: "Retry later",
            kind: "retry_pending",
          },
        ],
      }),
    ).toEqual({
      kind: "retry-pending",
      accounts: "FreshRSS",
      accountName: "FreshRSS",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("keeps provider remote entry ids out of public warning copy", () => {
    expect(
      summarizeSyncWarnings([
        {
          account_id: "acc-1",
          detail: null,
          account_name: "FreshRSS",
          action_owner: "feed",
          kind: "retry_pending",
          message: "Pending mutation for remote_entry_id=https://reader.example.test/token/secret-entry-id",
        },
      ]),
    ).toEqual({
      kind: "retry-pending",
      accounts: "FreshRSS (feed)",
      accountName: "FreshRSS",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("uses supplied public copy for unknown accounts and action owner labels", () => {
    expect(
      summarizeSyncWarnings(
        [
          {
            account_id: "acc-1",
            detail: null,
            account_name: "",
            action_owner: "credential",
            message: "Credential refresh failed",
          },
          {
            account_id: "acc-2",
            detail: null,
            account_name: "FreshRSS",
            action_owner: "feed",
            message: "Feed skipped",
          },
          {
            account_id: "scheduler",
            detail: null,
            account_name: "Scheduler",
            action_owner: "scheduler",
            message: "Background scheduler skipped",
          },
        ],
        jaPublicCopy,
      ),
    ).toEqual({
      kind: "warnings",
      accounts: "不明なアカウント (認証情報), FreshRSS (フィード), Scheduler (スケジューラー)",
      requiresAccountSettings: true,
      accountSettingsAccountId: "acc-1",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("summarizes warning payloads for event-driven retry notifications", () => {
    expect(
      summarizeSyncWarnings([
        {
          account_id: "acc-1",
          detail: null,
          account_name: "FreshRSS",
          message: "Retry later",
          kind: "retry_pending",
        },
        { account_id: "acc-2", detail: null, account_name: "Local", message: "warn 2" },
      ]),
    ).toEqual({ kind: "retry-pending", accounts: "FreshRSS, Local", detail: null, remainingWarningCount: 0 });
  });

  it("keeps empty warning output copy unchanged", () => {
    expect(summarizeSyncWarnings([])).toEqual({
      kind: "warnings",
      accounts: "",
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("prefers scheduled retries over other warning kinds", () => {
    expect(
      summarizeSyncWarnings([
        {
          account_id: "acc-1",
          detail: null,
          account_name: "FreshRSS",
          message: "Retry scheduled",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:15:00Z",
          retry_in_seconds: 120,
        },
        {
          account_id: "acc-2",
          detail: null,
          account_name: "Local",
          message: "Retry later",
          kind: "retry_pending",
        },
      ]),
    ).toEqual({
      kind: "retry-scheduled",
      accounts: "FreshRSS, Local",
      retryAt: "2026-04-13T03:15:00Z",
      retryInSeconds: 120,
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("chooses the earliest scheduled retry warning", () => {
    expect(
      summarizeSyncWarnings([
        {
          account_id: "acc-1",
          detail: null,
          account_name: "FreshRSS",
          message: "Retry later",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:20:00Z",
          retry_in_seconds: 300,
        },
        {
          account_id: "acc-2",
          detail: null,
          account_name: "Local",
          message: "Retry sooner",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:16:00Z",
          retry_in_seconds: 60,
        },
      ]),
    ).toEqual({
      kind: "retry-scheduled",
      accounts: "FreshRSS, Local",
      retryAt: "2026-04-13T03:16:00Z",
      retryInSeconds: 60,
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("keeps scheduled retry output copy unchanged across multiple timestamps", () => {
    const feedback = summarizeSyncWarnings([
      {
        account_id: "acc-1",
        detail: null,
        account_name: "FreshRSS",
        message: "Retry later",
        kind: "retry_scheduled",
        retry_at: "2026-04-13T03:20:00Z",
        retry_in_seconds: 300,
      },
      {
        account_id: "acc-2",
        detail: null,
        account_name: "Local",
        message: "Retry sooner",
        kind: "retry_scheduled",
        retry_at: "2026-04-13T03:16:00Z",
        retry_in_seconds: 60,
      },
    ]);

    expect(
      resolveSyncFeedbackMessage(feedback, {
        alreadyInProgress: "already running",
        partialFailure: (accounts) => `partial:${accounts}`,
        retryScheduled: (accounts, retryAt, retryInSeconds) => `scheduled:${accounts}:${retryAt}:${retryInSeconds}`,
        retryPending: (accounts) => `pending:${accounts}`,
        warnings: (accounts) => `warnings:${accounts}`,
        success: "done",
      }),
    ).toBe("scheduled:FreshRSS, Local:2026-04-13T03:16:00Z:60");
  });

  it("keeps first scheduled retry output copy when retry seconds are equal", () => {
    const feedback = summarizeSyncWarnings([
      {
        account_id: "acc-1",
        detail: null,
        account_name: "FreshRSS",
        message: "Retry first",
        kind: "retry_scheduled",
        retry_at: "2026-04-13T03:16:00Z",
        retry_in_seconds: 60,
      },
      {
        account_id: "acc-2",
        detail: null,
        account_name: "Local",
        message: "Retry same time",
        kind: "retry_scheduled",
        retry_at: "2026-04-13T03:17:00Z",
        retry_in_seconds: 60,
      },
    ]);

    expect(
      resolveSyncFeedbackMessage(feedback, {
        alreadyInProgress: "already running",
        partialFailure: (accounts) => `partial:${accounts}`,
        retryScheduled: (accounts, retryAt, retryInSeconds) => `scheduled:${accounts}:${retryAt}:${retryInSeconds}`,
        retryPending: (accounts) => `pending:${accounts}`,
        warnings: (accounts) => `warnings:${accounts}`,
        success: "done",
      }),
    ).toBe("scheduled:FreshRSS, Local:2026-04-13T03:16:00Z:60");
  });

  it("uses scheduled retry warnings with missing retry seconds after timed warnings", () => {
    expect(
      summarizeSyncWarnings([
        {
          account_id: "acc-1",
          detail: null,
          account_name: "FreshRSS",
          message: "Retry scheduled",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:20:00Z",
        },
        {
          account_id: "acc-2",
          detail: null,
          account_name: "Local",
          message: "Retry sooner",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:17:00Z",
          retry_in_seconds: 90,
        },
      ]),
    ).toEqual({
      kind: "retry-scheduled",
      accounts: "FreshRSS, Local",
      retryAt: "2026-04-13T03:17:00Z",
      retryInSeconds: 90,
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("uses scheduled retry warnings with missing retry seconds last", () => {
    expect(
      summarizeSyncWarnings([
        {
          account_id: "acc-1",
          detail: null,
          account_name: "FreshRSS",
          message: "Retry sooner",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:18:00Z",
          retry_in_seconds: 120,
        },
        {
          account_id: "acc-2",
          detail: null,
          account_name: "Local",
          message: "Retry scheduled",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:17:00Z",
        },
        {
          account_id: "acc-3",
          detail: null,
          account_name: "Other",
          message: "Retry earliest",
          kind: "retry_scheduled",
          retry_at: "2026-04-13T03:16:00Z",
          retry_in_seconds: 60,
        },
      ]),
    ).toEqual({
      kind: "retry-scheduled",
      accounts: "FreshRSS, Local, Other",
      retryAt: "2026-04-13T03:16:00Z",
      retryInSeconds: 60,
      detail: null,
      remainingWarningCount: 0,
    });
  });

  it("resolves retry-scheduled messages with retry metadata", () => {
    expect(
      resolveSyncFeedbackMessage(
        {
          kind: "retry-scheduled",
          accounts: "FreshRSS, Local",
          retryAt: "2026-04-13T03:15:00Z",
          retryInSeconds: 120,
          detail: null,
          remainingWarningCount: 0,
        },
        {
          alreadyInProgress: "already running",
          partialFailure: (accounts) => `partial:${accounts}`,
          retryScheduled: (accounts, retryAt, retryInSeconds) => `scheduled:${accounts}:${retryAt}:${retryInSeconds}`,
          retryPending: (accounts) => `pending:${accounts}`,
          warnings: (accounts) => `warnings:${accounts}`,
          success: "done",
        },
      ),
    ).toBe("scheduled:FreshRSS, Local:2026-04-13T03:15:00Z:120");
  });

  it("resolves success messages without account interpolation", () => {
    expect(
      resolveSyncFeedbackMessage(
        { kind: "success" },
        {
          alreadyInProgress: "already running",
          partialFailure: (accounts) => `partial:${accounts}`,
          retryScheduled: (accounts, retryAt, retryInSeconds) => `scheduled:${accounts}:${retryAt}:${retryInSeconds}`,
          retryPending: (accounts) => `pending:${accounts}`,
          warnings: (accounts) => `warnings:${accounts}`,
          success: "done",
        },
      ),
    ).toBe("done");
  });

  it("resolves partial failure messages with failed account names", () => {
    expect(
      resolveSyncFeedbackMessage(
        { kind: "partial-failure", accounts: "FreshRSS, Local" },
        {
          alreadyInProgress: "already running",
          partialFailure: (accounts) => `partial:${accounts}`,
          retryScheduled: (accounts, retryAt, retryInSeconds) => `scheduled:${accounts}:${retryAt}:${retryInSeconds}`,
          retryPending: (accounts) => `pending:${accounts}`,
          warnings: (accounts) => `warnings:${accounts}`,
          success: "done",
        },
      ),
    ).toBe("partial:FreshRSS, Local");
  });
});

describe("sync warning detail representative selection", () => {
  const feedSkippedWarning: AccountSyncWarning = {
    account_id: "acc-1",
    account_name: "FreshRSS",
    message: "Feed 'Foo' skipped 3 entry item(s) during sync.",
    detail: { type: "feed_skipped_entries", feed_title: "Foo", count: 3 },
  };
  const genericNoDetailWarning: AccountSyncWarning = {
    account_id: "acc-2",
    account_name: "FreshRSS",
    message: "Generic warning without a mapped detail",
    detail: null,
  };
  const retryPendingWarning: AccountSyncWarning = {
    account_id: "acc-3",
    account_name: "FreshRSS",
    message: "Local change 'mark_read' will retry next sync.",
    kind: "retry_pending",
    detail: { type: "pending_mutation_retry", mutation: "mark_read" },
  };
  const retryScheduledWithDetail: AccountSyncWarning = {
    account_id: "acc-4",
    account_name: "FreshRSS",
    message: "Background sync failed and will retry automatically for 'FreshRSS'.",
    kind: "retry_scheduled",
    retry_at: "2026-04-13T03:15:00Z",
    retry_in_seconds: 120,
    detail: { type: "background_sync_retry_scheduled", account_name: "FreshRSS" },
  };

  it("carries the sole warning's detail with no remaining count (generic-only, single warning)", () => {
    const feedback = summarizeSyncWarnings([feedSkippedWarning]);

    expect(feedback.detail).toEqual({ type: "feed_skipped_entries", feed_title: "Foo", count: 3 });
    expect(feedback.remainingWarningCount).toBe(0);
  });

  it("carries the retry-pending warning's own detail (retry-only)", () => {
    const feedback = summarizeSyncWarnings([retryPendingWarning]);

    expect(feedback.kind).toBe("retry-pending");
    expect(feedback.detail).toEqual({ type: "pending_mutation_retry", mutation: "mark_read" });
    expect(feedback.remainingWarningCount).toBe(0);
  });

  it("keeps the earliest scheduled retry's own detail (retry-scheduled-only)", () => {
    const feedback = summarizeSyncWarnings([retryScheduledWithDetail]);

    expect(feedback.kind).toBe("retry-scheduled");
    expect(feedback.detail).toEqual({ type: "background_sync_retry_scheduled", account_name: "FreshRSS" });
    expect(feedback.remainingWarningCount).toBe(0);
  });

  it("does not drop detail when retry and generic warnings are mixed", () => {
    const feedback = summarizeSyncWarnings([retryPendingWarning, feedSkippedWarning]);

    expect(feedback.kind).toBe("retry-pending");
    // First warning in list order (the retry-pending one) supplies the detail.
    expect(feedback.detail).toEqual({ type: "pending_mutation_retry", mutation: "mark_read" });
    expect(feedback.remainingWarningCount).toBe(1);
  });

  it("skips a null detail and surfaces the next warning's detail when mixed", () => {
    const feedback = summarizeSyncWarnings([genericNoDetailWarning, feedSkippedWarning]);

    expect(feedback.detail).toEqual({ type: "feed_skipped_entries", feed_title: "Foo", count: 3 });
    expect(feedback.remainingWarningCount).toBe(1);
  });

  it("falls back to no detail line when every warning's detail is null", () => {
    const feedback = summarizeSyncWarnings([genericNoDetailWarning]);

    expect(feedback.detail).toBeNull();
    expect(feedback.remainingWarningCount).toBe(0);
  });

  it("appends the resolved detail line to the base message via resolveSyncFeedbackMessage", () => {
    const feedback = summarizeSyncWarnings([feedSkippedWarning]);

    const message = resolveSyncFeedbackMessage(feedback, {
      alreadyInProgress: "already running",
      partialFailure: (accounts) => `partial:${accounts}`,
      retryScheduled: (accounts) => `scheduled:${accounts}`,
      retryPending: (accounts) => `pending:${accounts}`,
      warnings: (accounts) => `warnings:${accounts}`,
      success: "done",
      detailLine: (detail, remainingCount) => {
        const { key, params } = getSyncWarningDetailTranslationKey(detail);
        return `[${key}:${JSON.stringify(params)}]${remainingCount > 0 ? ` +${remainingCount}` : ""}`;
      },
    });

    expect(message).toBe('warnings:FreshRSS [feed_skipped_entries:{"feedTitle":"Foo","count":3}]');
  });

  it("omits the detail line entirely when no detailLine resolver is supplied", () => {
    const feedback = summarizeSyncWarnings([feedSkippedWarning]);

    const message = resolveSyncFeedbackMessage(feedback, {
      alreadyInProgress: "already running",
      partialFailure: (accounts) => `partial:${accounts}`,
      retryScheduled: (accounts) => `scheduled:${accounts}`,
      retryPending: (accounts) => `pending:${accounts}`,
      warnings: (accounts) => `warnings:${accounts}`,
      success: "done",
    });

    expect(message).toBe("warnings:FreshRSS");
  });

  it("uses the credential_access_required detail directly without prepending the generic warnings prefix", () => {
    const feedback = summarizeSyncWarnings([
      {
        account_id: "acc-1",
        account_name: "FreshRSS",
        message: "Keychain needs auth",
        detail: { type: "credential_access_required", account_name: "FreshRSS" },
      },
    ]);

    const message = resolveSyncFeedbackMessage(feedback, {
      alreadyInProgress: "already running",
      partialFailure: (accounts) => `partial:${accounts}`,
      retryScheduled: (accounts) => `scheduled:${accounts}`,
      retryPending: (accounts) => `pending:${accounts}`,
      warnings: (accounts) => `warnings:${accounts}`,
      success: "done",
      detailLine: (detail, remainingCount) => `detail:${detail.type}:${remainingCount}`,
    });

    expect(message).toBe("detail:credential_access_required:0");
  });

  it("omits the redundant background_sync_retry_scheduled detail when it is the only warning", () => {
    const feedback = summarizeSyncWarnings([retryScheduledWithDetail]);

    const message = resolveSyncFeedbackMessage(feedback, {
      alreadyInProgress: "already running",
      partialFailure: (accounts) => `partial:${accounts}`,
      retryScheduled: (accounts) => `scheduled:${accounts}`,
      retryPending: (accounts) => `pending:${accounts}`,
      warnings: (accounts) => `warnings:${accounts}`,
      success: "done",
      detailLine: (detail, remainingCount) => `detail:${detail.type}:${remainingCount}`,
    });

    expect(message).toBe("scheduled:FreshRSS");
  });

  it("joins Japanese sentences ending with 「。」 without inserting an ASCII space", () => {
    const feedback = summarizeSyncWarnings([feedSkippedWarning]);

    const message = resolveSyncFeedbackMessage(feedback, {
      alreadyInProgress: "already running",
      partialFailure: (accounts) => `partial:${accounts}`,
      retryScheduled: (accounts) => `scheduled:${accounts}`,
      retryPending: (accounts) => `pending:${accounts}`,
      warnings: (accounts) => `${accounts} の同期で問題が見つかりました。`,
      success: "done",
      detailLine: () => "「Foo」で 3 件の記事をスキップしました",
    });

    expect(message).toBe("FreshRSS の同期で問題が見つかりました。「Foo」で 3 件の記事をスキップしました");
  });
});

describe("getSyncWarningDetailTranslationKey", () => {
  it.each([
    [{ type: "pending_mutation_retry", mutation: "mark_read" } as const, { mutation: "mark_read" }],
    [{ type: "dropped_pending_mutation", mutation: "star" } as const, { mutation: "star" }],
    [{ type: "deleted_greader_folders", count: 2 } as const, { count: 2 }],
    [{ type: "feed_skipped_entries", feed_title: "Foo", count: 1 } as const, { feedTitle: "Foo", count: 1 }],
    [{ type: "feed_articles_vanished", feed_title: "Foo", count_before: 3 } as const, { feedTitle: "Foo", count: 3 }],
    [
      { type: "account_skipped_entries", account_name: "FreshRSS", count: 1 } as const,
      { accountName: "FreshRSS", count: 1 },
    ],
    [
      { type: "local_feed_sync_failed", feed_title: "Foo", message: "boom" } as const,
      { feedTitle: "Foo", message: "boom" },
    ],
    [
      { type: "local_account_sync_operation_failed", operation: "import", message: "boom" } as const,
      { operation: "import", message: "boom" },
    ],
    [
      { type: "local_import_result", conflicted: 1, rejected_files: 2, rejected_operations: 3 } as const,
      { conflicted: 1, rejectedFiles: 2, rejectedOperations: 3 },
    ],
    [{ type: "startup_repair_marker_failed", message: "boom" } as const, { message: "boom" }],
    [{ type: "scheduler_load_failed", message: "boom" } as const, { message: "boom" }],
    [
      { type: "backoff_persist_failed", account_name: "FreshRSS", message: "boom" } as const,
      { accountName: "FreshRSS", message: "boom" },
    ],
    [{ type: "credential_access_required", account_name: "FreshRSS" } as const, { accountName: "FreshRSS" }],
    [{ type: "background_sync_retry_scheduled", account_name: "FreshRSS" } as const, { accountName: "FreshRSS" }],
  ])("maps %o to the %o locale key params", (detail, expectedParams) => {
    const result = getSyncWarningDetailTranslationKey(detail);

    expect(result.key).toBe(detail.type);
    expect(result.params).toEqual(expectedParams);
  });
});

describe("sync_warning_detail locale rendering", () => {
  // One fixture per AccountSyncWarningDetail variant. Distinct from the param-mapping
  // table above: this renders each variant through the real i18n instance (sidebar for
  // the shared copy, plus the settings override for credential_access_required, en and
  // ja) to prove the interpolation params `getSyncWarningDetailTranslationKey` supplies
  // actually match the `{{placeholder}}` names in the locale JSON. Key existence alone
  // (the locale contract test) does not prove that; a name mismatch would otherwise
  // render a literal "{{name}}" in the UI.
  const allDetailVariants: AccountSyncWarningDetail[] = [
    { type: "pending_mutation_retry", mutation: "mark_read" },
    { type: "dropped_pending_mutation", mutation: "star" },
    { type: "deleted_greader_folders", count: 2 },
    { type: "feed_skipped_entries", feed_title: "Foo", count: 1 },
    { type: "feed_articles_vanished", feed_title: "Foo", count_before: 3 },
    { type: "account_skipped_entries", account_name: "FreshRSS", count: 1 },
    { type: "local_feed_sync_failed", feed_title: "Foo", message: "boom" },
    { type: "local_account_sync_operation_failed", operation: "import", message: "boom" },
    { type: "local_import_result", conflicted: 1, rejected_files: 2, rejected_operations: 3 },
    { type: "startup_repair_marker_failed", message: "boom" },
    { type: "scheduler_load_failed", message: "boom" },
    { type: "backoff_persist_failed", account_name: "FreshRSS", message: "boom" },
    { type: "credential_access_required", account_name: "FreshRSS" },
    { type: "background_sync_retry_scheduled", account_name: "FreshRSS" },
  ];

  beforeAll(async () => {
    await loadI18nResourceNamespace(i18n, "settings");
  });

  it.each(allDetailVariants.flatMap((detail) => (["en", "ja"] as const).map((locale) => [detail, locale] as const)))(
    "renders %o with no leftover {{placeholder}} in %s for sidebar and the settings override",
    async (detail, locale) => {
      await i18n.changeLanguage(locale);
      const { key, params } = getSyncWarningDetailTranslationKey(detail);
      const rendered = i18n.t(`sidebar:sync_warning_detail.${key}`, params);
      expect(rendered).not.toContain("{{");
      expect(rendered).not.toBe(`sync_warning_detail.${key}`);

      if (key === "credential_access_required") {
        const settingsRendered = i18n.t(`settings:sync_warning_detail.${key}`, params);
        expect(settingsRendered).not.toContain("{{");
        expect(settingsRendered).not.toBe(`sync_warning_detail.${key}`);
      }
    },
  );
});

describe("buildSyncFeedbackToast", () => {
  const action = { label: "View details", onClick: () => undefined };

  it("keeps a clean result without an action as a plain string", () => {
    expect(buildSyncFeedbackToast({ kind: "success" }, "done")).toBe("done");
  });

  it("keeps a failed sync visible until dismissed", () => {
    expect(buildSyncFeedbackToast({ kind: "partial-failure", accounts: "Local" }, "failed")).toEqual({
      message: "failed",
      severity: "error",
      persistent: true,
      variant: "sync-recovery",
    });
  });

  it("marks already-running feedback as informational", () => {
    expect(buildSyncFeedbackToast({ kind: "already-in-progress" }, "syncing")).toEqual({
      message: "syncing",
      severity: "info",
    });
  });

  it("keeps the action on a result without a severity", () => {
    expect(buildSyncFeedbackToast({ kind: "success" }, "done", [action])).toEqual({
      message: "done",
      actions: [action],
    });
  });

  it("carries both the action and the severity", () => {
    expect(
      buildSyncFeedbackToast(
        { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
        "warn",
        [action],
      ),
    ).toEqual({ message: "warn", actions: [action], severity: "warning" });
  });

  it("adds account context for a single-account failure", () => {
    const feedback = summarizeSyncResult({
      synced: true,
      total: 1,
      succeeded: 0,
      failed: [{ account_id: "acc-1", account_name: "FreshRSS", message: "boom" }],
      warnings: [],
    });

    expect(buildSyncFeedbackToast(feedback, "failed")).toEqual({
      message: "failed",
      severity: "error",
      context: { accountName: "FreshRSS" },
      persistent: true,
      variant: "sync-recovery",
    });
  });

  it("omits account context when failures span multiple accounts", () => {
    const feedback = summarizeSyncResult({
      synced: true,
      total: 2,
      succeeded: 0,
      failed: [
        { account_id: "acc-1", account_name: "FreshRSS", message: "boom" },
        { account_id: "acc-2", account_name: "Other Reader", message: "boom" },
      ],
      warnings: [],
    });

    expect(buildSyncFeedbackToast(feedback, "failed")).toEqual({
      message: "failed",
      severity: "error",
      persistent: true,
      variant: "sync-recovery",
    });
  });

  it("omits account context when same-named accounts differ by id", () => {
    const feedback = summarizeSyncResult({
      synced: true,
      total: 2,
      succeeded: 0,
      failed: [
        { account_id: "acc-1", account_name: "FreshRSS", message: "boom" },
        { account_id: "acc-2", account_name: "FreshRSS", message: "boom again" },
      ],
      warnings: [],
    });

    expect(buildSyncFeedbackToast(feedback, "failed")).toEqual({
      message: "failed",
      severity: "error",
      persistent: true,
      variant: "sync-recovery",
    });
  });

  it("adds the single local feed title to context", () => {
    const feedback = summarizeSyncWarnings([
      {
        account_id: "local-1",
        account_name: "Local",
        message: "feed fetch failed",
        detail: { type: "local_feed_sync_failed", feed_title: "News", message: "feed fetch failed" },
      },
    ]);

    expect(buildSyncFeedbackToast(feedback, "warn")).toEqual({
      message: "warn",
      severity: "warning",
      context: { accountName: "Local", feedTitle: "News" },
      persistent: true,
      variant: "sync-recovery",
    });
  });

  it("omits context when no account or feed is available", () => {
    expect(
      buildSyncFeedbackToast(
        { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
        "warn",
      ),
    ).toEqual({ message: "warn", severity: "warning" });
  });
});
