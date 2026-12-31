import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { parse } from "valibot";
import {
  type AppError,
  type CommandArgsSchemaRegistry,
  commandArgsSchemas,
  SettingsProfileSchema,
} from "@/api/schemas";
import { type InvokableCommandName, isInvokableCommandName } from "@/api/tauri-commands/command-names";
import { DEFAULT_PLATFORM_INFO } from "@/constants/platform";
import * as accountFeedMockCommands from "@/dev/mock-account-feed-commands";
import * as articleMockCommands from "@/dev/mock-article-commands";
import type { MockCommandWithArgs, ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockAccounts } from "@/dev/mock-data";
import * as feedTagMockCommands from "@/dev/mock-feed-tag-commands";
import { cloneMockResponse } from "@/dev/mock-response";
import {
  captureDevMockWindowGlobals,
  createDevMockWindowGlobalsRestore,
  defineDevMockWindowGlobal,
  type RestoreDevMocks,
  recordDevMockUnknownCommand,
  resetDevMockDiagnostics,
  resetDevMockExternalOpens,
  setDevMockWindowGlobal,
} from "@/dev/mock-runtime";
import * as runtimeMockCommands from "@/dev/mock-runtime-commands";
import type { DevLocalSyncSettings } from "@/dev/mock-settings-commands";
import * as settingsMockCommands from "@/dev/mock-settings-commands";
import { resetDevMockDataState } from "@/dev/mock-state";
import * as tagMockCommands from "@/dev/mock-tag-commands";
import i18n from "@/lib/i18n";
import type { RuntimeSchema } from "@/schemas/parse";

export const DEV_MOCK_PLATFORM_INFO = DEFAULT_PLATFORM_INFO;
const desktopOnlyRaindrop = (): AppError => ({
  type: "UserVisible",
  message: "Raindrop requires the desktop app.",
});
const desktopOnlyTagFiles = (): AppError => ({
  type: "UserVisible",
  message: i18n.t("reader:feed_tags.desktop_only"),
});

type MockCommandArgsSchema = RuntimeSchema<Record<string, unknown>>;
const browserMockCommandArgsSchemas: CommandArgsSchemaRegistry = commandArgsSchemas satisfies Record<
  string,
  MockCommandArgsSchema
>;
type RawMockIpcPayload = unknown;

const mockCloudflareAccessClientIds = new Map<string, string>();

const mockLocalSyncSettings = new Map<string, DevLocalSyncSettings>();

let mockNotificationHistory = [
  {
    recorded_at: "2026-12-24T09:12:00+09:00",
    severity: "error" as const,
    message: "Sync failed: Network error",
    account_name: "Demo Account",
    feed_title: null,
  },
  {
    recorded_at: "2026-12-24T08:03:00+09:00",
    severity: "warning" as const,
    message: "Sync completed with warnings",
    account_name: "Demo Account",
    feed_title: "Example Feed",
  },
];

export type { RestoreDevMocks } from "@/dev/mock-runtime";

function parseBrowserMockArgs<TCommand extends MockCommandWithArgs>(
  command: TCommand,
  rawIpcPayload: RawMockIpcPayload,
): ParsedBrowserMockArgs<TCommand>;
function parseBrowserMockArgs(command: MockCommandWithArgs, rawIpcPayload: RawMockIpcPayload): Record<string, unknown> {
  return parse(browserMockCommandArgsSchemas[command], rawIpcPayload);
}

function resetDevMockState() {
  resetDevMockDataState();
  resetDevMockDiagnostics();
  resetDevMockExternalOpens();
  mockLocalSyncSettings.clear();
  mockCloudflareAccessClientIds.clear();
}

export function setupDevMocks(
  databaseErrorKinds: Partial<Record<InvokableCommandName, NonNullable<AppError["kind"]>>> = {},
): RestoreDevMocks {
  const restoreWindowGlobals = createDevMockWindowGlobalsRestore(captureDevMockWindowGlobals());

  if (window.__TAURI_INTERNALS__ && !window.__DEV_BROWSER_MOCKS__ && !window.__ULTRA_RSS_BROWSER_MOCKS__) {
    defineDevMockWindowGlobal("__DEV_BROWSER_MOCKS__", false);
    defineDevMockWindowGlobal("__ULTRA_RSS_BROWSER_MOCKS__", false);
  }
  if (window.__TAURI_INTERNALS__ && !window.__DEV_BROWSER_MOCKS__) return restoreWindowGlobals;

  resetDevMockState();
  setDevMockWindowGlobal("__DEV_BROWSER_MOCKS__");
  setDevMockWindowGlobal("__ULTRA_RSS_BROWSER_MOCKS__");

  const feedIntegrityReport = { orphaned_article_count: 0, orphaned_feeds: [] };

  console.info("[dev-mocks] Tauri not detected, injecting mock IPC with rich data for browser debugging");

  mockWindows("main");
  mockIPC(async (cmd, rawIpcPayload) => {
    if (!isInvokableCommandName(cmd)) {
      throw recordDevMockUnknownCommand(cmd);
    }
    const kind = databaseErrorKinds[cmd];
    if (kind !== undefined) {
      throw { type: "UserVisible", message: "Mock database operation failed.", kind } satisfies AppError;
    }
    switch (cmd) {
      case "plugin:window|set_badge_count":
        return null;

      case "list_accounts":
        return cloneMockResponse(mockAccounts);

      case "add_account":
        return accountFeedMockCommands.addMockAccount(
          parseBrowserMockArgs("add_account", rawIpcPayload),
          mockCloudflareAccessClientIds,
        );
      case "update_account_sync":
        return accountFeedMockCommands.updateMockAccountSync(
          parseBrowserMockArgs("update_account_sync", rawIpcPayload),
        );
      case "get_account_cloudflare_access":
        return accountFeedMockCommands.getMockAccountCloudflareAccess(
          parseBrowserMockArgs("get_account_cloudflare_access", rawIpcPayload),
          mockCloudflareAccessClientIds,
        );
      case "update_account_credentials":
        return accountFeedMockCommands.updateMockAccountCredentials(
          parseBrowserMockArgs("update_account_credentials", rawIpcPayload),
          mockCloudflareAccessClientIds,
        );
      case "rename_account":
        return accountFeedMockCommands.renameMockAccount(parseBrowserMockArgs("rename_account", rawIpcPayload));
      case "test_account_connection":
        return accountFeedMockCommands.testMockAccountConnection(
          parseBrowserMockArgs("test_account_connection", rawIpcPayload),
        );
      case "delete_account":
        return accountFeedMockCommands.deleteMockAccount(
          parseBrowserMockArgs("delete_account", rawIpcPayload),
          mockCloudflareAccessClientIds,
        );

      case "set_local_mcp_organization_access":
        parseBrowserMockArgs("set_local_mcp_organization_access", rawIpcPayload);
        throw desktopOnlyTagFiles();
      case "set_local_mcp_read_access":
        parseBrowserMockArgs("set_local_mcp_read_access", rawIpcPayload);
        throw desktopOnlyTagFiles();
      case "get_local_mcp_access":
        parseBrowserMockArgs("get_local_mcp_access", rawIpcPayload);
        return {
          status: "unsupported",
          read_granted: false,
          organization_status: "unsupported",
          organization_granted: false,
          legacy_inbox_only: false,
          command: null,
        };
      case "get_feed_tag_sync":
        parseBrowserMockArgs("get_feed_tag_sync", rawIpcPayload);
        return {
          configured: false,
          enabled: false,
          changes: [],
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        };
      case "configure_feed_tag_sync":
        parseBrowserMockArgs("configure_feed_tag_sync", rawIpcPayload);
        return false;
      case "run_feed_tag_sync":
        return [];
      case "get_sync_state":
        return false;
      case "get_account_sync_status":
        return accountFeedMockCommands.getMockAccountSyncStatus(
          parseBrowserMockArgs("get_account_sync_status", rawIpcPayload),
        );
      case "get_local_feed_sync_statuses":
        return accountFeedMockCommands.getMockLocalFeedSyncStatuses(
          parseBrowserMockArgs("get_local_feed_sync_statuses", rawIpcPayload),
        );
      case "get_remote_feed_sync_statuses":
        return accountFeedMockCommands.getMockRemoteFeedSyncStatuses(
          parseBrowserMockArgs("get_remote_feed_sync_statuses", rawIpcPayload),
        );

      case "list_folders":
        return accountFeedMockCommands.listMockFolders(parseBrowserMockArgs("list_folders", rawIpcPayload));
      case "create_folder":
        return accountFeedMockCommands.createMockFolder(parseBrowserMockArgs("create_folder", rawIpcPayload));
      case "rename_folder":
        return accountFeedMockCommands.renameMockFolder(parseBrowserMockArgs("rename_folder", rawIpcPayload));
      case "reorder_folders":
        return accountFeedMockCommands.reorderMockFoldersManually(
          parseBrowserMockArgs("reorder_folders", rawIpcPayload),
        );
      case "reset_folder_order":
        return accountFeedMockCommands.resetMockFolderOrder(parseBrowserMockArgs("reset_folder_order", rawIpcPayload));

      case "list_feeds":
        return accountFeedMockCommands.listMockFeeds(parseBrowserMockArgs("list_feeds", rawIpcPayload));
      case "add_local_feed":
        return accountFeedMockCommands.addMockLocalFeed(parseBrowserMockArgs("add_local_feed", rawIpcPayload));

      case "get_article":
        return articleMockCommands.getMockArticle(parseBrowserMockArgs("get_article", rawIpcPayload));
      case "list_articles":
        return articleMockCommands.listMockArticles(parseBrowserMockArgs("list_articles", rawIpcPayload));
      case "list_account_articles":
        return articleMockCommands.listMockAccountArticles(
          parseBrowserMockArgs("list_account_articles", rawIpcPayload),
        );
      case "list_feed_article_summaries":
        return articleMockCommands.listMockFeedArticleSummaries(
          parseBrowserMockArgs("list_feed_article_summaries", rawIpcPayload),
        );
      case "list_feed_starred_counts":
        return articleMockCommands.listMockFeedStarredCounts(
          parseBrowserMockArgs("list_feed_starred_counts", rawIpcPayload),
        );
      case "list_feed_tagged_articles":
        return articleMockCommands.listMockFeedTaggedArticles(
          parseBrowserMockArgs("list_feed_tagged_articles", rawIpcPayload),
        );
      case "search_feed_tagged_articles":
        return articleMockCommands.searchMockFeedTaggedArticles(
          parseBrowserMockArgs("search_feed_tagged_articles", rawIpcPayload),
        );
      case "count_feed_tagged_unread_articles":
        return articleMockCommands.countMockFeedTaggedUnreadArticles(
          parseBrowserMockArgs("count_feed_tagged_unread_articles", rawIpcPayload),
        );
      case "list_folder_articles":
        return articleMockCommands.listMockFolderArticles(parseBrowserMockArgs("list_folder_articles", rawIpcPayload));
      case "count_account_unread_articles":
        return articleMockCommands.countMockAccountUnreadArticles(
          parseBrowserMockArgs("count_account_unread_articles", rawIpcPayload),
        );
      case "count_account_starred_articles":
        return articleMockCommands.countMockAccountStarredArticles(
          parseBrowserMockArgs("count_account_starred_articles", rawIpcPayload),
        );
      case "mark_account_read":
        return articleMockCommands.markMockAccountRead(parseBrowserMockArgs("mark_account_read", rawIpcPayload));
      case "mark_account_starred_read":
        return articleMockCommands.markMockAccountStarredRead(
          parseBrowserMockArgs("mark_account_starred_read", rawIpcPayload),
        );
      case "count_old_unread_articles":
        return articleMockCommands.countMockOldUnreadArticles(
          parseBrowserMockArgs("count_old_unread_articles", rawIpcPayload),
        );
      case "mark_old_unread_read":
        return articleMockCommands.markMockOldUnreadRead(parseBrowserMockArgs("mark_old_unread_read", rawIpcPayload));
      case "unstar_account_articles":
        return articleMockCommands.unstarMockAccountArticles(
          parseBrowserMockArgs("unstar_account_articles", rawIpcPayload),
        );
      case "list_starred_articles":
        return articleMockCommands.listMockStarredArticles(
          parseBrowserMockArgs("list_starred_articles", rawIpcPayload),
        );
      case "list_recent_articles":
        return articleMockCommands.listMockRecentArticles(parseBrowserMockArgs("list_recent_articles", rawIpcPayload));

      case "get_feed_integrity_report":
        return runtimeMockCommands.getMockFeedIntegrityReport(feedIntegrityReport);
      case "cleanup_feed_integrity_orphans":
        return articleMockCommands.cleanupMockFeedIntegrityOrphans(
          parseBrowserMockArgs("cleanup_feed_integrity_orphans", rawIpcPayload),
          feedIntegrityReport,
        );
      case "search_articles":
        return articleMockCommands.searchMockArticles(parseBrowserMockArgs("search_articles", rawIpcPayload));
      case "list_mute_keywords":
        return articleMockCommands.listMockMuteKeywords();
      case "create_mute_keyword":
        return articleMockCommands.createMockMuteKeyword(parseBrowserMockArgs("create_mute_keyword", rawIpcPayload));
      case "update_mute_keyword":
        return articleMockCommands.updateMockMuteKeyword(parseBrowserMockArgs("update_mute_keyword", rawIpcPayload));
      case "delete_mute_keyword":
        return articleMockCommands.deleteMockMuteKeyword(parseBrowserMockArgs("delete_mute_keyword", rawIpcPayload));
      case "mark_article_read":
        return articleMockCommands.markMockArticleRead(parseBrowserMockArgs("mark_article_read", rawIpcPayload));
      case "record_article_view":
        return articleMockCommands.recordMockArticleView(parseBrowserMockArgs("record_article_view", rawIpcPayload));
      case "clear_article_view_history":
        return articleMockCommands.clearMockArticleViewHistory(
          parseBrowserMockArgs("clear_article_view_history", rawIpcPayload),
        );
      case "mark_articles_read":
        return articleMockCommands.markMockArticlesRead(parseBrowserMockArgs("mark_articles_read", rawIpcPayload));
      case "mark_feed_read":
        return articleMockCommands.markMockFeedRead(parseBrowserMockArgs("mark_feed_read", rawIpcPayload));
      case "mark_feed_tag_read":
        return articleMockCommands.markMockFeedTagRead(parseBrowserMockArgs("mark_feed_tag_read", rawIpcPayload));
      case "mark_folder_read":
        return articleMockCommands.markMockFolderRead(parseBrowserMockArgs("mark_folder_read", rawIpcPayload));
      case "toggle_article_star":
        return articleMockCommands.toggleMockArticleStar(parseBrowserMockArgs("toggle_article_star", rawIpcPayload));

      case "get_preferences":
        return settingsMockCommands.getMockPreferences();
      case "set_preference":
        return settingsMockCommands.setMockPreference(parseBrowserMockArgs("set_preference", rawIpcPayload));
      case "get_local_account_sync_settings":
        return settingsMockCommands.getMockLocalAccountSyncSettings(
          parseBrowserMockArgs("get_local_account_sync_settings", rawIpcPayload),
          mockLocalSyncSettings,
        );
      case "set_local_account_sync_settings":
        return settingsMockCommands.setMockLocalAccountSyncSettings(
          parseBrowserMockArgs("set_local_account_sync_settings", rawIpcPayload),
          mockLocalSyncSettings,
        );
      case "export_local_account_sync_operations":
        parseBrowserMockArgs("export_local_account_sync_operations", rawIpcPayload);
        return { operations_written: 0 };
      case "import_local_account_sync_operations":
        parseBrowserMockArgs("import_local_account_sync_operations", rawIpcPayload);
        return {
          loaded_operations: 0,
          foreign_operations_skipped: 0,
          applied_operations: 0,
          rejected_operations: 0,
          rejected_files: 0,
          conflicted_candidates: 0,
          applied: true,
          folders_upserted: 0,
          feeds_upserted: 0,
          article_states_applied: 0,
          tags_upserted: 0,
          tags_removed: 0,
          article_tags_added: 0,
          article_tags_removed: 0,
          mute_keywords_upserted: 0,
          mute_keywords_removed: 0,
          unmatched_article_keys: 0,
          skipped_removed_tags: 0,
          conflict_count: 0,
        };
      case "export_settings_profile":
        return settingsMockCommands.exportMockSettingsProfile();
      case "export_settings_profile_to_file":
        parseBrowserMockArgs("export_settings_profile_to_file", rawIpcPayload);
        return null;
      case "preview_settings_profile_import": {
        const { profileJson } = parseBrowserMockArgs("preview_settings_profile_import", rawIpcPayload);
        return settingsMockCommands.importSettingsProfileIntoDevMocks(
          parse(SettingsProfileSchema, JSON.parse(profileJson)),
          "preview",
        );
      }
      case "import_settings_profile": {
        const { profileJson } = parseBrowserMockArgs("import_settings_profile", rawIpcPayload);
        return settingsMockCommands.importSettingsProfileIntoDevMocks(
          parse(SettingsProfileSchema, JSON.parse(profileJson)),
          "apply",
        );
      }
      case "set_mute_auto_mark_read":
        return settingsMockCommands.setMockMuteAutoMarkRead(
          parseBrowserMockArgs("set_mute_auto_mark_read", rawIpcPayload),
        );
      case "get_credential_storage":
        return settingsMockCommands.getMockCredentialStorage();
      case "set_credential_storage":
        return settingsMockCommands.setMockCredentialStorage(
          parseBrowserMockArgs("set_credential_storage", rawIpcPayload),
        );
      case "get_platform_info":
        return cloneMockResponse(DEV_MOCK_PLATFORM_INFO);
      case "reset_oversized_dev_credentials_store":
        return false;
      case "get_dev_runtime_options":
        return settingsMockCommands.getMockDevRuntimeOptions();
      case "export_opml_to_file":
        parseBrowserMockArgs("export_opml_to_file", rawIpcPayload);
        return { file_name: "feeds.opml", export_id: "de305d54-75b4-431b-adb2-eb6b9e546014" };
      case "reveal_exported_opml":
        parseBrowserMockArgs("reveal_exported_opml", rawIpcPayload);
        return null;

      case "export_migration_bundle":
        parseBrowserMockArgs("export_migration_bundle", rawIpcPayload);
        throw { type: "UserVisible", message: i18n.t("settings:migrationBundle.desktop") } satisfies AppError;
      case "export_feed_tags":
        parseBrowserMockArgs("export_feed_tags", rawIpcPayload);
        throw desktopOnlyTagFiles();
      case "preview_feed_tag_import":
        parseBrowserMockArgs("preview_feed_tag_import", rawIpcPayload);
        throw desktopOnlyTagFiles();
      case "import_feed_tags":
        parseBrowserMockArgs("import_feed_tags", rawIpcPayload);
        throw desktopOnlyTagFiles();
      case "list_feed_tags":
        return feedTagMockCommands.listMockFeedTags(parseBrowserMockArgs("list_feed_tags", rawIpcPayload));
      case "reorder_feed_tags":
        return feedTagMockCommands.reorderMockFeedTags(parseBrowserMockArgs("reorder_feed_tags", rawIpcPayload));
      case "create_feed_tag":
        return feedTagMockCommands.createMockFeedTag(parseBrowserMockArgs("create_feed_tag", rawIpcPayload));
      case "rename_feed_tag":
        return feedTagMockCommands.renameMockFeedTag(parseBrowserMockArgs("rename_feed_tag", rawIpcPayload));
      case "delete_feed_tag":
        return feedTagMockCommands.deleteMockFeedTag(parseBrowserMockArgs("delete_feed_tag", rawIpcPayload));
      case "add_feed_tag_links":
        return feedTagMockCommands.changeMockFeedTagLinks(
          parseBrowserMockArgs("add_feed_tag_links", rawIpcPayload),
          "add",
        );
      case "remove_feed_tag_links":
        return feedTagMockCommands.changeMockFeedTagLinks(
          parseBrowserMockArgs("remove_feed_tag_links", rawIpcPayload),
          "remove",
        );
      case "list_tags":
        return tagMockCommands.listMockTags();
      case "reorder_tags":
        return tagMockCommands.reorderMockTags(parseBrowserMockArgs("reorder_tags", rawIpcPayload));
      case "create_tag":
        return tagMockCommands.createMockTag(parseBrowserMockArgs("create_tag", rawIpcPayload));
      case "create_tag_and_assign_article":
        return tagMockCommands.createMockTagAndAssignArticle(
          parseBrowserMockArgs("create_tag_and_assign_article", rawIpcPayload),
        );
      case "rename_tag":
        return tagMockCommands.renameMockTag(parseBrowserMockArgs("rename_tag", rawIpcPayload));
      case "delete_tag":
        return tagMockCommands.deleteMockTag(parseBrowserMockArgs("delete_tag", rawIpcPayload));
      case "tag_article":
        return tagMockCommands.tagMockArticle(parseBrowserMockArgs("tag_article", rawIpcPayload));
      case "untag_article":
        return tagMockCommands.untagMockArticle(parseBrowserMockArgs("untag_article", rawIpcPayload));
      case "get_article_tags":
        return tagMockCommands.getMockArticleTags(parseBrowserMockArgs("get_article_tags", rawIpcPayload));
      case "list_articles_by_tag":
        return tagMockCommands.listMockArticlesByTag(parseBrowserMockArgs("list_articles_by_tag", rawIpcPayload));
      case "get_tag_article_counts":
        return tagMockCommands.getMockTagArticleCounts(parseBrowserMockArgs("get_tag_article_counts", rawIpcPayload));

      case "check_browser_embed_support":
        return runtimeMockCommands.checkMockBrowserEmbedSupport(
          parseBrowserMockArgs("check_browser_embed_support", rawIpcPayload),
        );
      case "create_or_update_browser_webview":
        return runtimeMockCommands.createOrUpdateMockBrowserWebview(
          parseBrowserMockArgs("create_or_update_browser_webview", rawIpcPayload),
        );
      case "set_browser_webview_bounds":
        parseBrowserMockArgs("set_browser_webview_bounds", rawIpcPayload);
        return null;
      case "focus_browser_webview":
        return null;

      case "delete_feed":
        return accountFeedMockCommands.deleteMockFeed(parseBrowserMockArgs("delete_feed", rawIpcPayload));
      case "rename_feed":
        return accountFeedMockCommands.renameMockFeed(parseBrowserMockArgs("rename_feed", rawIpcPayload));
      case "update_feed_folder":
        return accountFeedMockCommands.updateMockFeedFolder(parseBrowserMockArgs("update_feed_folder", rawIpcPayload));
      case "update_feed_url":
        return accountFeedMockCommands.updateMockFeedUrl(parseBrowserMockArgs("update_feed_url", rawIpcPayload));
      case "update_feed_display_settings":
        return accountFeedMockCommands.updateMockFeedDisplaySettings(
          parseBrowserMockArgs("update_feed_display_settings", rawIpcPayload),
        );
      case "discover_feeds":
        return accountFeedMockCommands.discoverMockFeeds(parseBrowserMockArgs("discover_feeds", rawIpcPayload));
      case "get_feed_site_domain_approval":
        return accountFeedMockCommands.getMockFeedSiteDomainApproval(
          parseBrowserMockArgs("get_feed_site_domain_approval", rawIpcPayload),
        );
      case "set_feed_site_domain_approval":
        return accountFeedMockCommands.setMockFeedSiteDomainApproval(
          parseBrowserMockArgs("set_feed_site_domain_approval", rawIpcPayload),
        );

      case "open_in_browser": {
        const { url } = parseBrowserMockArgs("open_in_browser", rawIpcPayload);
        return runtimeMockCommands.openMockBrowserUrl(url);
      }
      case "plugin:opener|open_url": {
        const { url } = parseBrowserMockArgs("plugin:opener|open_url", rawIpcPayload);
        return runtimeMockCommands.openMockUrlWithPlugin(url);
      }
      case "plugin:event|listen":
        return 1;
      case "plugin:event|unlisten":
        return null;

      case "get_browser_webview_current_url":
        return runtimeMockCommands.getMockBrowserWebviewCurrentUrl();
      case "go_back_browser_webview":
      case "go_forward_browser_webview":
      case "reload_browser_webview":
        return runtimeMockCommands.getMockBrowserWebviewNavigationState();
      case "close_browser_webview":
        if (rawIpcPayload !== undefined) parseBrowserMockArgs("close_browser_webview", rawIpcPayload);
        return runtimeMockCommands.closeMockBrowserWebview();

      case "trigger_sync":
        return runtimeMockCommands.triggerMockSync();
      case "trigger_startup_sync":
        parseBrowserMockArgs("trigger_startup_sync", rawIpcPayload);
        return runtimeMockCommands.triggerMockStartupSync();
      case "trigger_sync_account":
        parseBrowserMockArgs("trigger_sync_account", rawIpcPayload);
        return runtimeMockCommands.triggerMockAccountSync();
      case "trigger_sync_feed":
        return runtimeMockCommands.triggerMockFeedSync(parseBrowserMockArgs("trigger_sync_feed", rawIpcPayload));
      case "trigger_automatic_sync":
        return runtimeMockCommands.getMockAutomaticSyncResult();
      case "trigger_wake_sync":
        return [];
      case "import_opml":
        parseBrowserMockArgs("import_opml", rawIpcPayload);
        throw {
          type: "UserVisible",
          message: "Browser-only dev mocks do not import OPML because it would create feeds.",
        };
      case "copy_to_clipboard":
        parseBrowserMockArgs("copy_to_clipboard", rawIpcPayload);
        return null;
      case "add_to_reading_list": {
        const { url } = parseBrowserMockArgs("add_to_reading_list", rawIpcPayload);
        return runtimeMockCommands.addMockUrlToReadingList(url);
      }
      case "has_raindrop_token":
      case "remove_raindrop_token":
        throw desktopOnlyRaindrop();
      case "set_raindrop_token":
        parseBrowserMockArgs("set_raindrop_token", rawIpcPayload);
        throw desktopOnlyRaindrop();
      case "save_to_raindrop":
        parseBrowserMockArgs("save_to_raindrop", rawIpcPayload);
        throw desktopOnlyRaindrop();
      case "get_database_info":
        return runtimeMockCommands.getMockDatabaseInfo();
      case "vacuum_database":
        return runtimeMockCommands.getMockVacuumDatabaseResult();
      case "backup_database":
        return null;
      case "open_log_dir":
        return null;
      case "open_sync_folder":
        parseBrowserMockArgs("open_sync_folder", rawIpcPayload);
        return null;
      case "record_notification_history_entry":
        parseBrowserMockArgs("record_notification_history_entry", rawIpcPayload);
        return null;
      case "list_notification_history":
        return mockNotificationHistory;
      case "clear_notification_history":
        mockNotificationHistory = [];
        return null;
      case "record_read_diagnostics_batch":
        parseBrowserMockArgs("record_read_diagnostics_batch", rawIpcPayload);
        return null;
      case "check_for_update":
        return null;
      case "get_release_history":
        parseBrowserMockArgs("get_release_history", rawIpcPayload);
        return {
          releases: [
            { version: "0.67.58", body: "## Features\n- Read release notes in the app." },
            { version: "0.67.57", body: "## Bug Fixes\n- Keep update feedback visible while downloading." },
          ],
          has_more: false,
        };
      case "get_release_notes":
        parseBrowserMockArgs("get_release_notes", rawIpcPayload);
        return {
          body: "## 🚀 Features\n- Read release notes in the app.\n\n## 🐛 Bug Fixes\n- Keep update feedback visible while downloading.",
        };
      case "download_update":
        parseBrowserMockArgs("download_update", rawIpcPayload);
        return false;
      case "restart_app":
        return null;

      default:
        throw recordDevMockUnknownCommand(cmd);
    }
  });

  return restoreWindowGlobals;
}
