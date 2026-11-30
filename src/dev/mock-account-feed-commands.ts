import type { AccountDto, AccountSyncStatusDto, FeedDto, FolderDto } from "@/api/tauri-commands";
import type { ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockAccounts, mockArticles, mockArticleTags, mockFeeds, mockFolders } from "@/dev/mock-data";
import { isEnglishDevMockLocale, isStoreScreenshotDevMockLocale } from "@/dev/mock-data-locale";
import { cloneMockResponse } from "@/dev/mock-response";
import {
  deleteDevMockAccount,
  failDevMockLocalFeedOnce,
  mockArticleViewHistory,
  readDevMockAccountSyncStatusOverride,
  readDevMockLocalFeedSyncStatus,
  takeNextDevMockAccountId,
  takeNextDevMockFeedId,
  takeNextDevMockFolderId,
  titleFromUrl,
} from "@/dev/mock-state";
import { addHours, getCurrentDate, getCurrentIsoTimestamp, toIsoTimestamp } from "@/lib/datetime";

function setDevMockFolderOrderMode(accountId: string, folderOrderMode: AccountDto["folder_order_mode"]) {
  const account = mockAccounts.find((candidate) => candidate.id === accountId);
  if (account) {
    account.folder_order_mode = folderOrderMode;
  }
}

export function addMockAccount(
  { kind, name, serverUrl, cloudflareAccess }: ParsedBrowserMockArgs<"add_account">,
  cloudflareAccessClientIds: Map<string, string>,
) {
  const account: AccountDto = {
    id: `dev-acc-${takeNextDevMockAccountId()}`,
    kind,
    name,
    username: null,
    server_url: serverUrl ?? null,
    sync_interval_secs: 3600,
    sync_on_startup: true,
    sync_on_wake: false,
    sync_enabled: true,
    keep_read_items_days: 30,
  };
  mockAccounts.push(account);
  if (cloudflareAccess?.action === "replace") {
    cloudflareAccessClientIds.set(account.id, cloudflareAccess.clientId);
  }
  return cloneMockResponse(account);
}

export function updateMockAccountSync({
  accountId,
  syncIntervalSecs,
  syncOnStartup,
  syncOnWake,
  keepReadItemsDays,
  syncEnabled,
}: ParsedBrowserMockArgs<"update_account_sync">) {
  const target = mockAccounts.find((a) => a.id === accountId);
  if (target) {
    target.sync_interval_secs = syncIntervalSecs;
    target.sync_on_startup = syncOnStartup;
    target.sync_on_wake = syncOnWake;
    target.keep_read_items_days = keepReadItemsDays;
    target.sync_enabled = syncEnabled;
  }
  return cloneMockResponse(target ?? null);
}

export function getMockAccountCloudflareAccess(
  { accountId }: ParsedBrowserMockArgs<"get_account_cloudflare_access">,
  cloudflareAccessClientIds: Map<string, string>,
) {
  if (!mockAccounts.some((account) => account.id === accountId)) {
    throw new Error("Account not found");
  }
  return { status: "loaded", client_id: cloudflareAccessClientIds.get(accountId) ?? null };
}

export function updateMockAccountCredentials(
  { accountId, serverUrl, username, cloudflareAccess }: ParsedBrowserMockArgs<"update_account_credentials">,
  cloudflareAccessClientIds: Map<string, string>,
) {
  const target = mockAccounts.find((a) => a.id === accountId);
  if (target) {
    target.server_url = serverUrl ?? target.server_url;
    target.username = username ?? target.username;
    if (cloudflareAccess?.action === "replace") {
      cloudflareAccessClientIds.set(accountId, cloudflareAccess.clientId);
    } else if (cloudflareAccess?.action === "remove") {
      cloudflareAccessClientIds.delete(accountId);
    }
  }
  return cloneMockResponse(target ?? null);
}

export function renameMockAccount({ accountId, name }: ParsedBrowserMockArgs<"rename_account">) {
  const target = mockAccounts.find((a) => a.id === accountId);
  if (target) {
    target.name = name;
  }
  return cloneMockResponse(target ?? null);
}

export function testMockAccountConnection({ accountId }: ParsedBrowserMockArgs<"test_account_connection">) {
  return cloneMockResponse(mockAccounts.find((account) => account.id === accountId) ?? mockAccounts[0] ?? null);
}

export function deleteMockAccount(
  { accountId }: ParsedBrowserMockArgs<"delete_account">,
  cloudflareAccessClientIds: Map<string, string>,
) {
  deleteDevMockAccount(accountId);
  cloudflareAccessClientIds.delete(accountId);
  return null;
}

export function getMockAccountSyncStatus({ accountId }: ParsedBrowserMockArgs<"get_account_sync_status">) {
  const statusOverride = readDevMockAccountSyncStatusOverride(accountId);
  if (statusOverride) {
    return cloneMockResponse(statusOverride);
  }
  const account = mockAccounts.find((item) => item.id === accountId);
  if (!account) {
    return {
      last_success_at: null,
      last_error: `Account not found: ${accountId}`,
      error_count: 1,
      next_retry_at: null,
      waiting_for_credential_access: false,
    } satisfies AccountSyncStatusDto;
  }
  if (account.kind === "Local") {
    return {
      last_success_at: null,
      last_error: "Sync is unavailable for local accounts",
      error_count: 1,
      next_retry_at: null,
      waiting_for_credential_access: false,
    } satisfies AccountSyncStatusDto;
  }
  return {
    last_success_at:
      isEnglishDevMockLocale() || isStoreScreenshotDevMockLocale()
        ? toIsoTimestamp(addHours(getCurrentDate(), -0.2))
        : null,
    last_error: null,
    error_count: 0,
    next_retry_at: null,
    waiting_for_credential_access: false,
  } satisfies AccountSyncStatusDto;
}

export function getMockLocalFeedSyncStatuses({ accountId }: ParsedBrowserMockArgs<"get_local_feed_sync_statuses">) {
  const account = mockAccounts.find((item) => item.id === accountId);
  if (account?.kind.toLowerCase() !== "local") return [];
  return cloneMockResponse(
    mockFeeds.filter((feed) => feed.account_id === accountId).map((feed) => readDevMockLocalFeedSyncStatus(feed.id)),
  );
}

export function getMockRemoteFeedSyncStatuses({ accountId }: ParsedBrowserMockArgs<"get_remote_feed_sync_statuses">) {
  const account = mockAccounts.find((item) => item.id === accountId);
  if (account?.kind.toLowerCase() !== "freshrss") return [];
  return cloneMockResponse(
    mockFeeds
      .filter((feed) => feed.account_id === accountId)
      .map((feed) => ({
        feed_id: feed.id,
        last_success_at: toIsoTimestamp(addHours(getCurrentDate(), -0.2)),
      })),
  );
}

export function listMockFolders({ accountId }: ParsedBrowserMockArgs<"list_folders">) {
  return cloneMockResponse(mockFolders.filter((f) => f.account_id === accountId));
}

export function createMockFolder({ accountId, name }: ParsedBrowserMockArgs<"create_folder">) {
  const folder: FolderDto = {
    id: `dev-folder-${takeNextDevMockFolderId()}`,
    account_id: accountId,
    name,
    sort_order: mockFolders.filter((f) => f.account_id === accountId).length,
  };
  mockFolders.push(folder);
  return cloneMockResponse(folder);
}

export function renameMockFolder({ folderId, name }: ParsedBrowserMockArgs<"rename_folder">) {
  const folder = mockFolders.find((candidate) => candidate.id === folderId);
  if (!folder) throw new Error("Folder not found");
  if (
    mockFolders.some(
      (candidate) => candidate.id !== folderId && candidate.account_id === folder.account_id && candidate.name === name,
    )
  ) {
    throw new Error("Folder name already exists");
  }
  folder.name = name;
  return null;
}

export function reorderMockFoldersManually({ accountId, orderedFolderIds }: ParsedBrowserMockArgs<"reorder_folders">) {
  const accountFolders = mockFolders.filter((folder) => folder.account_id === accountId);
  orderedFolderIds.forEach((folderId: string, index: number) => {
    const folder = accountFolders.find((candidate) => candidate.id === folderId);
    if (folder) {
      folder.sort_order = index;
    }
  });
  setDevMockFolderOrderMode(accountId, "manual");
  return cloneMockResponse(
    accountFolders
      .slice()
      .sort((left, right) => left.sort_order - right.sort_order)
      .map((folder) => ({ ...folder })),
  );
}

export function resetMockFolderOrder({ accountId, orderedFolderIds }: ParsedBrowserMockArgs<"reset_folder_order">) {
  const accountFolders = mockFolders.filter((folder) => folder.account_id === accountId);
  orderedFolderIds.forEach((folderId: string, index: number) => {
    const folder = accountFolders.find((candidate) => candidate.id === folderId);
    if (folder) {
      folder.sort_order = index;
    }
  });
  setDevMockFolderOrderMode(accountId, "name");
  return cloneMockResponse(
    accountFolders
      .slice()
      .sort((left, right) => left.sort_order - right.sort_order)
      .map((folder) => ({ ...folder })),
  );
}

export function listMockFeeds({ accountId }: ParsedBrowserMockArgs<"list_feeds">) {
  return cloneMockResponse(mockFeeds.filter((f) => f.account_id === accountId));
}

export function addMockLocalFeed({ accountId, url }: ParsedBrowserMockArgs<"add_local_feed">) {
  const feedId = `dev-feed-${takeNextDevMockFeedId()}`;
  const feed: FeedDto = {
    id: feedId,
    account_id: accountId,
    folder_id: null,
    remote_id: null,
    title: titleFromUrl(url),
    url,
    site_url: url,
    icon_url: null,
    unread_count: 3,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: getCurrentIsoTimestamp(),
  };
  mockFeeds.push(feed);
  if (mockAccounts.find((account) => account.id === accountId)?.kind.toLowerCase() === "local") {
    failDevMockLocalFeedOnce(feedId, getCurrentIsoTimestamp());
  }
  const now = getCurrentDate();
  for (let i = 0; i < 3; i++) {
    mockArticles.push({
      id: `${feedId}-art-${i}`,
      feed_id: feedId,
      title: `Sample article ${i + 1} from ${url}`,
      content_sanitized: `<p>This is a sample article fetched from ${url}.</p>`,
      summary: `Sample summary for article ${i + 1}`,
      url: `${url}#article-${i}`,
      author: null,
      published_at: toIsoTimestamp(addHours(now, -i)),
      thumbnail: null,
      is_read: false,
      is_starred: false,
    });
  }
  return cloneMockResponse(feed);
}

export function deleteMockFeed({ feedId }: ParsedBrowserMockArgs<"delete_feed">) {
  const feedIdx = mockFeeds.findIndex((f) => f.id === feedId);
  if (feedIdx >= 0) {
    const removed = mockFeeds.splice(feedIdx, 1)[0];
    const removedArticleIds = new Set<string>();
    for (const article of mockArticles) {
      if (article.feed_id === removed.id) {
        removedArticleIds.add(article.id);
      }
    }
    for (let i = mockArticles.length - 1; i >= 0; i--) {
      if (mockArticles[i].feed_id === removed.id) mockArticles.splice(i, 1);
    }
    for (let i = mockArticleTags.length - 1; i >= 0; i -= 1) {
      if (removedArticleIds.has(mockArticleTags[i]?.article_id ?? "")) {
        mockArticleTags.splice(i, 1);
      }
    }
    for (let i = mockArticleViewHistory.length - 1; i >= 0; i -= 1) {
      if (removedArticleIds.has(mockArticleViewHistory[i]?.articleId ?? "")) {
        mockArticleViewHistory.splice(i, 1);
      }
    }
  }
  return null;
}

export function renameMockFeed({ feedId, title }: ParsedBrowserMockArgs<"rename_feed">) {
  const feed = mockFeeds.find((f) => f.id === feedId);
  if (feed) feed.title = title;
  return null;
}

export function updateMockFeedFolder({ feedId, folderId }: ParsedBrowserMockArgs<"update_feed_folder">) {
  const targetFeed = mockFeeds.find((f) => f.id === feedId);
  if (!targetFeed) {
    throw { type: "UserVisible", message: "Feed not found" };
  }
  const targetFolder = folderId ? mockFolders.find((folder) => folder.id === folderId) : null;
  if (folderId && !targetFolder) {
    throw { type: "UserVisible", message: "Folder not found" };
  }
  if (targetFolder && targetFolder.account_id !== targetFeed.account_id) {
    throw {
      type: "UserVisible",
      message: "Folder belongs to another account",
    };
  }
  targetFeed.folder_id = folderId;
  return null;
}

export function updateMockFeedUrl({ feedId, url }: ParsedBrowserMockArgs<"update_feed_url">) {
  const urlFeed = mockFeeds.find((f) => f.id === feedId);
  if (urlFeed) {
    urlFeed.url = url;
    urlFeed.remote_id = url;
  }
  return null;
}

export function updateMockFeedDisplaySettings({
  feedId,
  readerMode,
  webPreviewMode,
}: ParsedBrowserMockArgs<"update_feed_display_settings">) {
  const dmFeed = mockFeeds.find((f) => f.id === feedId);
  if (dmFeed) {
    dmFeed.reader_mode = readerMode;
    dmFeed.web_preview_mode = webPreviewMode;
  }
  return null;
}

export function discoverMockFeeds({ url }: ParsedBrowserMockArgs<"discover_feeds">) {
  if (/\.(xml|rss|atom|json)$/i.test(url) || /\/feed\/?$/i.test(url)) {
    return [{ url, title: "" }];
  }
  return [
    { url: `${url.replace(/\/$/, "")}/feed`, title: "Main Feed" },
    {
      url: `${url.replace(/\/$/, "")}/comments/feed`,
      title: "Comments Feed",
    },
  ];
}
