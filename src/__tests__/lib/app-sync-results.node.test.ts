import { Result } from "@praha/byethrow";
import { expect, it, vi } from "vitest";
import { logWakeSyncResult } from "@/lib/sync/app-sync-results";

it("reports each failed wake account and treats planned deferrals as normal", () => {
  const logError = vi.spyOn(console, "error").mockImplementation(() => {});

  logWakeSyncResult(
    Result.succeed([
      { status: "succeeded", account_id: "ready" },
      { status: "failed", account_id: "failed-one", message: "Network error" },
      { status: "backoff", account_id: "backoff", retry_at: "2026-12-11T12:00:00+09:00" },
      { status: "waiting_for_credential_access", account_id: "locked" },
      { status: "failed", account_id: "failed-two", message: "Database error" },
    ]),
  );

  expect(logError.mock.calls).toEqual([
    ["Sync on wake failed:", "failed-one", "Network error"],
    ["Sync on wake failed:", "failed-two", "Database error"],
  ]);

  logError.mockRestore();
});
