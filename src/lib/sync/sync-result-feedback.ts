import type {
  AccountSyncError,
  AccountSyncWarning,
  AccountSyncWarningDetail,
  SyncIssueOwner,
  SyncResultDto,
} from "@/api/schemas/sync-result";
import type { ToastAction, ToastData, ToastSeverity } from "@/lib/ui/toast.types";

export type SyncFeedback = (
  | { kind: "already-in-progress" }
  | { kind: "partial-failure"; accounts: string }
  | {
      kind: "retry-scheduled";
      accounts: string;
      retryAt?: string;
      retryInSeconds?: number;
      detail: AccountSyncWarningDetail | null;
      remainingWarningCount: number;
    }
  | {
      kind: "retry-pending";
      accounts: string;
      detail: AccountSyncWarningDetail | null;
      remainingWarningCount: number;
    }
  | {
      kind: "warnings";
      accounts: string;
      detail: AccountSyncWarningDetail | null;
      remainingWarningCount: number;
    }
  | { kind: "success" }
) & {
  accountName?: string;
  localFeedSyncFailureCount?: number;
  localFeedSyncFailureFeedTitle?: string;
  localFeedSyncFailureAccountId?: string;
  otherWarningCount?: number;
  requiresAccountSettings?: true;
  accountSettingsAccountId?: string;
};

type SyncFeedbackMessages = {
  alreadyInProgress: string;
  partialFailure: (accounts: string) => string;
  retryScheduled: (accounts: string, retryAt?: string, retryInSeconds?: number) => string;
  retryPending: (accounts: string) => string;
  warnings: (accounts: string) => string;
  /** `one` names the feed when exactly one titled feed failed; `some` covers every other count without stating it. */
  localFeedSyncFailures?: { one: (feedTitle: string) => string; some: string };
  success: string;
  /**
   * Renders one representative, localized warning-detail line appended after
   * the base message (see `resolveSyncFeedbackMessage`). Callers resolve the
   * `detail.type` to a `sync_warning_detail.<type>` locale key and append a
   * "+N more" suffix when `remainingCount > 0`. Optional so callers that do
   * not surface warning detail (or tests) are unaffected.
   */
  detailLine?: (detail: AccountSyncWarningDetail, remainingCount: number) => string;
};

/**
 * Resolves a raw protocol/operation identifier (e.g. Rust
 * `PendingMutationType::as_str()` values `mark_read`/`mark_unread`/`star`/
 * `unstar`, or the `import`/`export` operation literals in
 * `sync_commands/local_import_export.rs`) to a localized label via
 * `sync_warning_detail.<labelType>_labels.<rawValue>`. Callers bind their own
 * namespaced `t()`; an unknown value should fall back to the raw string
 * (fail-open, same policy as the rest of this module) rather than throwing or
 * showing a missing-key placeholder.
 */
type SyncWarningDetailLabelResolver = (labelType: "mutation" | "operation", rawValue: string) => string;

const identitySyncWarningDetailLabelResolver: SyncWarningDetailLabelResolver = (_labelType, rawValue) => rawValue;

/**
 * Maps a structured sync-warning detail to the locale key suffix
 * (`sync_warning_detail.<type>`) and interpolation params a caller's `t()`
 * needs to render it. Pure and UI-copy-free: callers own the actual
 * translated text. Shared copy lives in `sidebar`; `settings` overrides only
 * `credential_access_required`.
 *
 * `resolveLabel` translates the raw `mutation`/`operation` protocol values
 * embedded in some variants before they are interpolated, so the rendered
 * sentence never leaks a wire identifier such as `mark_read` or `import`.
 * Defaults to passing the raw value through unchanged.
 *
 * Kept in sync with `AccountSyncWarningDetailSchema`
 * (`src/api/schemas/sync-result.ts`) and the Rust
 * `AccountSyncWarningDetail` enum; `i18next-locale-contract.node.test.ts`
 * pins the per-variant locale keys.
 */
export function getSyncWarningDetailTranslationKey(
  detail: AccountSyncWarningDetail,
  resolveLabel: SyncWarningDetailLabelResolver = identitySyncWarningDetailLabelResolver,
): {
  key: AccountSyncWarningDetail["type"];
  params: Record<string, string | number>;
} {
  switch (detail.type) {
    case "pending_mutation_retry":
    case "dropped_pending_mutation":
      return { key: detail.type, params: { mutation: resolveLabel("mutation", detail.mutation) } };
    case "deleted_greader_folders":
      return { key: detail.type, params: { count: detail.count } };
    case "feed_skipped_entries":
      return { key: detail.type, params: { feedTitle: detail.feed_title, count: detail.count } };
    case "feed_articles_vanished":
      // `count` (not `countBefore`) so i18next's plural rule selects
      // `_one`/`_other` from this value; see `sync_warning_detail_more`'s
      // convention below and the `{{count, count}}` locale placeholder.
      return {
        key: detail.type,
        params: { feedTitle: detail.feed_title, count: detail.count_before },
      };
    case "account_skipped_entries":
      return { key: detail.type, params: { accountName: detail.account_name, count: detail.count } };
    case "local_feed_sync_failed":
      return { key: detail.type, params: { feedTitle: detail.feed_title, message: detail.message } };
    case "local_account_sync_operation_failed":
      return {
        key: detail.type,
        params: { operation: resolveLabel("operation", detail.operation), message: detail.message },
      };
    case "local_import_result":
      return {
        key: detail.type,
        params: {
          conflicted: detail.conflicted,
          rejectedFiles: detail.rejected_files,
          rejectedOperations: detail.rejected_operations,
        },
      };
    case "startup_repair_marker_failed":
    case "scheduler_load_failed":
      return { key: detail.type, params: { message: detail.message } };
    case "backoff_persist_failed":
      return { key: detail.type, params: { accountName: detail.account_name, message: detail.message } };
    case "credential_access_required":
    case "background_sync_retry_scheduled":
      return { key: detail.type, params: { accountName: detail.account_name } };
  }
}

type SyncFeedbackPublicCopy = {
  unknownAccountLabel: string;
  actionOwnerLabels: Record<Exclude<SyncIssueOwner, "account">, string>;
};

const DEFAULT_SYNC_FEEDBACK_PUBLIC_COPY: SyncFeedbackPublicCopy = {
  unknownAccountLabel: "Unknown account",
  actionOwnerLabels: {
    credential: "credentials",
    feed: "feed",
    scheduler: "retryable",
  },
};

const MAX_SYNC_FEEDBACK_ACCOUNT_LABELS = 4;

function getIssueAccountName(item: AccountSyncError | AccountSyncWarning, copy: SyncFeedbackPublicCopy): string {
  const accountName = item.account_name.trim();
  return accountName.length > 0 ? accountName : copy.unknownAccountLabel;
}

function getIssueOwner(item: AccountSyncError | AccountSyncWarning): SyncIssueOwner {
  return item.action_owner ?? "account";
}

function getIssueOwnerLabel(owner: SyncIssueOwner, copy: SyncFeedbackPublicCopy): string {
  if (owner === "account") {
    return "";
  }
  return copy.actionOwnerLabels[owner];
}

function getIssueFeedbackLabel(item: AccountSyncError | AccountSyncWarning, copy: SyncFeedbackPublicCopy): string {
  const accountName = getIssueAccountName(item, copy);
  const ownerLabel = getIssueOwnerLabel(getIssueOwner(item), copy);
  return ownerLabel.length > 0 ? `${accountName} (${ownerLabel})` : accountName;
}

function getDistinctAccountNames(
  items: Array<AccountSyncError | AccountSyncWarning>,
  copy: SyncFeedbackPublicCopy,
): string {
  const labels = [...new Set(items.map((item) => getIssueFeedbackLabel(item, copy)))];
  const visibleLabels = labels.slice(0, MAX_SYNC_FEEDBACK_ACCOUNT_LABELS);
  const omittedCount = labels.length - visibleLabels.length;
  if (omittedCount <= 0) {
    return visibleLabels.join(", ");
  }
  return `${visibleLabels.join(", ")} +${omittedCount} more`;
}

function getSingleAccountName(items: Array<AccountSyncError | AccountSyncWarning>): string | undefined {
  const accountIds = new Set(items.map((item) => item.account_id.trim()).filter((id) => id.length > 0));
  if (accountIds.size !== 1) {
    return undefined;
  }
  const names = new Set(items.map((item) => item.account_name.trim()).filter((name) => name.length > 0));
  return names.size === 1 ? names.values().next().value : undefined;
}

function hasRetryPendingWarnings(warnings: AccountSyncWarning[]): boolean {
  return warnings.some((warning) => warning.kind === "retry_pending");
}

function getRetryWarningSeconds(warning: AccountSyncWarning): number {
  return warning.retry_in_seconds ?? Number.MAX_SAFE_INTEGER;
}

function getEarliestRetryWarning(warnings: AccountSyncWarning[]): AccountSyncWarning | undefined {
  const scheduledWarnings = warnings.filter((warning) => warning.kind === "retry_scheduled");
  if (scheduledWarnings.length === 0) {
    return undefined;
  }

  const earliestRetrySeconds = Math.min(...scheduledWarnings.map(getRetryWarningSeconds));
  return scheduledWarnings.find((warning) => getRetryWarningSeconds(warning) === earliestRetrySeconds);
}

function isLocalFeedSyncFailureWarning(warning: AccountSyncWarning): boolean {
  return warning.detail?.type === "local_feed_sync_failed";
}

/**
 * Picks one representative warning detail to surface alongside the
 * kind/message summary, regardless of which sub-kind (warnings-only,
 * retry-pending, or retry-scheduled) was selected. A single warning shows
 * its own detail sentence; multiple warnings show the first available
 * detail plus a "+N more" count, so detail is never silently dropped by a
 * retry-only or retry+generic mix. Warnings whose `detail` normalized to
 * `null` (missing or unrecognized backend variant) are skipped when picking
 * the representative one; if none carry a usable detail, this returns null
 * and callers fall back to the existing summary-only text.
 */
function getRepresentativeWarningDetail(warnings: AccountSyncWarning[]): {
  detail: AccountSyncWarningDetail | null;
  remainingWarningCount: number;
} {
  const withDetail =
    warnings.find((warning) => warning.detail?.type === "credential_access_required") ??
    warnings.find(
      (warning) => warning.detail !== null && warning.detail !== undefined && !isLocalFeedSyncFailureWarning(warning),
    );
  if (!withDetail || withDetail.detail === null) {
    return { detail: null, remainingWarningCount: 0 };
  }
  return {
    detail: withDetail.detail,
    remainingWarningCount: Math.max(
      warnings.filter((warning) => !isLocalFeedSyncFailureWarning(warning)).length - 1,
      0,
    ),
  };
}

function getLocalFeedSyncFailureCount(warnings: AccountSyncWarning[]): number {
  return warnings.filter(isLocalFeedSyncFailureWarning).length;
}

function getLocalFeedSyncFailureAccountId(warnings: AccountSyncWarning[]): string | undefined {
  const accountIds = new Set(warnings.filter(isLocalFeedSyncFailureWarning).map((warning) => warning.account_id));
  return accountIds.size === 1 ? accountIds.values().next().value : undefined;
}

function getSingleLocalFeedSyncFailureTitle(warnings: AccountSyncWarning[]): string | undefined {
  const failures = warnings.filter(isLocalFeedSyncFailureWarning);
  const detail = failures.length === 1 ? failures[0].detail : null;
  const feedTitle = detail?.type === "local_feed_sync_failed" ? detail.feed_title.trim() : "";
  return feedTitle.length > 0 ? feedTitle : undefined;
}

type LocalFeedSyncFailureSummary = {
  localFeedSyncFailureCount?: number;
  localFeedSyncFailureFeedTitle?: string;
  localFeedSyncFailureAccountId?: string;
  otherWarningCount?: number;
};

function getLocalFeedSyncFailureSummary(warnings: AccountSyncWarning[]): LocalFeedSyncFailureSummary {
  const localFeedSyncFailureCount = getLocalFeedSyncFailureCount(warnings);
  if (localFeedSyncFailureCount === 0) return {};

  const localFeedSyncFailureFeedTitle = getSingleLocalFeedSyncFailureTitle(warnings);
  const localFeedSyncFailureAccountId = getLocalFeedSyncFailureAccountId(warnings);
  const otherWarningCount = warnings.length - localFeedSyncFailureCount;
  return {
    localFeedSyncFailureCount,
    ...(localFeedSyncFailureFeedTitle ? { localFeedSyncFailureFeedTitle } : {}),
    ...(localFeedSyncFailureAccountId ? { localFeedSyncFailureAccountId } : {}),
    ...(otherWarningCount > 0 ? { otherWarningCount } : {}),
  };
}

function getAccountSettingsSummary(
  warnings: AccountSyncWarning[],
  failures: AccountSyncError[] = [],
): Pick<SyncFeedback, "requiresAccountSettings" | "accountSettingsAccountId"> {
  const credentialWarnings = warnings.filter(
    (warning) => warning.detail?.type === "credential_access_required" || warning.action_owner === "credential",
  );
  const issues = [...failures, ...credentialWarnings];
  const accountIds = new Set(issues.map((issue) => issue.account_id));
  const accountId = accountIds.size === 1 ? accountIds.values().next().value : undefined;
  return {
    ...(credentialWarnings.length > 0 ? { requiresAccountSettings: true } : {}),
    ...(accountId && issues.every((issue) => issue.action_owner !== "scheduler")
      ? { accountSettingsAccountId: accountId }
      : {}),
  };
}

export function summarizeSyncResult(
  result: SyncResultDto,
  copy: SyncFeedbackPublicCopy = DEFAULT_SYNC_FEEDBACK_PUBLIC_COPY,
): SyncFeedback {
  if (!result.synced) {
    return { kind: "already-in-progress" };
  }

  if (result.failed.length > 0) {
    const accountName = getSingleAccountName(result.failed);
    return {
      kind: "partial-failure",
      accounts: getDistinctAccountNames(result.failed, copy),
      ...(accountName ? { accountName } : {}),
      ...getLocalFeedSyncFailureSummary(result.warnings),
      ...getAccountSettingsSummary(result.warnings, result.failed),
    };
  }

  if (result.warnings.length > 0) {
    return summarizeSyncWarnings(result.warnings, copy);
  }

  return { kind: "success" };
}

export function summarizeSyncWarnings(
  warnings: AccountSyncWarning[],
  copy: SyncFeedbackPublicCopy = DEFAULT_SYNC_FEEDBACK_PUBLIC_COPY,
): Extract<SyncFeedback, { kind: "retry-scheduled" | "retry-pending" | "warnings" }> {
  const { detail, remainingWarningCount } = getRepresentativeWarningDetail(warnings);
  const localFeedFailureSummary = getLocalFeedSyncFailureSummary(warnings);
  const accountSettingsSummary = getAccountSettingsSummary(warnings);
  const accountName = getSingleAccountName(warnings);
  const scheduledRetry = getEarliestRetryWarning(warnings);
  if (scheduledRetry) {
    return {
      kind: "retry-scheduled",
      accounts: getDistinctAccountNames(warnings, copy),
      ...(accountName ? { accountName } : {}),
      retryAt: scheduledRetry.retry_at ?? undefined,
      retryInSeconds: scheduledRetry.retry_in_seconds ?? undefined,
      detail,
      remainingWarningCount,
      ...localFeedFailureSummary,
      ...accountSettingsSummary,
    };
  }

  return {
    kind: hasRetryPendingWarnings(warnings) ? "retry-pending" : "warnings",
    accounts: getDistinctAccountNames(warnings, copy),
    ...(accountName ? { accountName } : {}),
    detail,
    remainingWarningCount,
    ...localFeedFailureSummary,
    ...accountSettingsSummary,
  };
}

function joinFeedbackSegments(first: string, second: string): string {
  return first.endsWith("。") ? `${first}${second}` : `${first} ${second}`;
}

function appendDetailLine(
  base: string,
  detail: AccountSyncWarningDetail | null,
  remainingWarningCount: number,
  detailLine: SyncFeedbackMessages["detailLine"],
): string {
  if (!detail || !detailLine) {
    return base;
  }
  return joinFeedbackSegments(base, detailLine(detail, remainingWarningCount));
}

function appendLocalFeedSyncFailureSummary(
  message: string,
  feedback: SyncFeedback,
  messages: SyncFeedbackMessages,
): string {
  if (!feedback.localFeedSyncFailureCount || !messages.localFeedSyncFailures) {
    return message;
  }
  const summary = feedback.localFeedSyncFailureFeedTitle
    ? messages.localFeedSyncFailures.one(feedback.localFeedSyncFailureFeedTitle)
    : messages.localFeedSyncFailures.some;
  if (feedback.kind === "warnings" && feedback.otherWarningCount === undefined) {
    return summary;
  }
  return joinFeedbackSegments(message, summary);
}

export function resolveSyncFeedbackMessage(feedback: SyncFeedback, messages: SyncFeedbackMessages): string {
  let message: string;
  switch (feedback.kind) {
    case "already-in-progress":
      message = messages.alreadyInProgress;
      break;
    case "partial-failure":
      message = messages.partialFailure(feedback.accounts);
      break;
    case "retry-scheduled":
      message =
        feedback.detail?.type === "background_sync_retry_scheduled" && feedback.remainingWarningCount === 0
          ? messages.retryScheduled(feedback.accounts, feedback.retryAt, feedback.retryInSeconds)
          : appendDetailLine(
              messages.retryScheduled(feedback.accounts, feedback.retryAt, feedback.retryInSeconds),
              feedback.detail,
              feedback.remainingWarningCount,
              messages.detailLine,
            );
      break;
    case "retry-pending":
      message = appendDetailLine(
        messages.retryPending(feedback.accounts),
        feedback.detail,
        feedback.remainingWarningCount,
        messages.detailLine,
      );
      break;
    case "warnings":
      message =
        feedback.detail?.type === "credential_access_required" && messages.detailLine
          ? messages.detailLine(feedback.detail, feedback.remainingWarningCount)
          : appendDetailLine(
              messages.warnings(feedback.accounts),
              feedback.detail,
              feedback.remainingWarningCount,
              messages.detailLine,
            );
      break;
    case "success":
      message = messages.success;
      break;
  }
  return appendLocalFeedSyncFailureSummary(message, feedback, messages);
}

function resolveSyncFeedbackSeverity(
  feedback: SyncFeedback,
): Extract<ToastSeverity, "error" | "warning" | "info"> | undefined {
  switch (feedback.kind) {
    case "partial-failure":
      return "error";
    case "retry-scheduled":
    case "retry-pending":
    case "warnings":
      return "warning";
    case "success":
      return undefined;
    case "already-in-progress":
      return "info";
  }
}

export function isActionableSyncFeedback(feedback: SyncFeedback): boolean {
  return (
    feedback.kind === "partial-failure" ||
    feedback.requiresAccountSettings === true ||
    (feedback.localFeedSyncFailureCount ?? 0) > 0
  );
}

export function buildSyncFeedbackToast(
  feedback: SyncFeedback,
  message: string,
  actions: ToastAction[] = [],
  options?: { hasInlineMessage: boolean },
): string | ToastData {
  const severity = resolveSyncFeedbackSeverity(feedback);
  if (actions.length === 0 && !severity) {
    return message;
  }
  const context: ToastData["context"] = {
    ...(feedback.accountName ? { accountName: feedback.accountName } : {}),
    ...(feedback.localFeedSyncFailureFeedTitle ? { feedTitle: feedback.localFeedSyncFailureFeedTitle } : {}),
  };
  return {
    message,
    ...(actions.length > 0 ? { actions } : {}),
    ...(severity ? { severity } : {}),
    ...(Object.keys(context).length > 0 ? { context } : {}),
    ...(isActionableSyncFeedback(feedback) && !options?.hasInlineMessage
      ? { persistent: true, variant: "sync-recovery" }
      : {}),
  };
}
