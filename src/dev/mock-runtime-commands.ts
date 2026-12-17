import type { ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockAccounts, mockFeeds } from "@/dev/mock-data";
import { cloneMockResponse } from "@/dev/mock-response";
import { recordDevMockExternalOpen } from "@/dev/mock-runtime";
import { succeedDevMockLocalFeed } from "@/dev/mock-state";
import { getCurrentIsoTimestamp } from "@/lib/datetime";

export function checkMockBrowserEmbedSupport({ url }: ParsedBrowserMockArgs<"check_browser_embed_support">) {
  try {
    const host = new URL(url).hostname;
    return !host.endsWith("note.com");
  } catch {
    return true;
  }
}

let mockBrowserWebviewCurrentUrl: string | null = null;

export function createOrUpdateMockBrowserWebview({ url }: ParsedBrowserMockArgs<"create_or_update_browser_webview">) {
  mockBrowserWebviewCurrentUrl = url;
  return {
    url,
    can_go_back: false,
    can_go_forward: false,
    is_loading: false,
    load_generation: 1,
  };
}

export function getMockBrowserWebviewCurrentUrl() {
  if (mockBrowserWebviewCurrentUrl === null)
    throw { type: "UserVisible", message: "Embedded browser webview is not open" };
  return mockBrowserWebviewCurrentUrl;
}

export function closeMockBrowserWebview() {
  mockBrowserWebviewCurrentUrl = null;
  return null;
}

export function getMockBrowserWebviewNavigationState() {
  return {
    url: "https://example.com/article",
    can_go_back: false,
    can_go_forward: false,
    is_loading: false,
    load_generation: 1,
  };
}

export function openMockBrowserUrl(url: string) {
  recordDevMockExternalOpen({
    command: "open_in_browser",
    url,
    target: "_blank",
  });
  return null;
}

export function openMockUrlWithPlugin(url: string) {
  recordDevMockExternalOpen({
    command: "plugin:opener|open_url",
    url,
    target: "_blank",
  });
  return null;
}

export function addMockUrlToReadingList(url: string) {
  recordDevMockExternalOpen({
    command: "add_to_reading_list",
    url,
    target: "reading-list",
  });
  return null;
}

export function getMockFeedIntegrityReport(feedIntegrityReport: {
  orphaned_article_count: number;
  orphaned_feeds: never[];
}) {
  return cloneMockResponse(feedIntegrityReport);
}

export function triggerMockSync() {
  return {
    synced: true,
    total: 1,
    succeeded: 1,
    failed: [],
    warnings: [],
  };
}

export function triggerMockStartupSync() {
  return {
    synced: true,
    total: 1,
    succeeded: 1,
    failed: [],
    warnings: [],
  };
}

export function triggerMockAccountSync() {
  return {
    synced: true,
    total: 1,
    succeeded: 1,
    failed: [],
    warnings: [],
  };
}

export function getMockAutomaticSyncResult() {
  return {
    synced: false,
    total: 0,
    succeeded: 0,
    failed: [],
    warnings: [],
  };
}

export function triggerMockFeedSync({ feedId }: ParsedBrowserMockArgs<"trigger_sync_feed">) {
  const feed = mockFeeds.find((item) => item.id === feedId);
  if (feed && mockAccounts.find((account) => account.id === feed.account_id)?.kind === "Local") {
    succeedDevMockLocalFeed(feedId, getCurrentIsoTimestamp());
  }
  return {
    synced: true,
    total: 1,
    succeeded: 1,
    failed: [],
    warnings: [],
  };
}

export function getMockDatabaseInfo() {
  return {
    db_size_bytes: 2_500_000,
    wal_size_bytes: 150_000,
    shm_size_bytes: 32_768,
    total_size_bytes: 2_682_768,
  };
}

export function getMockVacuumDatabaseResult() {
  return {
    db_size_bytes: 2_100_000,
    wal_size_bytes: 0,
    shm_size_bytes: 32_768,
    total_size_bytes: 2_132_768,
  };
}
