import { Result } from "@praha/byethrow";
import { suppressConsoleError } from "@tests/helpers/console-spies";
import { describe, expect, it } from "vite-plus/test";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import { addToReadingList, checkBrowserEmbedSupport, discoverFeeds, openInBrowser } from "@/api/tauri-commands";
import { normalizeArticleExternalBrowserUrl } from "@/lib/articles/article-actions";
import i18n from "@/lib/i18n";
import { copyTextToClipboard } from "@/lib/runtime/clipboard";
import {
  isDatabaseMaintenanceBusyError,
  isLocalizableUserVisibleAppErrorMessage,
  localizeUserVisibleAppErrorMessage,
} from "@/lib/ui/localize-app-error-message";
import { classifyRuntimeActionErrorCategory, createSchemaParseAppError, validationKind } from "@/lib/ui-errors";

const databaseMaintenanceBusyMessage =
  "Database maintenance is unavailable while syncing. Try again after sync completes.";
const apiHtmlAuthErrorMessage =
  "Auth error: The API returned an HTML page. Check the server URL and any access gateway settings.";

it("uses the legacy maintenance message only when an error has no recognized kind", () => {
  expect(isDatabaseMaintenanceBusyError({ message: databaseMaintenanceBusyMessage })).toBe(true);
  expect(isDatabaseMaintenanceBusyError({ message: databaseMaintenanceBusyMessage, kind: "database_locked" })).toBe(
    false,
  );
});

describe("localizeUserVisibleAppErrorMessage", () => {
  it.each([
    [() => discoverFeeds("ftp://example.com"), "errors.unsupported_http_url"],
    [() => discoverFeeds("https://"), "errors.unsupported_http_url"],
    [() => discoverFeeds("https://user@example.com"), "errors.embedded_credentials_url"],
    [() => openInBrowser("https://localhost/"), "errors.private_or_loopback_url"],
    [() => checkBrowserEmbedSupport("http://127.0.0.1/"), "errors.private_or_loopback_url"],
  ] as const)("translates %s by its failed URL check even after rewording", async (run, key) => {
    const spy = suppressConsoleError();
    try {
      const error = Result.unwrapError(await run());
      expect(error.type).toBe("UserVisible");
      expect(localizeUserVisibleAppErrorMessage({ ...error, message: "Reworded" })).toBe(i18n.t(key));
      expect(localizeUserVisibleAppErrorMessage({ ...error, message: databaseMaintenanceBusyMessage })).toBe(
        i18n.t(key),
      );
      expect(parseAppErrorOrNull(error)).toMatchObject({ type: error.type, message: error.message });
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    [() => normalizeArticleExternalBrowserUrl("mailto:hello@example.com"), "errors.unsupported_http_url"],
    [() => normalizeArticleExternalBrowserUrl("https://user:pass@example.com"), "errors.article_url_credentials"],
    [() => copyTextToClipboard(""), "errors.invalid_clipboard_text"],
    [() => copyTextToClipboard("file:///article.html", { category: "article_link" }), "errors.unsupported_http_url"],
  ] as const)("translates article and clipboard validation after rewording: %s", async (run, key) => {
    const error = Result.unwrapError(await run());
    expect(localizeUserVisibleAppErrorMessage({ ...error, message: "Reworded" })).toBe(i18n.t(key));
  });

  it("leaves an unrelated Reading List constraint untranslated", async () => {
    const spy = suppressConsoleError();
    try {
      const error = Result.unwrapError(await addToReadingList(`https://example.com/${"a".repeat(16384)}`));
      expect(error.message).toContain("Reading List URL must be");
      expect(localizeUserVisibleAppErrorMessage(error)).toBe(error.message);
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps response validation distinct from a contradictory URL message", () => {
    const error = createSchemaParseAppError("response", "private detail");
    expect(localizeUserVisibleAppErrorMessage({ ...error, message: "Changed" })).toBe(
      i18n.t("errors.response_validation"),
    );
    expect(
      localizeUserVisibleAppErrorMessage({ ...error, message: "Only http:// and https:// URLs are supported" }),
    ).toBe(i18n.t("errors.response_validation"));
  });

  it.each([undefined, "future_validation"])("falls back to legacy wording for validation kind %s", async (kind) => {
    const originalLanguage = i18n.language;
    try {
      await i18n.changeLanguage("ja");
      const message = "Only http:// and https:// URLs are supported";
      for (const text of [message, `Command validation failed: url: ${message}`]) {
        const error = { message: text, [validationKind]: kind };
        expect(localizeUserVisibleAppErrorMessage(error)).toBe(i18n.t("errors.unsupported_http_url"));
      }
    } finally {
      await i18n.changeLanguage(originalLanguage);
    }
  });

  it("translates maintenance by kind even when the backend wording changes", () => {
    expect(localizeUserVisibleAppErrorMessage({ kind: "database_maintenance_busy", message: "Sync in progress" })).toBe(
      i18n.t("errors.database_maintenance_busy"),
    );
  });

  it.each([databaseMaintenanceBusyMessage, `Command failed: ${databaseMaintenanceBusyMessage}`])(
    "does not infer maintenance from %s for a different known kind",
    async (message) => {
      const originalLanguage = i18n.language;
      try {
        await i18n.changeLanguage("ja");
        expect(localizeUserVisibleAppErrorMessage({ kind: "database_disk_full", message })).toBe(message);
      } finally {
        await i18n.changeLanguage(originalLanguage);
      }
    },
  );

  it.each([undefined, "future_kind"])("uses legacy suffix matching after parsing kind %s", (kind) => {
    const error = parseAppErrorOrNull({
      type: "UserVisible",
      kind,
      message: `Command failed: ${databaseMaintenanceBusyMessage}`,
    });
    if (!error) throw new Error("Expected a valid AppError");
    expect(localizeUserVisibleAppErrorMessage(error)).toBe(i18n.t("errors.database_maintenance_busy"));
  });

  it("maps the known backend message to locale copy", async () => {
    await i18n.changeLanguage("ja");
    expect(isLocalizableUserVisibleAppErrorMessage(databaseMaintenanceBusyMessage)).toBe(true);
    expect(localizeUserVisibleAppErrorMessage(databaseMaintenanceBusyMessage)).toBe(
      "同期中はデータベースのメンテナンスを実行できません。同期が完了してから再試行してください。",
    );

    await i18n.changeLanguage("en");
    expect(localizeUserVisibleAppErrorMessage(databaseMaintenanceBusyMessage)).toBe(databaseMaintenanceBusyMessage);
  });

  it("localizes the known API HTML auth error without changing its English copy", async () => {
    const originalLanguage = i18n.language;
    try {
      await i18n.changeLanguage("ja");
      expect(isLocalizableUserVisibleAppErrorMessage(apiHtmlAuthErrorMessage)).toBe(true);
      expect(localizeUserVisibleAppErrorMessage(apiHtmlAuthErrorMessage)).toBe(
        "認証エラー: サーバーから想定外の応答が返されました。サーバーURLとアクセス認証の設定を確認してください。",
      );

      await i18n.changeLanguage("en");
      expect(localizeUserVisibleAppErrorMessage(apiHtmlAuthErrorMessage)).toBe(apiHtmlAuthErrorMessage);
    } finally {
      await i18n.changeLanguage(originalLanguage);
    }
  });

  it.each([
    ["Only http:// and https:// URLs are supported", "http:// または https:// の URL のみ使用できます"],
    ["Article URLs must not include credentials", "記事の URL にユーザー名やパスワードを含めることはできません"],
    ["Invalid clipboard text", "コピーできないテキストです"],
    [
      "Requests to private/loopback addresses are not allowed",
      "プライベート / ループバックアドレスの URL は使用できません",
    ],
    ["URLs with embedded credentials are not allowed", "URL にユーザー名やパスワードを含めることはできません"],
    ["URLs must include a host", "URL にホストが含まれていません"],
  ])("localizes the frontend-owned message %j in ja and keeps English in en", async (message, japanese) => {
    const originalLanguage = i18n.language;
    try {
      await i18n.changeLanguage("ja");
      expect(isLocalizableUserVisibleAppErrorMessage(message)).toBe(true);
      expect(localizeUserVisibleAppErrorMessage(message)).toBe(japanese);

      await i18n.changeLanguage("en");
      expect(localizeUserVisibleAppErrorMessage(message)).toBe(message);
    } finally {
      await i18n.changeLanguage(originalLanguage);
    }
  });

  it("localizes a known message wrapped in the command validation prefix", async () => {
    const wrapped = "Command validation failed: url: Requests to private/loopback addresses are not allowed";
    const originalLanguage = i18n.language;
    try {
      await i18n.changeLanguage("ja");
      expect(isLocalizableUserVisibleAppErrorMessage(wrapped)).toBe(true);
      expect(localizeUserVisibleAppErrorMessage(wrapped)).toBe(
        "プライベート / ループバックアドレスの URL は使用できません",
      );

      await i18n.changeLanguage("en");
      expect(localizeUserVisibleAppErrorMessage(wrapped)).toBe(
        "Requests to private/loopback addresses are not allowed",
      );
    } finally {
      await i18n.changeLanguage(originalLanguage);
    }
  });

  it("leaves unknown messages unchanged", () => {
    expect(localizeUserVisibleAppErrorMessage("something else")).toBe("something else");
    expect(isLocalizableUserVisibleAppErrorMessage("something else")).toBe(false);
  });
});

describe("native share errors", () => {
  const rewordedMessage = "A different error message";

  it("translates and categorizes invalid clipboard text without matching the native message", () => {
    const error = parseAppErrorOrNull({
      type: "UserVisible",
      message: rewordedMessage,
      kind: "invalid_clipboard_text",
    });
    if (!error) throw new Error("Expected a valid AppError");
    expect(localizeUserVisibleAppErrorMessage(error)).toBe(i18n.t("errors.invalid_clipboard_text"));
    expect(classifyRuntimeActionErrorCategory(error)).toBe("invalid_text");
  });

  it("categorizes invalid Reading List URLs without translating unrelated constraints", () => {
    const error = parseAppErrorOrNull({
      type: "UserVisible",
      message: rewordedMessage,
      kind: "invalid_reading_list_url",
    });
    if (!error) throw new Error("Expected a valid AppError");
    expect(localizeUserVisibleAppErrorMessage(error)).toBe(rewordedMessage);
    expect(classifyRuntimeActionErrorCategory(error)).toBe("invalid_url");
  });
});
