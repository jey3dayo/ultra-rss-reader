import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { getCommandArgsSchema } from "@/api/schemas";
import type {
  AccountDto,
  FeedArticleSummaryDto,
  LocalFeedSyncStatusDto,
  MuteKeywordDto,
  RemoteFeedSyncStatusDto,
  TagDto,
} from "@/api/tauri-commands";
import { isInvokableCommandName } from "@/api/tauri-commands/command-names";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import { parseWithSchema } from "@/schemas/parse";
import {
  createSampleAccounts,
  createSampleArticles,
  createSampleFeeds,
  createSampleFolders,
  createSampleMuteKeywords,
  createSampleTags,
} from "./api-fixtures";
import { mockSiteDomain } from "./site-domain-mock";
import { mockTauriRuntimeCommand } from "./tauri-runtime-mocks";
import type {
  RawMockTauriCommandArgs,
  ValidatedMockTauriCommandArgs,
  ValidatedMockTauriCommandCall,
} from "./tauri-types";

export { mockPlatformInfo } from "./tauri-runtime-mocks";

// --- Mock setup ---

export type MockHandler = (cmd: string, args: ValidatedMockTauriCommandArgs) => unknown;

let installedTauriMockWindowShim = false;

function ensureTauriMockWindow(): void {
  if (typeof globalThis.window !== "undefined") {
    return;
  }

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: globalThis,
    writable: true,
  });
  installedTauriMockWindowShim = true;
}

function restoreTauriMockWindow(): void {
  if (!installedTauriMockWindowShim) {
    return;
  }

  Reflect.deleteProperty(globalThis, "window");
  installedTauriMockWindowShim = false;
}

export function createTauriMockCallRecorder(handler?: MockHandler): {
  calls: ValidatedMockTauriCommandCall[];
  handler: MockHandler;
} {
  const calls: ValidatedMockTauriCommandCall[] = [];

  return {
    calls,
    handler: (cmd, args) => {
      calls.push({ cmd, args });
      return handler?.(cmd, args);
    },
  };
}

function isRecord(payload: unknown): payload is Record<string, unknown> {
  return typeof payload === "object" && payload !== null;
}

function toMockHandlerArgs(args: RawMockTauriCommandArgs): ValidatedMockTauriCommandArgs {
  return args as ValidatedMockTauriCommandArgs;
}

function validateArgs(cmd: string, payload: unknown): ValidatedMockTauriCommandArgs {
  const schema = getCommandArgsSchema(cmd);
  if (schema) {
    // Test IPC mocks fail fast so handlers never observe unvalidated command payloads.
    return toMockHandlerArgs(parseWithSchema(schema, payload));
  }
  return toMockHandlerArgs(isRecord(payload) ? payload : {});
}

function paginate<T>(items: readonly T[], args: ValidatedMockTauriCommandArgs): T[] {
  const offset = typeof args.offset === "number" ? args.offset : 0;
  const limit = typeof args.limit === "number" ? args.limit : 20;

  return items.slice(offset, offset + limit);
}

function mockSyncFolderName(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/u, "");
  if (!trimmed) return path;
  const parts = trimmed.split(/[\\/]/u);
  return parts.at(-1) || trimmed;
}

function createDefaultHandler(): MockHandler {
  const mockFeeds = createSampleFeeds();
  let mockArticles = createSampleArticles();
  let mockTags = createSampleTags();
  const mockLocalSyncSettings = new Map<
    string,
    {
      account_id: string;
      sync_folder_name: string;
      sync_folder_path: string;
      sync_account_id: string;
      device_id: string;
      enabled: boolean;
    }
  >();

  return (cmd, args) => {
    if (!isInvokableCommandName(cmd)) {
      throw new Error(`Unhandled Tauri mock command: ${cmd}`);
    }
    switch (cmd) {
      case "list_accounts":
        return createSampleAccounts();
      case "list_feeds":
        return structuredClone(mockFeeds.filter((f) => f.account_id === args.accountId));
      case "list_folders":
        return createSampleFolders().filter((folder) => folder.account_id === args.accountId);
      case "get_feed_site_domain_approval":
      case "set_feed_site_domain_approval":
        return mockSiteDomain(mockFeeds, cmd, args);
      case "get_local_feed_sync_statuses":
        return [] satisfies LocalFeedSyncStatusDto[];
      case "get_remote_feed_sync_statuses":
        return [] satisfies RemoteFeedSyncStatusDto[];
      case "get_article":
        return structuredClone(mockArticles.find((article) => article.id === args.articleId) ?? mockArticles[0]);
      case "list_articles":
        return structuredClone(
          paginate(
            mockArticles.filter(
              (a) =>
                a.feed_id === args.feedId && (!args.unreadOnly || !a.is_read) && (!args.starredOnly || a.is_starred),
            ),
            args,
          ),
        );
      case "list_account_articles":
        return structuredClone(
          paginate(
            mockArticles.filter((a) =>
              mockFeeds.some(
                (f) => f.id === a.feed_id && f.account_id === args.accountId && (!args.unreadOnly || !a.is_read),
              ),
            ),
            args,
          ),
        );
      case "list_folder_articles":
        return structuredClone(
          paginate(
            mockArticles.filter((a) =>
              mockFeeds.some((f) => {
                if (f.id !== a.feed_id || f.folder_id !== args.folderId) {
                  return false;
                }
                if (args.mode === "unread") {
                  return !a.is_read;
                }
                if (args.mode === "starred") {
                  return a.is_starred;
                }
                return true;
              }),
            ),
            args,
          ),
        );
      case "list_starred_articles":
        return structuredClone(
          paginate(
            mockArticles.filter((a) =>
              mockFeeds.some((f) => f.id === a.feed_id && f.account_id === args.accountId && a.is_starred),
            ),
            args,
          ),
        );
      case "list_feed_starred_counts":
        return mockFeeds
          .filter((feed) => feed.account_id === args.accountId)
          .map((feed) => ({
            feed_id: feed.id,
            starred_count: mockArticles.filter((article) => article.feed_id === feed.id && article.is_starred).length,
          }))
          .filter((count) => count.starred_count > 0);
      case "list_feed_article_summaries": {
        return mockFeeds
          .filter((feed) => feed.account_id === args.accountId)
          .map((feed): FeedArticleSummaryDto => {
            const feedArticles = mockArticles.filter((article) => article.feed_id === feed.id);
            const latestArticleAt =
              feedArticles
                .map((article) => article.published_at)
                .toSorted()
                .at(-1) ?? null;
            return {
              feed_id: feed.id,
              latest_article_at: latestArticleAt,
              last_seen_article_at: latestArticleAt,
              last_seen_article_probe_completed: false,
              starred_count: feedArticles.filter((article) => article.is_starred).length,
              // Deterministic stand-in for the backend's 30-day windowed count:
              // the mock article set is small and recent, so total-per-feed is a fine proxy.
              recent_article_count: feedArticles.length,
            };
          });
      }
      case "list_recent_articles": {
        return structuredClone(
          paginate(
            mockArticles
              .filter((article) =>
                mockFeeds.some(
                  (feed) =>
                    feed.id === article.feed_id &&
                    feed.account_id === args.accountId &&
                    (args.mode !== "unread" || !article.is_read) &&
                    (args.mode !== "starred" || article.is_starred),
                ),
              )
              .toReversed()
              .map((article) => ({
                ...article,
                viewed_at: "2026-04-20T10:00:00Z",
              })),
            args,
          ),
        );
      }
      case "count_account_unread_articles":
        return mockArticles.filter((a) =>
          mockFeeds.some((f) => f.id === a.feed_id && f.account_id === args.accountId && !a.is_read),
        ).length;
      case "count_account_starred_articles":
        return mockArticles.filter((a) =>
          mockFeeds.some((f) => f.id === a.feed_id && f.account_id === args.accountId && a.is_starred),
        ).length;
      case "get_feed_integrity_report":
        return { orphaned_article_count: 0, orphaned_feeds: [] };
      case "cleanup_feed_integrity_orphans":
        return {
          dry_run: args.dryRun,
          orphaned_article_count: 0,
          deleted_article_count: 0,
          ...(args.dryRun ? { orphaned_article_ids: [] } : {}),
        };
      case "add_account":
        return {
          id: "acc-new",
          kind: String(args.kind),
          name: String(args.name),
          display_name: String(args.name),
          icon_url: null,
          capabilities: {
            supports_folders: false,
            supports_starring: false,
            supports_search: false,
            supports_delta_sync: false,
            supports_remote_state: false,
          },
          username: null,
          server_url: args.serverUrl != null ? String(args.serverUrl) : null,
          sync_interval_secs: 3600,
          sync_on_startup: true,
          sync_on_wake: false,
          sync_enabled: true,
          keep_read_items_days: 30,
        } satisfies AccountDto;
      case "mark_article_read":
        mockArticles = mockArticles.map((article) =>
          article.id === args.articleId ? { ...article, is_read: args.read !== false } : article,
        );
        return null;
      case "mark_articles_read": {
        const articleIds = new Set(args.articleIds);
        mockArticles = mockArticles.map((article) =>
          articleIds.has(article.id) ? { ...article, is_read: true } : article,
        );
        return null;
      }
      case "mark_feed_read": {
        const markedArticleIds = mockArticles
          .filter((article) => article.feed_id === args.feedId && !article.is_read)
          .map((article) => article.id);
        mockArticles = mockArticles.map((article) =>
          article.feed_id === args.feedId ? { ...article, is_read: true } : article,
        );
        return markedArticleIds;
      }
      case "mark_feed_tag_read":
        return [];
      case "mark_folder_read": {
        const folderFeedIds = new Set(
          mockFeeds.filter((feed) => feed.folder_id === args.folderId).map((feed) => feed.id),
        );
        const markedArticleIds = mockArticles
          .filter((article) => folderFeedIds.has(article.feed_id) && !article.is_read)
          .map((article) => article.id);
        mockArticles = mockArticles.map((article) =>
          folderFeedIds.has(article.feed_id) ? { ...article, is_read: true } : article,
        );
        return markedArticleIds;
      }
      case "mark_account_read":
      case "mark_account_starred_read": {
        const accountFeedIds = new Set(
          mockFeeds.filter((feed) => feed.account_id === args.accountId).map((feed) => feed.id),
        );
        mockArticles = mockArticles.map((article) =>
          accountFeedIds.has(article.feed_id) && (cmd !== "mark_account_starred_read" || article.is_starred)
            ? { ...article, is_read: true }
            : article,
        );
        return null;
      }
      case "unstar_account_articles": {
        const accountFeedIds = new Set(
          mockFeeds.filter((feed) => feed.account_id === args.accountId).map((feed) => feed.id),
        );
        mockArticles = mockArticles.map((article) =>
          accountFeedIds.has(article.feed_id) ? { ...article, is_starred: false } : article,
        );
        return null;
      }
      case "mark_old_unread_read":
      case "record_article_view":
        return null;
      case "count_old_unread_articles":
        return 1;
      case "clear_article_view_history":
        return 1;
      case "toggle_article_star":
        mockArticles = mockArticles.map((article) =>
          article.id === args.articleId ? { ...article, is_starred: args.starred === true } : article,
        );
        return null;
      case "count_feed_tagged_unread_articles":
        return 0;
      case "list_feed_tagged_articles":
      case "search_feed_tagged_articles":
      case "search_articles":
        return structuredClone(paginate([], args));
      case "list_mute_keywords":
        return createSampleMuteKeywords();
      case "export_feed_tags":
        return null;
      case "preview_feed_tag_import":
        return { revision: "0".repeat(64), rows: [] };
      case "import_feed_tags":
        return false;
      case "set_local_mcp_organization_access":
      case "set_local_mcp_read_access":
        throw new Error("Local MCP is unsupported in the default mock");
      case "get_local_mcp_access":
        return {
          status: "unsupported",
          read_granted: false,
          organization_status: "unsupported",
          organization_granted: false,
          legacy_inbox_only: false,
          command: null,
        };
      case "get_feed_tag_sync":
        return {
          configured: false,
          enabled: false,
          changes: [],
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        };
      case "configure_feed_tag_sync":
        return false;
      case "run_feed_tag_sync":
        return [];
      case "list_feed_tags":
        return [];
      case "reorder_feed_tags": {
        const rawIds = args.orderedTagIds;
        if (Array.isArray(rawIds) && rawIds.length === 0) return [];
        throw { type: "UserVisible", message: "Feed tag list is out of date. Try again." };
      }
      case "list_tags":
        return structuredClone(mockTags);
      case "reorder_tags": {
        const rawIds = args.orderedTagIds;
        if (!Array.isArray(rawIds)) {
          throw { type: "UserVisible", message: "Tag list is out of date. Try again." };
        }
        const orderedTagIds = rawIds.filter((id: unknown): id is string => typeof id === "string");
        const byId = new Map(mockTags.map((tag) => [tag.id, tag]));
        if (
          orderedTagIds.length !== rawIds.length ||
          new Set(orderedTagIds).size !== orderedTagIds.length ||
          orderedTagIds.length !== mockTags.length ||
          orderedTagIds.some((id) => !byId.has(id))
        ) {
          throw { type: "UserVisible", message: "Tag list is out of date. Try again." };
        }
        const reordered: TagDto[] = [];
        for (const id of orderedTagIds) {
          const tag = byId.get(id);
          if (tag) reordered.push(tag);
        }
        mockTags = reordered;
        return structuredClone(mockTags);
      }
      case "create_tag": {
        const nextTag: TagDto = {
          id: `tag-${mockTags.length + 1}`,
          name: String(args.name),
          color: typeof args.color === "string" ? args.color : null,
        };
        mockTags = [...mockTags, nextTag];
        return structuredClone(nextTag);
      }
      case "rename_tag": {
        const targetTagId = String(args.tagId);
        const renamedTag = mockTags.find((tag) => tag.id === targetTagId);

        if (!renamedTag) {
          throw new Error("Tag not found");
        }

        const nextTag = {
          ...renamedTag,
          name: String(args.name),
          color: typeof args.color === "string" ? args.color : args.color === null ? null : renamedTag.color,
        };
        mockTags = mockTags.map((tag) => (tag.id === targetTagId ? nextTag : tag));
        return structuredClone(nextTag);
      }
      case "delete_tag":
        mockTags = mockTags.filter((tag) => tag.id !== String(args.tagId));
        return null;
      case "create_mute_keyword":
        return {
          id: "mute-new",
          keyword: String(args.keyword),
          scope: String(args.scope) as "title" | "body" | "title_and_body",
          created_at: "2026-04-15T01:00:00Z",
          updated_at: "2026-04-15T01:00:00Z",
        } satisfies MuteKeywordDto;
      case "update_mute_keyword": {
        const muteKeywords = createSampleMuteKeywords();
        return {
          id: String(args.muteKeywordId),
          keyword: muteKeywords[0]?.keyword ?? "Kindle Unlimited",
          scope: String(args.scope) as "title" | "body" | "title_and_body",
          created_at: muteKeywords[0]?.created_at ?? "2026-04-15T01:00:00Z",
          updated_at: "2026-04-15T01:10:00Z",
        } satisfies MuteKeywordDto;
      }
      case "delete_mute_keyword":
        return null;
      case "set_mute_auto_mark_read":
        return null;
      case "get_preferences":
        return {};
      case "set_preference":
        return null;
      case "get_local_account_sync_settings":
        return structuredClone(mockLocalSyncSettings.get(String(args.accountId)) ?? null);
      case "set_local_account_sync_settings": {
        const accountId = String(args.accountId);
        const syncFolderPath = String(args.syncFolderPath);
        const nextSettings = {
          account_id: accountId,
          sync_folder_name: mockSyncFolderName(syncFolderPath),
          sync_folder_path: syncFolderPath,
          sync_account_id: `dev-sync-${accountId}`,
          device_id: "dev-device",
          enabled: args.enabled !== false,
        };
        mockLocalSyncSettings.set(accountId, nextSettings);
        return structuredClone(nextSettings);
      }
      case "export_local_account_sync_operations":
        return { operations_written: 0 };
      case "import_local_account_sync_operations":
        return {
          applied: true,
          files_loaded: 0,
          operations_loaded: 0,
          rejected_files: 0,
          conflicted_candidates: 0,
          apply_report: {
            folders_upserted: 0,
            feeds_upserted: 0,
            article_states_upserted: 0,
            tags_upserted: 0,
            article_tags_upserted: 0,
            mute_keywords_upserted: 0,
          },
        };
      case "export_settings_profile_to_file":
        return null;
      case "get_tag_article_counts":
        return {};
      case "add_local_feed":
        return {
          id: "feed-new",
          account_id: args.accountId,
          folder_id: null,
          remote_id: null,
          title: "New Feed",
          url: args.url,
          site_url: args.url,
          icon_url: null,
          unread_count: 0,
          reader_mode: "inherit",
          web_preview_mode: "inherit",
          created_at: null,
        };
      case "test_account_connection":
        return createSampleAccounts().find((account) => account.id === args.accountId) ?? createSampleAccounts()[0];
      case "get_account_cloudflare_access":
        return { status: "loaded", client_id: null };
      case "delete_account":
        return null;
      default:
        return mockTauriRuntimeCommand(cmd, args);
    }
  };
}

/**
 * Set up Tauri IPC mocks. Call this in beforeEach.
 * Pass a custom handler to override specific commands. Only `undefined`
 * falls back to the default mocks; `null`, `false`, and `0` are handled
 * responses.
 */
export function setupTauriMocks(handler?: MockHandler): void {
  const defaultHandler = createDefaultHandler();
  ensureTauriMockWindow();
  installStoryRuntimeTauriInternals();
  mockWindows("main");
  mockIPC((cmd, payload) => {
    const args = validateArgs(cmd, payload);
    if (handler) {
      const handled = handler(cmd, args);
      if (handled !== undefined) {
        return handled;
      }
    }
    return defaultHandler(cmd, args);
  });
}

/**
 * Tear down Tauri IPC mocks. Call this in afterEach.
 */
export function teardownTauriMocks(): void {
  ensureTauriMockWindow();
  clearMocks();
  restoreTauriMockWindow();
}
