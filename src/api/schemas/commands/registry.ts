import type { BaseIssue, BaseSchema } from "valibot";
import type { InvokableCommandName } from "@/api/tauri-commands/command-names";
import { configureFeedTagSyncArgs, getFeedTagSyncArgs, setLocalMcpAccessArgs } from "../feed-tag-sync";
import { recordNotificationHistoryEntryArgs } from "../notification-history";
import { downloadUpdateArgs, getReleaseHistoryArgs, getReleaseNotesArgs } from "../update-info";
import {
  addAccountArgs,
  deleteAccountArgs,
  getAccountCloudflareAccessArgs,
  getAccountSyncStatusArgs,
  getLocalFeedSyncStatusesArgs,
  getRemoteFeedSyncStatusesArgs,
  renameAccountArgs,
  startupSyncArgs,
  syncAccountArgs,
  testAccountConnectionArgs,
  updateAccountCredentialsArgs,
  updateAccountSyncArgs,
} from "./account";
import {
  cleanupFeedIntegrityOrphansArgs,
  clearArticleViewHistoryArgs,
  countAccountStarredArticlesArgs,
  countAccountUnreadArticlesArgs,
  countFeedTaggedUnreadArticlesArgs,
  getArticleArgs,
  listAccountArticlesArgs,
  listArticlesArgs,
  listFeedArticleSummariesArgs,
  listFeedStarredCountsArgs,
  listFeedTaggedArticlesArgs,
  listFolderArticlesArgs,
  listRecentArticlesArgs,
  listStarredArticlesArgs,
  markAccountReadArgs,
  markArticleReadArgs,
  markArticlesReadArgs,
  markFeedReadArgs,
  markFeedTagReadArgs,
  markFolderReadArgs,
  oldUnreadArticlesArgs,
  recordArticleViewArgs,
  searchArticlesArgs,
  searchFeedTaggedArticlesArgs,
  toggleArticleStarArgs,
  unstarAccountArticlesArgs,
} from "./article";
import {
  checkBrowserEmbedSupportArgs,
  closeBrowserWebviewArgs,
  createOrUpdateBrowserWebviewArgs,
  setBrowserWebviewBoundsArgs,
} from "./browser-webview";
import { setCredentialStorageArgs } from "./credential-storage";
import {
  addLocalFeedArgs,
  createFolderArgs,
  deleteFeedArgs,
  discoverFeedsArgs,
  listFeedsArgs,
  listFoldersArgs,
  renameFeedArgs,
  renameFolderArgs,
  reorderFoldersArgs,
  resetFolderOrderArgs,
  syncFeedArgs,
  updateFeedDisplaySettingsArgs,
  updateFeedFolderArgs,
  updateFeedUrlArgs,
} from "./feed-folder";
import {
  addFeedTagLinksArgs,
  createFeedTagArgs,
  deleteFeedTagArgs,
  exportFeedTagsArgs,
  importFeedTagsArgs,
  listFeedTagsArgs,
  previewFeedTagImportArgs,
  removeFeedTagLinksArgs,
  renameFeedTagArgs,
  reorderFeedTagsArgs,
} from "./feed-tag";
import {
  addToReadingListArgs,
  copyToClipboardArgs,
  exportOpmlToFileArgs,
  importOpmlArgs,
  openExternalUrlArgs,
  openInBrowserArgs,
  revealExportedOpmlArgs,
  setPreferenceArgs,
} from "./integration";
import {
  exportLocalAccountSyncOperationsArgs,
  getLocalAccountSyncSettingsArgs,
  importLocalAccountSyncOperationsArgs,
  openSyncFolderArgs,
  setLocalAccountSyncSettingsArgs,
} from "./local-account-sync";
import {
  createMuteKeywordArgs,
  deleteMuteKeywordArgs,
  setMuteAutoMarkReadArgs,
  updateMuteKeywordArgs,
} from "./mute-keyword";
import { recordReadDiagnosticsBatchArgs } from "./read-diagnostics";
import { exportSettingsProfileToFileArgs, importSettingsProfileArgs } from "./settings-profile";
import {
  createTagAndAssignArticleArgs,
  createTagArgs,
  deleteTagArgs,
  getArticleTagsArgs,
  getTagArticleCountsArgs,
  listArticlesByTagArgs,
  renameTagArgs,
  reorderTagsArgs,
  tagArticleArgs,
  untagArticleArgs,
} from "./tag";

type CommandArgsSchema = BaseSchema<Record<string, unknown>, Record<string, unknown>, BaseIssue<unknown>>;

export const commandArgsSchemas = {
  list_folders: listFoldersArgs,
  list_feeds: listFeedsArgs,
  get_article: getArticleArgs,
  list_articles: listArticlesArgs,
  list_account_articles: listAccountArticlesArgs,
  list_feed_article_summaries: listFeedArticleSummariesArgs,
  list_feed_starred_counts: listFeedStarredCountsArgs,
  list_folder_articles: listFolderArticlesArgs,
  list_feed_tagged_articles: listFeedTaggedArticlesArgs,
  search_feed_tagged_articles: searchFeedTaggedArticlesArgs,
  count_feed_tagged_unread_articles: countFeedTaggedUnreadArticlesArgs,
  list_starred_articles: listStarredArticlesArgs,
  list_recent_articles: listRecentArticlesArgs,
  count_account_unread_articles: countAccountUnreadArticlesArgs,
  count_account_starred_articles: countAccountStarredArticlesArgs,
  mark_account_read: markAccountReadArgs,
  mark_account_starred_read: markAccountReadArgs,
  count_old_unread_articles: oldUnreadArticlesArgs,
  mark_old_unread_read: oldUnreadArticlesArgs,
  unstar_account_articles: unstarAccountArticlesArgs,
  cleanup_feed_integrity_orphans: cleanupFeedIntegrityOrphansArgs,
  search_articles: searchArticlesArgs,
  mark_article_read: markArticleReadArgs,
  record_article_view: recordArticleViewArgs,
  clear_article_view_history: clearArticleViewHistoryArgs,
  mark_articles_read: markArticlesReadArgs,
  toggle_article_star: toggleArticleStarArgs,
  mark_feed_read: markFeedReadArgs,
  mark_feed_tag_read: markFeedTagReadArgs,
  mark_folder_read: markFolderReadArgs,
  add_account: addAccountArgs,
  update_account_sync: updateAccountSyncArgs,
  update_account_credentials: updateAccountCredentialsArgs,
  rename_account: renameAccountArgs,
  test_account_connection: testAccountConnectionArgs,
  delete_account: deleteAccountArgs,
  get_account_cloudflare_access: getAccountCloudflareAccessArgs,
  get_account_sync_status: getAccountSyncStatusArgs,
  get_local_feed_sync_statuses: getLocalFeedSyncStatusesArgs,
  get_remote_feed_sync_statuses: getRemoteFeedSyncStatusesArgs,
  trigger_startup_sync: startupSyncArgs,
  trigger_sync_account: syncAccountArgs,
  trigger_sync_feed: syncFeedArgs,
  discover_feeds: discoverFeedsArgs,
  download_update: downloadUpdateArgs,
  add_local_feed: addLocalFeedArgs,
  create_folder: createFolderArgs,
  delete_feed: deleteFeedArgs,
  rename_feed: renameFeedArgs,
  update_feed_url: updateFeedUrlArgs,
  rename_folder: renameFolderArgs,
  reorder_folders: reorderFoldersArgs,
  reset_folder_order: resetFolderOrderArgs,
  update_feed_folder: updateFeedFolderArgs,
  update_feed_display_settings: updateFeedDisplaySettingsArgs,
  open_in_browser: openInBrowserArgs,
  "plugin:opener|open_url": openExternalUrlArgs,
  check_browser_embed_support: checkBrowserEmbedSupportArgs,
  close_browser_webview: closeBrowserWebviewArgs,
  create_or_update_browser_webview: createOrUpdateBrowserWebviewArgs,
  set_browser_webview_bounds: setBrowserWebviewBoundsArgs,
  import_opml: importOpmlArgs,
  export_opml_to_file: exportOpmlToFileArgs,
  reveal_exported_opml: revealExportedOpmlArgs,
  export_settings_profile_to_file: exportSettingsProfileToFileArgs,
  import_settings_profile: importSettingsProfileArgs,
  preview_settings_profile_import: importSettingsProfileArgs,
  set_credential_storage: setCredentialStorageArgs,
  get_release_history: getReleaseHistoryArgs,
  get_release_notes: getReleaseNotesArgs,
  set_preference: setPreferenceArgs,
  copy_to_clipboard: copyToClipboardArgs,
  add_to_reading_list: addToReadingListArgs,
  configure_feed_tag_sync: configureFeedTagSyncArgs,
  get_feed_tag_sync: getFeedTagSyncArgs,
  get_local_mcp_access: getFeedTagSyncArgs,
  set_local_mcp_organization_access: setLocalMcpAccessArgs,
  set_local_mcp_read_access: setLocalMcpAccessArgs,
  export_feed_tags: exportFeedTagsArgs,
  import_feed_tags: importFeedTagsArgs,
  preview_feed_tag_import: previewFeedTagImportArgs,
  list_feed_tags: listFeedTagsArgs,
  reorder_feed_tags: reorderFeedTagsArgs,
  create_feed_tag: createFeedTagArgs,
  rename_feed_tag: renameFeedTagArgs,
  delete_feed_tag: deleteFeedTagArgs,
  add_feed_tag_links: addFeedTagLinksArgs,
  remove_feed_tag_links: removeFeedTagLinksArgs,
  create_tag: createTagArgs,
  create_tag_and_assign_article: createTagAndAssignArticleArgs,
  rename_tag: renameTagArgs,
  delete_tag: deleteTagArgs,
  reorder_tags: reorderTagsArgs,
  tag_article: tagArticleArgs,
  untag_article: untagArticleArgs,
  get_article_tags: getArticleTagsArgs,
  list_articles_by_tag: listArticlesByTagArgs,
  get_tag_article_counts: getTagArticleCountsArgs,
  create_mute_keyword: createMuteKeywordArgs,
  update_mute_keyword: updateMuteKeywordArgs,
  delete_mute_keyword: deleteMuteKeywordArgs,
  set_mute_auto_mark_read: setMuteAutoMarkReadArgs,
  get_local_account_sync_settings: getLocalAccountSyncSettingsArgs,
  set_local_account_sync_settings: setLocalAccountSyncSettingsArgs,
  export_local_account_sync_operations: exportLocalAccountSyncOperationsArgs,
  import_local_account_sync_operations: importLocalAccountSyncOperationsArgs,
  open_sync_folder: openSyncFolderArgs,
  record_read_diagnostics_batch: recordReadDiagnosticsBatchArgs,
  record_notification_history_entry: recordNotificationHistoryEntryArgs,
} as const satisfies Partial<Record<InvokableCommandName, CommandArgsSchema>>;

export type CommandArgsSchemaRegistry = typeof commandArgsSchemas;
export type CommandWithArgs = keyof CommandArgsSchemaRegistry;

export function isCommandWithArgs(commandName: string): commandName is CommandWithArgs {
  // biome-ignore lint: Object.hasOwn is outside the current TypeScript lib target.
  return Object.prototype.hasOwnProperty.call(commandArgsSchemas, commandName);
}

export function getCommandArgsSchema<TCommand extends CommandWithArgs>(
  commandName: TCommand,
): CommandArgsSchemaRegistry[TCommand];
export function getCommandArgsSchema(commandName: string): CommandArgsSchema | undefined;
export function getCommandArgsSchema(commandName: string): CommandArgsSchema | undefined {
  if (isCommandWithArgs(commandName)) {
    return commandArgsSchemas[commandName];
  }

  return undefined;
}
