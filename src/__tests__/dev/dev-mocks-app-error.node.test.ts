import { Result } from "@praha/byethrow";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { expect, it, vi } from "vite-plus/test";
import { deleteFeed, downloadUpdate, getDatabaseInfo, restartApp } from "@/api/tauri-commands";
import { setupDevMocks } from "@/dev/mocks";

setupBrowserTestDom();

it("passes structured database failures from the browser mocks through safeInvoke", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const restore = setupDevMocks({
    delete_feed: "database_maintenance_busy",
    download_update: "database_maintenance_busy",
    restart_app: "database_maintenance_busy",
    get_database_info: "database_locked",
  });

  try {
    const results = await Promise.all([
      deleteFeed("feed-1"),
      downloadUpdate("3", false, "en"),
      restartApp(),
      getDatabaseInfo(),
    ]);
    expect(results.map((result) => Result.unwrapError(result).kind)).toEqual([
      "database_maintenance_busy",
      "database_maintenance_busy",
      "database_maintenance_busy",
      "database_locked",
    ]);
  } finally {
    restore();
    log.mockRestore();
  }
});
