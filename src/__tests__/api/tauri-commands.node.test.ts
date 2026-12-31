import { Result } from "@praha/byethrow";
import { expectTauriCommandValidationError, suppressConsoleError } from "@tests/helpers/console-spies";
import { sampleAccounts, sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { runValidationCommandCases } from "@tests/helpers/tauri-command-contract";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import type {
  CloudflareAccessUpdate,
  LocalAccountSyncExportReportDto,
  LocalAccountSyncImportReportDto,
  LocalAccountSyncSettingsDto,
} from "@/api/schemas";
import {
  type AccountDto,
  addAccount,
  addLocalFeed,
  addToReadingList,
  checkBrowserEmbedSupport,
  type checkForUpdate,
  clearArticleViewHistory,
  copyToClipboard,
  countAccountStarredArticles,
  countAccountUnreadArticles,
  countOldUnreadArticles,
  createFolder,
  createMuteKeyword,
  createOrUpdateBrowserWebview,
  createTag,
  deleteAccount,
  deleteFeed,
  deleteMuteKeyword,
  deleteTag,
  discoverFeeds,
  type exportLocalAccountSyncOperations,
  exportOpmlToFile,
  getAccountCloudflareAccess,
  getAccountSyncStatus,
  getArticle,
  getArticleTags,
  getDatabaseInfo,
  type getLocalAccountSyncSettings,
  getPlatformInfo,
  getPreferences,
  getSyncState,
  type importLocalAccountSyncOperations,
  listAccountArticles,
  listAccounts,
  listArticles,
  listArticlesByTag,
  listFeeds,
  listFolderArticles,
  listFolders,
  listMuteKeywords,
  listRecentArticles,
  listStarredArticles,
  listTags,
  markAccountRead,
  markAccountStarredRead,
  markArticleRead,
  markArticlesRead,
  markFeedRead,
  markFolderRead,
  markOldUnreadRead,
  openExternalUrl,
  openInBrowser,
  type openLogDir,
  type PreferencesDto,
  recordArticleView,
  renameAccount,
  renameFeed,
  renameFolder,
  renameTag,
  reorderTags,
  type restartApp,
  searchArticles,
  setPreference,
  tagArticle,
  testAccountConnection,
  toggleArticleStar,
  triggerAutomaticSync,
  triggerStartupSync,
  triggerSync,
  triggerWakeSync,
  type UpdateInfoDto,
  unstarAccountArticles,
  untagArticle,
  updateAccountCredentials,
  updateAccountSync,
  updateFeedDisplaySettings,
  updateFeedFolder,
  updateMuteKeyword,
  vacuumDatabase,
} from "@/api/tauri-commands";
import { isAppActionAvailable } from "@/lib/app-actions";
import type { BrowserWebviewBounds } from "@/lib/browser/browser-webview";
import { validationKind } from "@/lib/ui-errors";

type CommandSuccess<TCommand> = TCommand extends (...args: infer _Args) => Result.ResultAsync<infer Output, unknown>
  ? Output
  : never;

const responseValidationError = {
  type: "Diagnostics",
  message: "Response validation failed. See diagnostics for details.",
  [validationKind]: "response_validation",
};

const sampleAcc1Feeds = sampleFeeds.filter((feed) => feed.account_id === "acc-1");
const sampleAcc1Articles = sampleArticles.filter((article) =>
  sampleAcc1Feeds.some((feed) => feed.id === article.feed_id),
);
const sampleFeed1Articles = sampleArticles.filter((article) => article.feed_id === "feed-1");

describe("tauri-commands with mockIPC", () => {
  const browserBounds: BrowserWebviewBounds = {
    x: 380,
    y: 48,
    width: 900,
    height: 720,
  };

  beforeEach(() => {
    setupTauriMocks();
  });

  it("keeps high-traffic default mock responses schema-valid", async () => {
    const [
      accountsResult,
      feedsResult,
      articlesResult,
      recentArticlesResult,
      platformInfoResult,
      syncResult,
      automaticSyncResult,
      browserWebviewResult,
      localFeedResult,
      tagsResult,
      tagResult,
      browserEmbedSupportResult,
    ] = await Promise.all([
      listAccounts(),
      listFeeds("acc-1"),
      listArticles("feed-1"),
      listRecentArticles("acc-1"),
      getPlatformInfo(),
      triggerSync(),
      triggerAutomaticSync(),
      createOrUpdateBrowserWebview("https://example.com/article", browserBounds),
      addLocalFeed("acc-1", "https://example.com/feed.xml"),
      listTags(),
      createTag("Later", "#6f8eb8"),
      checkBrowserEmbedSupport("https://example.com/article"),
    ]);

    expect(Result.unwrap(accountsResult)).toEqual(sampleAccounts);
    expect(Result.unwrap(feedsResult)).toEqual(sampleAcc1Feeds);
    expect(Result.unwrap(articlesResult)).toEqual(sampleFeed1Articles);
    expect(Result.unwrap(recentArticlesResult).map((article) => article.id)).toEqual(["art-2", "art-1"]);
    expect(Result.unwrap(platformInfoResult).kind).toBe("windows");
    expect(Result.unwrap(syncResult)).toMatchObject({
      synced: true,
      total: 1,
      succeeded: 1,
    });
    expect(Result.unwrap(automaticSyncResult)).toMatchObject({
      synced: false,
      total: 0,
      succeeded: 0,
    });
    expect(Result.unwrap(browserWebviewResult)).toMatchObject({
      url: "https://example.com/article",
      is_loading: true,
    });
    expect(Result.unwrap(localFeedResult)).toMatchObject({
      id: "feed-new",
      account_id: "acc-1",
    });
    expect(Result.unwrap(tagsResult).map((tag) => tag.id)).toContain("tag-1");
    expect(Result.unwrap(tagResult)).toMatchObject({
      name: "Later",
      color: "#6f8eb8",
    });
    expect(Result.unwrap(browserEmbedSupportResult)).toBe(true);
  });

  describe("discoverFeeds", () => {
    it("parses discovered feed command responses", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "discover_feeds" && args.url === "https://example.com") {
          return [
            { url: "https://example.com/feed.xml", title: "Main Feed" },
            { url: "https://example.com/atom.xml", title: "" },
          ];
        }
        return undefined;
      });

      expect(Result.unwrap(await discoverFeeds("https://example.com"))).toEqual([
        { url: "https://example.com/feed.xml", title: "Main Feed" },
        { url: "https://example.com/atom.xml", title: "" },
      ]);
    });

    it("rejects invalid discovered feed command response URLs", async () => {
      const consoleError = suppressConsoleError();
      setupTauriMocks((cmd, args) => {
        if (cmd === "discover_feeds" && args.url === "https://example.com") {
          return [
            { url: "https://example.com/feed.xml", title: "Main Feed" },
            { url: "mailto:hello@example.com", title: "Mail Feed" },
          ];
        }
        return undefined;
      });

      const result = await discoverFeeds("https://example.com");

      expect(Result.isFailure(result)).toBe(true);
      expect(Result.unwrapError(result).message).toContain("validation failed");
      expectTauriCommandValidationError(consoleError, "discover_feeds", "response");
    });
  });

  describe("listArticles", () => {
    it("keeps positional pagination and unread overloads explicit", async () => {
      const listArticleArgs: unknown[] = [];
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_articles") {
          listArticleArgs.push(args);
          return sampleFeed1Articles;
        }
        return undefined;
      });

      Result.unwrap(await listArticles("feed-1", 20, 50));
      Result.unwrap(await listArticles("feed-1", true, 20, 50));

      expect(listArticleArgs).toEqual([
        { feedId: "feed-1", offset: 20, limit: 50 },
        { feedId: "feed-1", unreadOnly: true, offset: 20, limit: 50 },
      ]);
    });

    it("accepts object params so offset and limit are not positional-only", async () => {
      const listArticleArgs: unknown[] = [];
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_articles") {
          listArticleArgs.push(args);
          return sampleFeed1Articles;
        }
        return undefined;
      });

      const value = Result.unwrap(await listArticles({ feedId: "feed-1", unreadOnly: true, offset: 5, limit: 25 }));

      expect(value).toEqual(sampleFeed1Articles);
      expect(listArticleArgs).toEqual([{ feedId: "feed-1", unreadOnly: true, offset: 5, limit: 25 }]);
    });

    it("rejects invalid negative object-param offsets before invoking list_articles", async () => {
      const consoleError = suppressConsoleError();
      const result = await listArticles({ feedId: "feed-1", offset: -1, limit: 25 });

      expect(Result.isFailure(result)).toBe(true);
      expect(Result.unwrapError(result).message).toContain("validation failed");
      expectTauriCommandValidationError(consoleError, "list_articles", "args");
    });
  });

  describe("listAccountArticles", () => {
    it("accepts object params for account-wide unread pagination", async () => {
      const listAccountArticleArgs: unknown[] = [];
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_account_articles") {
          listAccountArticleArgs.push(args);
          return sampleAcc1Articles;
        }
        return undefined;
      });

      const value = Result.unwrap(
        await listAccountArticles({ accountId: "acc-1", unreadOnly: true, offset: 10, limit: 30 }),
      );

      expect(value).toEqual(sampleAcc1Articles);
      expect(listAccountArticleArgs).toEqual([{ accountId: "acc-1", unreadOnly: true, offset: 10, limit: 30 }]);
    });
  });

  describe("listFolderArticles", () => {
    it("returns unread articles for a given folder", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_folder_articles" && args.folderId === "folder-1" && args.mode === "unread") {
          return [sampleArticles[0]];
        }
        return undefined;
      });

      const value = Result.unwrap(await listFolderArticles("folder-1", "unread"));
      expect(value.map((article) => article.id)).toEqual(["art-1"]);
    });
  });

  describe("recent article commands", () => {
    it("returns recently viewed articles filtered by mode", async () => {
      const value = Result.unwrap(await listRecentArticles("acc-1", undefined, undefined, "unread"));
      expect(value.map((article) => article.id)).toEqual(["art-1"]);
    });

    it("rejects negative clear history counts", async () => {
      const consoleError = suppressConsoleError();
      setupTauriMocks((cmd) => {
        if (cmd === "clear_article_view_history") {
          return -1;
        }
        return undefined;
      });

      const result = await clearArticleViewHistory("acc-1");

      expect(Result.isFailure(result)).toBe(true);
      expect(Result.unwrapError(result).message).toContain("validation failed");
      expectTauriCommandValidationError(consoleError, "clear_article_view_history", "response");
    });
  });

  describe("tag article commands", () => {
    it("passes mode when listing articles by tag", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_articles_by_tag" && args.tagId === "tag-1" && args.mode === "starred") {
          return [sampleArticles[1]];
        }
        return undefined;
      });

      const value = Result.unwrap(await listArticlesByTag("tag-1", undefined, undefined, "acc-1", "starred"));
      expect(value.map((article) => article.id)).toEqual(["art-2"]);
    });
  });

  describe("starred fallbacks", () => {
    it("treats transient null starred count responses as zero", async () => {
      setupTauriMocks((cmd) => {
        if (cmd === "count_account_starred_articles") {
          return null;
        }
        return undefined;
      });

      const value = Result.unwrap(await countAccountStarredArticles("acc-1"));
      expect(value).toBe(0);
    });

    it("treats transient null starred article responses as an empty list", async () => {
      setupTauriMocks((cmd) => {
        if (cmd === "list_starred_articles") {
          return null;
        }
        return undefined;
      });

      const value = Result.unwrap(await listStarredArticles("acc-1"));
      expect(value).toEqual([]);
    });
  });

  describe("mute keyword commands", () => {
    it("creates a mute keyword", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "create_mute_keyword") {
          return {
            id: "mute-1",
            keyword: String(args.keyword),
            scope: String(args.scope),
            created_at: "2026-04-15T01:00:00Z",
            updated_at: "2026-04-15T01:00:00Z",
          };
        }
        return undefined;
      });

      const value = Result.unwrap(await createMuteKeyword("Kindle Unlimited", "title"));
      expect(value.scope).toBe("title");
    });

    it("updates a mute keyword scope", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "update_mute_keyword") {
          return {
            id: String(args.muteKeywordId),
            keyword: "Kindle Unlimited",
            scope: String(args.scope),
            created_at: "2026-04-15T01:00:00Z",
            updated_at: "2026-04-15T01:10:00Z",
          };
        }
        return undefined;
      });

      const value = Result.unwrap(await updateMuteKeyword("mute-1", "body"));
      expect(value.scope).toBe("body");
    });
  });

  describe("addAccount", () => {
    it.each([
      { action: "replace", clientId: "client-id", clientSecret: "dummy-secret" },
      { action: "remove" },
    ] satisfies CloudflareAccessUpdate[])("redacts Cloudflare Access $action failures", async (update) => {
      const consoleError = suppressConsoleError();
      setupTauriMocks(() => {
        throw { type: "Retryable", message: "backend echoed dummy-secret" };
      });

      const result = await addAccount(
        "FreshRss",
        "Work RSS",
        "https://reader.example.com",
        "alice",
        "password",
        update,
      );
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Retryable");
      expect(error.message).not.toContain("dummy-secret");
      expect(consoleError).not.toHaveBeenCalled();
    });

    it("forwards Cloudflare Access replacement as a separate top-level update", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "add_account") {
          expect(args).toEqual({
            kind: "FreshRss",
            name: "Work RSS",
            serverUrl: "https://reader.example.com",
            username: "alice",
            password: "freshrss-password",
            cloudflareAccess: { action: "replace", clientId: "client-id", clientSecret: "dummy-secret" },
          });
        }
        return undefined;
      });

      const result = await addAccount(
        "FreshRss",
        "Work RSS",
        "https://reader.example.com",
        "alice",
        "freshrss-password",
        {
          action: "replace",
          clientId: "client-id",
          clientSecret: "dummy-secret",
        },
      );
      expect(Result.isSuccess(result)).toBe(true);
    });
  });

  describe("browser webview commands", () => {
    it("trims browser command URLs before invoking Tauri", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "check_browser_embed_support") {
          expect(args).toEqual({
            url: "https://example.com/article",
          });
          return true;
        }
        if (cmd === "create_or_update_browser_webview") {
          expect(args).toEqual({
            url: "https://example.com/article",
            bounds: browserBounds,
          });
          return {
            url: "https://example.com/article",
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
            load_generation: 1,
          };
        }
        return undefined;
      });

      Result.unwrap(await checkBrowserEmbedSupport(" https://example.com/article "));
      Result.unwrap(await createOrUpdateBrowserWebview(" https://example.com/article ", browserBounds));
    });

    it("allows private Web Preview URLs for browser webview creation", async () => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "create_or_update_browser_webview") {
          expect(args).toEqual({
            url: "http://127.0.0.1:1420/dev-web-preview-geometry.html",
            bounds: browserBounds,
          });
          return {
            url: "http://127.0.0.1:1420/dev-web-preview-geometry.html",
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
            load_generation: 1,
          };
        }
        return undefined;
      });

      const value = Result.unwrap(
        await createOrUpdateBrowserWebview(" http://127.0.0.1:1420/dev-web-preview-geometry.html ", browserBounds),
      );

      expect(value.url).toBe("http://127.0.0.1:1420/dev-web-preview-geometry.html");
      expect(
        Result.isFailure(await checkBrowserEmbedSupport("http://127.0.0.1:1420/dev-web-preview-geometry.html")),
      ).toBe(true);
    });

    it.each([
      "",
      "   ",
      "mailto:hello@example.com",
      "file:///tmp/article.html",
      "https://example.com/article\nnext",
      "https://example.com/article\rnext",
    ])("rejects invalid browser command URL %j before invoking Tauri", async (url) => {
      const consoleError = suppressConsoleError();
      const invokedCommands: string[] = [];
      setupTauriMocks((cmd) => {
        if (cmd === "check_browser_embed_support" || cmd === "create_or_update_browser_webview") {
          invokedCommands.push(cmd);
        }
        return undefined;
      });

      const [supportResult, webviewResult] = await Promise.all([
        checkBrowserEmbedSupport(url),
        createOrUpdateBrowserWebview(url, browserBounds),
      ]);

      expect(Result.isFailure(supportResult)).toBe(true);
      expect(Result.unwrapError(supportResult).message).toContain("validation failed");
      expect(Result.isFailure(webviewResult)).toBe(true);
      expect(Result.unwrapError(webviewResult).message).toContain("validation failed");
      expect(invokedCommands).toEqual([]);
      expectTauriCommandValidationError(consoleError, "check_browser_embed_support", "args");
      expectTauriCommandValidationError(consoleError, "create_or_update_browser_webview", "args");
    });

    it("rejects invalid browser webview bounds before invoking Tauri", async () => {
      const consoleError = suppressConsoleError();
      let invoked = false;
      setupTauriMocks((cmd) => {
        if (cmd === "create_or_update_browser_webview") {
          invoked = true;
        }
        return undefined;
      });

      const result = await createOrUpdateBrowserWebview("https://example.com/article", {
        ...browserBounds,
        width: 0,
      });

      expect(Result.isFailure(result)).toBe(true);
      expect(Result.unwrapError(result).message).toContain("validation failed");
      expect(invoked).toBe(false);
      expectTauriCommandValidationError(consoleError, "create_or_update_browser_webview", "args");
    });
  });
});

describe("tauri-commands with custom handler", () => {
  it("returns error for failing command", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        throw { type: "UserVisible", message: "Connection failed" };
      }
      return null;
    });

    const error = Result.unwrapError(await listAccounts());
    expect(error.message).toBe("Connection failed");
  });

  it("redacts URL credentials, query, and hash from structured command errors before logging or returning them", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        throw {
          type: "UserVisible",
          message: "Fetch failed for https://user:secret@example.com/feed.xml?token=raw-token#auth-fragment",
        };
      }
      return null;
    });

    const error = Result.unwrapError(await listAccounts());

    expect(error.message).toBe("Fetch failed for https://example.com/feed.xml?redacted#redacted");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("raw-token");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("auth-fragment");
  });

  it("redacts URL tokens from unknown rejected values before logging or returning fallback messages", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        throw new Error("Fetch failed for https://user:secret@example.com/feed.xml?token=raw-token#auth-fragment.");
      }
      return null;
    });

    const error = Result.unwrapError(await listAccounts());

    expect(error.message).toBe("Fetch failed for https://example.com/feed.xml?redacted#redacted.");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("raw-token");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("auth-fragment");
  });

  it("labels unknown network runtime failures as retryable for read query retry policy", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        throw new Error("Network timeout while loading accounts");
      }
      return null;
    });

    expect(Result.unwrapError(await listAccounts())).toEqual({
      type: "Retryable",
      message: "Network timeout while loading accounts",
    });
    expect(consoleError).toHaveBeenCalledWith(
      "[tauri-commands] list_accounts failed:",
      "Network timeout while loading accounts",
    );
  });

  it("keeps auth and permission runtime failures non-retryable for command side effects", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const cases = [
      ["add_account", () => addAccount("Local", "Local"), new Error("Authentication failed")],
      ["copy_to_clipboard", () => copyToClipboard("hello"), new Error("Permission denied")],
    ] as const;

    for (const [command, runCommand, thrown] of cases) {
      setupTauriMocks((cmd) => {
        if (cmd === command) {
          throw thrown;
        }
        return null;
      });

      expect(Result.unwrapError(await runCommand())).toEqual({
        type: "UserVisible",
        message: thrown.message,
      });
    }

    expect(consoleError).toHaveBeenCalledWith("[tauri-commands] add_account failed:", "Authentication failed");
    expect(consoleError).toHaveBeenCalledWith("[tauri-commands] copy_to_clipboard failed:", "Permission denied");
  });

  it("redacts URL tokens from non-Error rejected values before logging or returning fallback messages", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        throw "Fetch failed for https://user:secret@example.com/private-key/feed.xml?token=raw-token#auth-fragment.";
      }
      return null;
    });

    const error = Result.unwrapError(await listAccounts());

    expect(error.message).toBe("Fetch failed for https://example.com/redacted?redacted#redacted.");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("private-key/feed");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("raw-token");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("auth-fragment");
  });

  it("maps unknown runtime failures to redacted user-visible command errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const thrownCases = [
      [{ message: "Plugin missing for TOKEN=raw-token" }, "Plugin missing for TOKEN=<redacted>"],
      ["", ""],
      [null, "null"],
    ] as const;

    for (const [thrown, expectedMessage] of thrownCases) {
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") {
          throw thrown;
        }
        return null;
      });

      expect(Result.unwrapError(await listAccounts())).toEqual({
        type: "UserVisible",
        message: expectedMessage,
      });
    }

    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("raw-token");
  });

  it("uses the runtime diagnostics redaction policy for user-facing command errors and logs", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rawPath = "/Users/demo/Library/Application Support/Ultra RSS/private.sqlite";
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        throw {
          type: "UserVisible",
          message: `Backup failed TOKEN=raw-token at ${rawPath}`,
        };
      }
      return null;
    });

    const error = Result.unwrapError(await listAccounts());
    const serializedLog = JSON.stringify(consoleError.mock.calls);

    expect(error.message).toBe("Backup failed TOKEN=<redacted> at <redacted-path>");
    expect(serializedLog).toContain("TOKEN=<redacted>");
    expect(serializedLog).toContain("<redacted-path>");
    expect(serializedLog).not.toContain("raw-token");
    expect(serializedLog).not.toContain(rawPath);
  });
});

describe("safeInvoke response validation", () => {
  it("keeps schema-backed command return types derived from response schemas", () => {
    expectTypeOf<CommandSuccess<typeof listAccounts>>().toEqualTypeOf<AccountDto[]>();
    expectTypeOf<
      CommandSuccess<typeof getLocalAccountSyncSettings>
    >().toEqualTypeOf<LocalAccountSyncSettingsDto | null>();
    expectTypeOf<
      CommandSuccess<typeof exportLocalAccountSyncOperations>
    >().toEqualTypeOf<LocalAccountSyncExportReportDto>();
    expectTypeOf<
      CommandSuccess<typeof importLocalAccountSyncOperations>
    >().toEqualTypeOf<LocalAccountSyncImportReportDto>();
    expectTypeOf<CommandSuccess<typeof getPreferences>>().toEqualTypeOf<PreferencesDto>();
    expectTypeOf<CommandSuccess<typeof checkForUpdate>>().toEqualTypeOf<UpdateInfoDto | null>();
    expectTypeOf<CommandSuccess<typeof restartApp>>().toEqualTypeOf<null>();
    expectTypeOf<CommandSuccess<typeof openLogDir>>().toEqualTypeOf<null>();
  });

  it("returns error when response shape is invalid", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [{ id: "acc-1" }]; // missing fields
      return null;
    });
    const result = await listAccounts();
    expect(Result.isFailure(result)).toBe(true);
    const error = Result.unwrapError(result);
    expect(error.type).toBe("Diagnostics");
    expect(error.message).toBe("Response validation failed. See diagnostics for details.");
    expect(error.message).not.toContain("acc-1");
    expect(errorSpy).toHaveBeenCalledWith(
      "[tauri-commands] list_accounts response validation failed:",
      expect.stringContaining("name"),
    );
    errorSpy.mockRestore();
  });

  it("keeps account/feed/preference parse failures from becoming empty fallback data that enables UI actions", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [{ id: "acc-1" }];
      if (cmd === "list_feeds") return [{ id: "feed-1", account_id: "acc-1", unread_count: -1 }];
      if (cmd === "get_preferences") return { theme: "not-a-theme" };
      return null;
    });

    const [accountsResult, feedsResult, preferencesResult] = await Promise.all([
      listAccounts(),
      listFeeds("acc-1"),
      getPreferences(),
    ]);

    for (const [command, result] of [
      ["list_accounts", accountsResult],
      ["list_feeds", feedsResult],
      ["get_preferences", preferencesResult],
    ] as const) {
      expect(Result.isFailure(result), command).toBe(true);
      expect(Result.unwrapError(result)).toEqual(responseValidationError);
      expectTauriCommandValidationError(consoleError, command, "response");
    }

    const fallbackContext = {
      selectedAccountId: null,
      selectedArticleId: null,
      contentMode: "reader",
      commandPaletteOpen: false,
      settingsOpen: false,
      shortcutsHelpOpen: false,
      isAddFeedDialogOpen: false,
    } as const;

    expect(isAppActionAvailable("sync-all", "dispatcher", fallbackContext)).toBe(false);
    expect(isAppActionAvailable("open-add-feed", "dispatcher", fallbackContext)).toBe(false);
    expect(isAppActionAvailable("mark-all-read", "dispatcher", fallbackContext)).toBe(false);
  });

  it("caps response validation diagnostics detail", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [{ id: 1, kind: 2, name: 3, server_url: 4, username: 5 }];
      return null;
    });

    const result = await listAccounts();

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toEqual(responseValidationError);
    const diagnosticDetail = errorSpy.mock.calls[0]?.[1];
    expect(typeof diagnosticDetail).toBe("string");
    expect(diagnosticDetail).toContain("more issue(s) omitted");
    expect(diagnosticDetail.length).toBeLessThanOrEqual(243);
    errorSpy.mockRestore();
  });

  it("redacts response validation diagnostics detail for nested issues and secret-like URL paths", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const account = sampleAccounts[0];
    if (!account) {
      throw new Error("Expected sample account fixture");
    }
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            ...account,
            "Authorization: Bearer raw-response-token": true,
            "https://user:pass@example.com/api-token/account?token=raw#frag": true,
            capabilities: {
              ...account.capabilities,
              supports_search: "https://user:pass@example.com/token-secret/capability?token=raw#frag",
            },
          },
        ];
      }
      return null;
    });

    const result = await listAccounts();

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toEqual(responseValidationError);
    const diagnosticDetail = errorSpy.mock.calls[0]?.[1];
    expect(diagnosticDetail).toEqual(expect.stringContaining("0.capabilities.supports_search"));
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("user:pass");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("raw-response-token");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("token-secret/capability");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("api-token/account");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("token=raw");
    errorSpy.mockRestore();
  });

  it("validates account command group AccountDto responses", async () => {
    const invalidAccountDto = { id: "acc-1", kind: "Local" };
    const accountCommandCases = [
      ["add_account", () => addAccount("Local", "Local")],
      ["update_account_sync", () => updateAccountSync("acc-1", 3600, true, false, 30, true)],
      ["update_account_credentials", () => updateAccountCredentials("acc-1", "https://example.com", "user", "secret")],
      ["rename_account", () => renameAccount("acc-1", "Renamed")],
      ["test_account_connection", () => testAccountConnection("acc-1")],
    ] as const;

    setupTauriMocks((cmd) => {
      if (accountCommandCases.some(([command]) => command === cmd)) {
        return invalidAccountDto;
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(accountCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it.each([false, true, "false"])("validates native sync state %j", async (value) => {
    suppressConsoleError();
    setupTauriMocks((cmd) => (cmd === "get_sync_state" ? value : null));
    const result = await getSyncState();
    expect(Result.isSuccess(result)).toBe(typeof value === "boolean");
    if (Result.isSuccess(result)) expect(Result.unwrap(result)).toBe(value);
  });

  it("validates account command group sync status responses", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks((cmd) => {
      if (cmd === "get_account_sync_status") {
        return {
          last_success_at: null,
          last_error: null,
          error_count: -1,
          next_retry_at: null,
        };
      }
      return null;
    });

    const result = await getAccountSyncStatus("acc-1");

    expect(Result.isFailure(result)).toBe(true);
    const error = Result.unwrapError(result);
    expect(error.type).toBe("Diagnostics");
    expect(error.message).toContain("validation failed");
    expectTauriCommandValidationError(consoleError, "get_account_sync_status", "response");
  });

  it("validates article command group ArticleDto responses", async () => {
    const invalidArticleDto = {
      id: "article-1",
      feed_id: "feed-1",
      title: "Article",
      content_sanitized: "",
      summary: null,
      url: "   ",
      author: null,
      published_at: "2026-05-10T01:00:00Z",
      thumbnail: null,
      is_read: false,
      is_starred: false,
    };
    const articleCommandCases = [
      ["get_article", () => getArticle("article-1")],
      ["list_articles", () => listArticles("feed-1")],
      ["list_account_articles", () => listAccountArticles("acc-1")],
      ["list_folder_articles", () => listFolderArticles("folder-1")],
      ["list_starred_articles", () => listStarredArticles("acc-1")],
      ["list_recent_articles", () => listRecentArticles("acc-1")],
      ["search_articles", () => searchArticles("acc-1", "query")],
      ["list_articles_by_tag", () => listArticlesByTag("tag-1")],
    ] as const;

    setupTauriMocks((cmd) => {
      if (articleCommandCases.some(([command]) => command === cmd)) {
        return [invalidArticleDto];
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(articleCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it("validates database command group DatabaseInfo responses", async () => {
    const databaseCommandCases = [
      ["get_database_info", () => getDatabaseInfo()],
      ["vacuum_database", () => vacuumDatabase()],
    ] as const;

    setupTauriMocks((cmd) => {
      if (databaseCommandCases.some(([command]) => command === cmd)) {
        return {
          db_size_bytes: 100,
          wal_size_bytes: 20,
          shm_size_bytes: 0,
          total_size_bytes: 10,
        };
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(databaseCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it("validates feed command group responses", async () => {
    const invalidFeedDto = {
      id: "feed-1",
      account_id: "acc-1",
      folder_id: null,
      remote_id: null,
      title: "Feed",
      url: "https://example.com/feed.xml",
      site_url: "https://example.com",
      unread_count: -1,
      reader_mode: "inherit",
      web_preview_mode: "inherit",
    };
    const feedCommandCases = [
      ["list_feeds", () => listFeeds("acc-1")],
      ["add_local_feed", () => addLocalFeed("acc-1", "https://example.com/feed.xml")],
    ] as const;

    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") {
        return [invalidFeedDto];
      }
      if (cmd === "add_local_feed") {
        return invalidFeedDto;
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(feedCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it("validates folder command group FolderDto responses", async () => {
    const invalidFolderDto = {
      id: "folder-1",
      account_id: "acc-1",
      name: "Folder",
      sort_order: -1,
    };
    const folderCommandCases = [
      ["list_folders", () => listFolders("acc-1")],
      ["create_folder", () => createFolder("acc-1", "Folder")],
    ] as const;

    setupTauriMocks((cmd) => {
      if (cmd === "list_folders") {
        return [invalidFolderDto];
      }
      if (cmd === "create_folder") {
        return invalidFolderDto;
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(folderCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it("validates mute keyword command group DTO responses", async () => {
    const invalidMuteKeywordDto = {
      id: "mute-1",
      keyword: "   ",
      scope: "title_and_body",
      created_at: "2026-04-15",
      updated_at: "2026-04-15T01:00:00Z",
    };
    const muteKeywordCommandCases = [
      ["list_mute_keywords", () => listMuteKeywords()],
      ["create_mute_keyword", () => createMuteKeyword("Kindle Unlimited", "title")],
      ["update_mute_keyword", () => updateMuteKeyword("mute-1", "body")],
    ] as const;

    setupTauriMocks((cmd) => {
      if (cmd === "list_mute_keywords") {
        return [invalidMuteKeywordDto];
      }
      if (cmd === "create_mute_keyword" || cmd === "update_mute_keyword") {
        return invalidMuteKeywordDto;
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(muteKeywordCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it("validates tag command group DTO responses", async () => {
    const invalidTagDto = {
      id: "tag-1",
      name: "   ",
      color: "#123456",
    };
    const tagCommandCases = [
      ["list_tags", () => listTags()],
      ["create_tag", () => createTag("Research", "#123456")],
      ["rename_tag", () => renameTag("tag-1", "Research", "#123456")],
      ["reorder_tags", () => reorderTags(["tag-1"])],
      ["get_article_tags", () => getArticleTags("article-1")],
    ] as const;

    setupTauriMocks((cmd) => {
      if (cmd === "list_tags" || cmd === "get_article_tags" || cmd === "reorder_tags") {
        return [invalidTagDto];
      }
      if (cmd === "create_tag" || cmd === "rename_tag") {
        return invalidTagDto;
      }
      return null;
    });

    for (const [command, result] of await runValidationCommandCases(tagCommandCases, "response")) {
      expect(Result.isFailure(result), command).toBe(true);
      const error = Result.unwrapError(result);
      expect(error.type).toBe("Diagnostics");
      expect(error.message).toContain("validation failed");
    }
  });

  it("validates getPreferences responses with known-key value schemas", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "get_preferences") {
        return {
          theme: "light",
          shortcut_next_article: "Shift+J",
          selected_account_id: "acc-1",
        };
      }
      return null;
    });

    expect(Result.unwrap(await getPreferences())).toEqual({
      theme: "light",
      shortcut_next_article: "Shift+J",
      selected_account_id: "acc-1",
    });
  });

  it("rejects malformed getPreferences responses", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks((cmd) => {
      if (cmd === "get_preferences") {
        return {
          theme: null,
        };
      }
      return null;
    });

    const result = await getPreferences();

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).type).toBe("Diagnostics");
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expectTauriCommandValidationError(consoleError, "get_preferences", "response");
  });
});

describe("safeInvoke args validation", () => {
  it("keeps args schema parse errors user-facing while response schema parse errors stay diagnostics-only", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [{ id: "acc-1" }];
      return null;
    });

    const argsResult = await listFeeds("   ");
    const responseResult = await listAccounts();

    expect(Result.unwrapError(argsResult)).toMatchObject({
      type: "UserVisible",
      message: expect.stringContaining("Command validation failed:"),
    });
    expect(Result.unwrapError(responseResult)).toEqual(responseValidationError);
    expectTauriCommandValidationError(consoleError, "list_feeds", "args");
    expectTauriCommandValidationError(consoleError, "list_accounts", "response");
  });

  it.each([
    ["accountId", "list_folders", () => listFolders("   ")],
    ["accountId", "list_feeds", () => listFeeds("   ")],
    ["feedId", "list_articles", () => listArticles("   ")],
    ["accountId", "list_account_articles", () => listAccountArticles("   ")],
    ["folderId", "list_folder_articles", () => listFolderArticles("   ")],
    ["accountId", "list_starred_articles", () => listStarredArticles("   ")],
    ["accountId", "list_recent_articles", () => listRecentArticles("   ")],
    ["accountId", "count_account_unread_articles", () => countAccountUnreadArticles("   ")],
    ["accountId", "count_account_starred_articles", () => countAccountStarredArticles("   ")],
    ["accountId", "mark_account_read", () => markAccountRead("   ")],
    ["accountId", "mark_account_starred_read", () => markAccountStarredRead("   ")],
    ["targetId", "count_old_unread_articles", () => countOldUnreadArticles("feed", "   ", 7)],
    ["targetId", "mark_old_unread_read", () => markOldUnreadRead("feed", "   ", 7)],
    ["accountId", "unstar_account_articles", () => unstarAccountArticles("   ")],
    ["accountId", "search_articles", () => searchArticles("   ", "rust")],
    ["articleId", "mark_article_read", () => markArticleRead("   ")],
    ["accountId", "record_article_view", () => recordArticleView("   ", "article-1")],
    ["articleId", "record_article_view", () => recordArticleView("acc-1", "   ")],
    ["accountId", "clear_article_view_history", () => clearArticleViewHistory("   ")],
    ["articleIds.0", "mark_articles_read", () => markArticlesRead(["   "])],
    ["articleId", "toggle_article_star", () => toggleArticleStar("   ", true)],
    ["feedId", "mark_feed_read", () => markFeedRead("   ")],
    ["folderId", "mark_folder_read", () => markFolderRead("   ")],
    ["accountId", "update_account_sync", () => updateAccountSync("   ", 3600, true, false, 30, true)],
    ["accountId", "update_account_credentials", () => updateAccountCredentials("   ", "https://example.com", "alice")],
    ["accountId", "rename_account", () => renameAccount("   ", "Local")],
    ["accountId", "test_account_connection", () => testAccountConnection("   ")],
    ["accountId", "delete_account", () => deleteAccount("   ")],
    ["accountId", "get_account_sync_status", () => getAccountSyncStatus("   ")],
    ["accountId", "add_local_feed", () => addLocalFeed("   ", "https://example.com/feed.xml")],
    ["accountId", "create_folder", () => createFolder("   ", "Reading")],
    ["feedId", "delete_feed", () => deleteFeed("   ")],
    ["feedId", "rename_feed", () => renameFeed("   ", "Title")],
    ["folderId", "rename_folder", () => renameFolder("   ", "Reading")],
    ["feedId", "update_feed_folder", () => updateFeedFolder("   ", "folder-1")],
    ["feedId", "update_feed_display_settings", () => updateFeedDisplaySettings("   ", "inherit", "inherit")],
    ["accountId", "export_opml_to_file", () => exportOpmlToFile("   ", "/tmp/feeds.opml")],
    ["tagId", "rename_tag", () => renameTag("   ", "News")],
    ["tagId", "delete_tag", () => deleteTag("   ")],
    ["articleId", "tag_article", () => tagArticle("   ", "tag-1")],
    ["tagId", "tag_article", () => tagArticle("article-1", "   ")],
    ["articleId", "untag_article", () => untagArticle("   ", "tag-1")],
    ["tagId", "untag_article", () => untagArticle("article-1", "   ")],
    ["articleId", "get_article_tags", () => getArticleTags("   ")],
    ["tagId", "list_articles_by_tag", () => listArticlesByTag("   ")],
    ["accountId", "list_articles_by_tag", () => listArticlesByTag("tag-1", undefined, undefined, "   ")],
    ["muteKeywordId", "update_mute_keyword", () => updateMuteKeyword("   ", "title")],
    ["muteKeywordId", "delete_mute_keyword", () => deleteMuteKeyword("   ")],
  ] as const)("rejects blank %s for %s before invoking Tauri", async (fieldName, commandName, runCommand) => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === commandName) {
        invoked = true;
      }
      return null;
    });

    const result = await runCommand();

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toMatchObject({
      type: "UserVisible",
      message: `Command validation failed: ${fieldName}: Command id must not be blank`,
    });
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, commandName, "args");
  });

  it("accepts setPreference values that match known preference schemas", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "set_preference") {
        expect(args).toEqual({ key: "theme", value: "dark" });
        return null;
      }
      return null;
    });

    Result.unwrap(await setPreference("theme", "dark"));
  });

  it("rejects invalid values for known preference keys before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "set_preference") {
        invoked = true;
      }
      return null;
    });

    const result = await setPreference("theme", "midnight");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("Invalid value for preference key: theme");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "set_preference", "args");
  });

  it("keeps unknown preference keys as string passthrough for backend validation", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "set_preference") {
        expect(args).toEqual({ key: "selected_account_id", value: "acc-1" });
        return null;
      }
      return null;
    });

    Result.unwrap(await setPreference("selected_account_id", "acc-1"));
  });

  it("accepts known shortcut preference keys with saved shortcut values", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "set_preference") {
        expect(args).toEqual({
          key: "shortcut_next_article",
          value: "Shift+J",
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await setPreference("shortcut_next_article", "Shift+J"));
  });

  it("rejects unknown shortcut preference keys before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "set_preference") {
        invoked = true;
      }
      return null;
    });

    const result = await setPreference("shortcut_unknown_action", "x");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("Invalid preference key: shortcut_unknown_action");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "set_preference", "args");
  });

  it("rejects empty shortcut preference values before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "set_preference") {
        invoked = true;
      }
      return null;
    });

    const result = await setPreference("shortcut_next_article", "   ");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("Invalid value for preference key: shortcut_next_article");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "set_preference", "args");
  });

  it("accepts Reading List http URLs including quote characters", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "add_to_reading_list") {
        expect(args).toEqual({
          url: 'https://example.com/article?title="quoted"',
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await addToReadingList('https://example.com/article?title="quoted"'));
  });

  it("trims Reading List URLs before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "add_to_reading_list") {
        expect(args).toEqual({
          url: "https://example.com/article",
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await addToReadingList(" https://example.com/article "));
  });

  it("trims open-in-browser command args before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "open_in_browser") {
        expect(args).toEqual({
          url: "https://example.com/article",
          background: false,
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await openInBrowser(" https://example.com/article ", false));
  });

  it("normalizes blank update-feed-folder ids to null before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "update_feed_folder") {
        expect(args).toEqual({
          feedId: "feed-1",
          folderId: null,
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await updateFeedFolder("feed-1", "   "));
  });

  it("trims update-feed-folder ids before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "update_feed_folder") {
        expect(args).toEqual({
          feedId: "feed-1",
          folderId: "folder-1",
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await updateFeedFolder("feed-1", " folder-1 "));
  });

  it("normalizes blank startup sync preferred account ids to undefined before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "trigger_startup_sync") {
        expect(args).toEqual({
          preferredAccountId: undefined,
        });
        return {
          synced: false,
          total: 0,
          succeeded: 0,
          failed: [],
          warnings: [],
        };
      }
      return null;
    });

    Result.unwrap(await triggerStartupSync("   "));
  });

  it("bypasses args schema validation when schema-backed startup sync args are omitted", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "trigger_startup_sync") {
        expect(args).not.toHaveProperty("preferredAccountId");
        return {
          synced: false,
          total: 0,
          succeeded: 0,
          failed: [],
          warnings: [],
        };
      }
      return null;
    });

    Result.unwrap(await triggerStartupSync());
  });

  it("trims startup sync preferred account ids before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "trigger_startup_sync") {
        expect(args).toEqual({
          preferredAccountId: "acc-1",
        });
        return {
          synced: true,
          total: 1,
          succeeded: 1,
          failed: [],
          warnings: [],
        };
      }
      return null;
    });

    Result.unwrap(await triggerStartupSync(" acc-1 "));
  });

  it("validates the account results returned by the wake sync command", async () => {
    const results = [
      { status: "succeeded", account_id: "first" },
      { status: "failed", account_id: "second", message: "Provider unavailable" },
      { status: "backoff", account_id: "third", retry_at: "2026-12-11T12:00:00+09:00" },
      { status: "waiting_for_credential_access", account_id: "fourth" },
    ];
    setupTauriMocks((command) => (command === "trigger_wake_sync" ? results : null));

    expect(Result.unwrap(await triggerWakeSync())).toEqual(results);

    setupTauriMocks(() => [{ status: "backoff", account_id: "third" }]);
    expect(Result.isFailure(await triggerWakeSync())).toBe(true);
  });

  it("trims account credential URL and username but preserves password text before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "update_account_credentials") {
        expect(args).toEqual({
          accountId: "acc-1",
          serverUrl: "https://example.com",
          username: "user",
          password: " secret ",
        });
        return sampleAccounts[0];
      }
      return null;
    });

    Result.unwrap(await updateAccountCredentials("acc-1", " https://example.com ", " user ", " secret "));
  });

  it("forwards Cloudflare Access updates and reads only nonsecret metadata", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "update_account_credentials") {
        expect(args).toEqual({
          accountId: "acc-1",
          serverUrl: "https://reader.example.com",
          username: "alice",
          cloudflareAccess: { action: "replace", clientId: "client-id", clientSecret: "dummy-secret" },
        });
        return sampleAccounts[1];
      }
      if (cmd === "get_account_cloudflare_access") {
        expect(args).toEqual({ accountId: "acc-1" });
        return { status: "loaded", client_id: "client-id" };
      }
      return undefined;
    });

    const updated = await updateAccountCredentials("acc-1", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "client-id",
      clientSecret: "dummy-secret",
    });
    expect(Result.isSuccess(updated)).toBe(true);
    expect(Result.unwrap(await getAccountCloudflareAccess("acc-1"))).toEqual({
      status: "loaded",
      client_id: "client-id",
    });
  });

  it.each(["replace", "remove"] satisfies Array<"replace" | "remove">)(
    "retains only the safe rollback recovery category for %s",
    async (action) => {
      const consoleError = suppressConsoleError();
      setupTauriMocks(() => {
        throw {
          type: "UserVisible",
          message:
            "Write reflected current-dummy-secret previous-dummy-secret. Credential rollback failed (FreshRSS password: restored; Cloudflare Access: failed). Recovery required: re-enter credentials or remove Access in account settings before reconnecting.",
        };
      });
      const result = await updateAccountCredentials(
        "acc-2",
        "https://reader.example.com",
        "alice",
        undefined,
        action === "replace" ? { action, clientId: "dummy-id", clientSecret: "current-dummy-secret" } : { action },
      );
      expect(Result.unwrapError(result)).toEqual({
        type: "UserVisible",
        message: "Cloudflare Access credential recovery required.",
      });
      expect(consoleError).not.toHaveBeenCalled();
    },
  );

  it("preserves structured rollback targets while redacting secret values", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks(() => {
      throw {
        type: "UserVisible",
        kind: "credential_rollback_failed",
        message: "Write reflected current-dummy-secret previous-dummy-secret",
        credential_rollback_targets: ["password"],
      };
    });
    const result = await updateAccountCredentials("acc-2", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "dummy-id",
      clientSecret: "current-dummy-secret",
    });
    expect(Result.unwrapError(result)).toEqual({
      type: "UserVisible",
      kind: "credential_rollback_failed",
      message: "Cloudflare Access credential recovery required.",
      credential_rollback_targets: ["password"],
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "raw rollback text",
      error: new Error(
        "current-dummy-secret. Credential rollback failed (FreshRSS password: failed; Cloudflare Access: restored). Recovery required: re-enter credentials or remove Access in account settings before reconnecting.",
      ),
      type: "UserVisible",
    },
    {
      label: "ordinary native error",
      error: { type: "UserVisible", message: "current-dummy-secret previous-dummy-secret Recovery required" },
      type: "UserVisible",
    },
    {
      label: "malformed native error",
      error: { type: "UserVisible", message: "current-dummy-secret", unexpected: true },
      type: "UserVisible",
    },
    {
      label: "unknown rejection",
      error: { details: "current-dummy-secret previous-dummy-secret" },
      type: "UserVisible",
    },
    {
      label: "native retry category",
      error: { type: "Retryable", message: "current-dummy-secret previous-dummy-secret" },
      type: "Retryable",
    },
    { label: "raw timeout", error: new Error("timeout current-dummy-secret previous-dummy-secret"), type: "Retryable" },
    {
      label: "rollback with no failed restoration",
      error: {
        type: "UserVisible",
        message:
          "current-dummy-secret. Credential rollback failed (FreshRSS password: restored; Cloudflare Access: restored). Recovery required: re-enter credentials or remove Access in account settings before reconnecting.",
      },
      type: "UserVisible",
    },
  ])("redacts $label without creating a recovery category", async ({ error, type }) => {
    const consoleError = suppressConsoleError();
    setupTauriMocks(() => {
      throw error;
    });
    const result = await updateAccountCredentials("acc-2", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "dummy-id",
      clientSecret: "current-dummy-secret",
    });
    expect(Result.unwrapError(result)).toEqual({
      type,
      message: "Cloudflare Access credential operation failed. Check your connection and keyring access, then retry.",
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    { type: "UserVisible", credential_failure: { target: "cloudflare_access", cause: "canceled" } },
    { type: "Retryable", retry_after_seconds: 30 },
  ])("keeps structured $type metadata when redacting an Access command error", async (metadata) => {
    const consoleError = suppressConsoleError();
    setupTauriMocks(() => {
      throw {
        ...metadata,
        message: "Keychain error: current-dummy-secret",
        kind: "future_kind",
      };
    });
    const result = await updateAccountCredentials("acc-2", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "dummy-id",
      clientSecret: "current-dummy-secret",
    });
    expect(Result.unwrapError(result)).toEqual({
      ...metadata,
      message: "Cloudflare Access credential operation failed. Check your connection and keyring access, then retry.",
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("redacts Access args and response validation failures without a recovery category", async () => {
    const consoleError = suppressConsoleError();
    const invoked = vi.fn();
    setupTauriMocks(() => {
      invoked();
      return { message: "current-dummy-secret previous-dummy-secret" };
    });
    const invalidArgs = await updateAccountCredentials("acc-2", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "",
      clientSecret: "current-dummy-secret",
    });
    expect(invoked).not.toHaveBeenCalled();
    const invalidResponse = await updateAccountCredentials("acc-2", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "dummy-id",
      clientSecret: "current-dummy-secret",
    });
    for (const result of [invalidArgs, invalidResponse]) {
      expect(Result.unwrapError(result)).toEqual({
        type: "UserVisible",
        message: "Cloudflare Access credential operation failed. Check your connection and keyring access, then retry.",
      });
    }
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("redacts Cloudflare Access Secrets from command failure results and console output", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks(() => {
      throw new Error("backend failure echoed dummy-access-secret");
    });

    const result = await updateAccountCredentials("acc-1", "https://reader.example.com", "alice", undefined, {
      action: "replace",
      clientId: "client-id",
      clientSecret: "dummy-access-secret",
    });

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).not.toContain("dummy-access-secret");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each(["", "   "] as const)(
    "allows account credential password %j without trimming before invoking Tauri",
    async (password) => {
      setupTauriMocks((cmd, args) => {
        if (cmd === "update_account_credentials") {
          expect(args).toEqual({
            accountId: "acc-1",
            serverUrl: "https://example.com",
            username: "user",
            password,
          });
          return sampleAccounts[0];
        }
        return null;
      });

      Result.unwrap(await updateAccountCredentials("acc-1", "https://example.com", "user", password));
    },
  );

  it.each([
    ["serverUrl", () => updateAccountCredentials("acc-1", "   ", "user", "secret")],
    ["username", () => updateAccountCredentials("acc-1", "https://example.com", "   ", "secret")],
  ] as const)("rejects blank account credential %s before invoking Tauri", async (_field, runCommand) => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "update_account_credentials") {
        invoked = true;
      }
      return null;
    });

    const result = await runCommand();

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "update_account_credentials", "args");
  });

  it("passes nonblank clipboard text without trimming before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "copy_to_clipboard") {
        expect(args).toEqual({
          text: " copied text ",
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await copyToClipboard(" copied text "));
  });

  it.each(["", "   "])("rejects blank clipboard text %j before invoking Tauri", async (text) => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "copy_to_clipboard") {
        invoked = true;
      }
      return null;
    });

    const result = await copyToClipboard(text);

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "copy_to_clipboard", "args");
  });

  it.each(["", "   ", "https://example.com/article\nnext", "mailto:hello@example.com", "file:///tmp/article.html"])(
    "rejects invalid open-in-browser URL %j before invoking Tauri",
    async (url) => {
      const consoleError = suppressConsoleError();
      let invoked = false;
      setupTauriMocks((cmd) => {
        if (cmd === "open_in_browser") {
          invoked = true;
        }
        return null;
      });

      const result = await openInBrowser(url, false);

      expect(Result.isFailure(result)).toBe(true);
      expect(Result.unwrapError(result).message).toContain("validation failed");
      expect(invoked).toBe(false);
      expectTauriCommandValidationError(consoleError, "open_in_browser", "args");
    },
  );

  it("rejects blank create folder names before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "create_folder") {
        invoked = true;
      }
      return null;
    });

    const result = await createFolder("acc-1", "   ");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "create_folder", "args");
  });

  it("rejects blank article search queries before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "search_articles") {
        invoked = true;
      }
      return null;
    });

    const result = await searchArticles("acc-1", "   ");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "search_articles", "args");
  });

  it("trims article search queries before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "search_articles") {
        expect(args).toEqual({
          accountId: "acc-1",
          query: "fresh",
          offset: undefined,
          limit: undefined,
        });
        return [];
      }
      return null;
    });

    Result.unwrap(await searchArticles("acc-1", " fresh "));
  });

  it("passes an optional article search scope through the final positional argument", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "search_articles") {
        expect(args).toEqual({
          accountId: "acc-1",
          query: "fresh",
          offset: 0,
          limit: 10,
          scope: { kind: "folder", id: "folder-1", mode: "unread" },
        });
        return [];
      }
      return null;
    });

    Result.unwrap(
      await searchArticles("acc-1", " fresh ", 0, 10, { kind: "folder", id: " folder-1 ", mode: "unread" }),
    );
  });

  it("rejects Reading List newline URLs before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "add_to_reading_list") {
        invoked = true;
      }
      return null;
    });

    const result = await addToReadingList("https://example.com/article\nnext");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "add_to_reading_list", "args");
  });

  it("rejects Reading List non-http URLs before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "add_to_reading_list") {
        invoked = true;
      }
      return null;
    });

    const result = await addToReadingList("mailto:hello@example.com");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "add_to_reading_list", "args");
  });

  it("opens mailto links through the external URL command boundary", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "plugin:opener|open_url") {
        expect(args).toEqual({
          url: "mailto:?subject=First&body=https%3A%2F%2Fexample.com",
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await openExternalUrl("mailto:?subject=First&body=https%3A%2F%2Fexample.com"));
  });

  it.each([
    "mailto:?subject=Hello world",
    "mailto:?subject=Hello\tworld",
    "mailto:?subject=Hello\nworld",
    "mailto:?subject=Hello%0Aworld",
    "https://example.com/%0darticle",
    "https://user:secret@example.com/article",
  ])("rejects unsafe external URLs before invoking Tauri: %j", async (url) => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "plugin:opener|open_url") {
        invoked = true;
      }
      return null;
    });

    const result = await openExternalUrl(url);

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "plugin:opener|open_url", "args");
  });

  it("redacts native opener URL tokens before logging or returning them", async () => {
    const consoleError = suppressConsoleError();
    setupTauriMocks((cmd) => {
      if (cmd === "plugin:opener|open_url") {
        throw {
          type: "UserVisible",
          message: "Open failed for https://user:secret@example.com/mail?token=raw-token#auth-fragment",
        };
      }
      return null;
    });

    const error = Result.unwrapError(await openExternalUrl("mailto:?subject=First&body=https%3A%2F%2Fexample.com"));

    expect(error.message).toBe("Open failed for https://example.com/mail?redacted#redacted");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("raw-token");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("auth-fragment");
  });

  it("trims external URL command args before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      if (cmd === "plugin:opener|open_url") {
        expect(args).toEqual({
          url: "https://example.com/article",
        });
        return null;
      }
      return null;
    });

    Result.unwrap(await openExternalUrl(" https://example.com/article "));
  });

  it("rejects unsupported external URL schemes before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "plugin:opener|open_url") {
        invoked = true;
      }
      return null;
    });

    const result = await openExternalUrl("file:///tmp/article.html");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "plugin:opener|open_url", "args");
  });

  it("rejects custom scheme external URLs before invoking Tauri", async () => {
    const consoleError = suppressConsoleError();
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "plugin:opener|open_url") {
        invoked = true;
      }
      return null;
    });

    const result = await openExternalUrl("reader://article/1");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result).message).toContain("validation failed");
    expect(invoked).toBe(false);
    expectTauriCommandValidationError(consoleError, "plugin:opener|open_url", "args");
  });
});
