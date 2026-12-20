import type { FeedTagSyncStatus } from "@/api/schemas";

export function agentInboxStatusKey(status: FeedTagSyncStatus) {
  if ((!status.enabled && status.inbox_folder) || status.inbox_held) return "local_mcp.paused";
  return status.inbox_folder ? "local_mcp.on" : "local_mcp.off";
}
