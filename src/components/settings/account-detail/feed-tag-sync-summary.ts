import type { FeedTagSyncStatus } from "@/api/schemas";

export type FeedTagSyncSummaryState = "attention" | "syncing" | "working" | "checking" | "off" | "on" | "paused";

type SummaryInput = {
  status?: FeedTagSyncStatus;
  failed: boolean;
  pending: boolean;
  retrying?: boolean;
};

export function feedTagSyncSummary({
  status,
  failed,
  pending,
  retrying = false,
}: SummaryInput): FeedTagSyncSummaryState {
  if (
    failed ||
    status?.reconnect_required ||
    status?.other_group_history_only ||
    (status?.enabled &&
      (status.report.unmatched || status.report.local_conflicts.length || status.report.conflicts.length))
  ) {
    return "attention";
  }
  if (retrying && status?.enabled) return "syncing";
  if (pending) return status ? "working" : "checking";
  if (!status?.configured) return "off";
  return status.enabled ? "on" : "paused";
}
