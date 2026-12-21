import type { FeedTagSyncStatus } from "@/api/schemas";

export type FeedTagSyncSummaryState = "attention" | "syncing" | "working" | "checking" | "off" | "on" | "paused";

type SummaryInput = {
  status?: FeedTagSyncStatus;
  failed: boolean;
  inboxFailed?: boolean;
  pending: boolean;
  retrying?: boolean;
};

export function feedTagSyncSummary({
  status,
  failed,
  inboxFailed,
  pending,
  retrying = false,
}: SummaryInput): FeedTagSyncSummaryState {
  if (
    failed ||
    status?.reconnect_required ||
    status?.other_group_history_only ||
    inboxFailed ||
    (status?.enabled &&
      (status.report.unmatched ||
        status.report.local_conflicts.length ||
        status.report.conflicts.length ||
        status.inbox_held))
  ) {
    return "attention";
  }
  if (retrying && status?.enabled) return "syncing";
  if (pending) return status ? "working" : "checking";
  if (!status?.configured) return "off";
  return status.enabled ? "on" : "paused";
}
