import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "@praha/byethrow";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { parse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { TagDtoSchema } from "@/api/schemas";
import {
  ACCOUNT_NAME_MAX_CHARS,
  addAccountArgs,
  addLocalFeedArgs,
  addToReadingListArgs,
  checkBrowserEmbedSupportArgs,
  copyToClipboardArgs,
  createFolderArgs,
  createTagArgs,
  discoverFeedsArgs,
  FEED_TITLE_MAX_CHARS,
  FOLDER_NAME_MAX_CHARS,
  importOpmlArgs,
  normalizeTagColorForCommand,
  normalizeTagColorForView,
  OPML_IMPORT_CONTENT_MAX_BYTES,
  openExternalUrlArgs,
  openInBrowserArgs,
  PREFERENCE_VALUE_MAX_BYTES,
  READING_LIST_URL_MAX_BYTES,
  renameAccountArgs,
  renameFeedArgs,
  renameFolderArgs,
  renameTagArgs,
  SHARE_COMMAND_TEXT_MAX_BYTES,
  SHARE_COMMAND_TEXT_MAX_CHARS,
  SHARE_URL_MAX_BYTES,
  saveToRaindropArgs,
  TAG_COLOR_VALIDATION_MESSAGE,
  TAG_NAME_MAX_CHARS,
} from "@/api/schemas/commands";
import { createTag, renameAccount, renameFeed, renameTag } from "@/api/tauri-commands";

function readRustCommandSource(fileName: string) {
  const sourcePath = join(process.cwd(), "src-tauri/src/commands", fileName);
  const source = readFileSync(sourcePath, "utf8");
  if (fileName === "account_commands/mod.rs") {
    return `${source}\n${readFileSync(join(process.cwd(), "src-tauri/src/commands/account_commands/validation.rs"), "utf8")}`;
  }
  return source;
}

function readRustDomainSource(fileName: string) {
  return readFileSync(join(process.cwd(), "src-tauri/src/domain", fileName), "utf8");
}

function readRustServiceSource(fileName: string) {
  return readFileSync(join(process.cwd(), "src-tauri/src/service", fileName), "utf8");
}

function extractRustUsizeConst(source: string, constName: string) {
  const match = source.match(
    new RegExp(`(?:pub(?:\\(crate\\))? )?const ${constName}: usize = (\\d+)(?: \\* (\\d+))?;`),
  );
  expect(match, `${constName} should exist`).not.toBeNull();
  return Number(match?.[1]) * Number(match?.[2] ?? 1);
}

function extractRustComputedUsizeConst(
  source: string,
  constName: string,
  dependencyName: string,
  dependencyValue: number,
) {
  const match = source.match(
    new RegExp(`(?:pub\\(crate\\) |pub )?const ${constName}: usize = ${dependencyName} \\* (\\d+);`),
  );
  expect(match, `${constName} computed max length const should exist`).not.toBeNull();
  return dependencyValue * Number(match?.[1]);
}

function extractRustValidationLimit(source: string, messagePrefix: string) {
  const match = source.match(new RegExp(`${messagePrefix} must be (\\d+) characters or less`));
  expect(match, `${messagePrefix} max length validation should exist`).not.toBeNull();
  return Number(match?.[1]);
}

describe("command args validation parity", () => {
  it("validates renamed folder names and IDs before IPC", () => {
    expect(parse(renameFolderArgs, { folderId: " folder-1 ", name: " Reading " })).toEqual({
      folderId: "folder-1",
      name: "Reading",
    });
    for (const args of [
      { folderId: "", name: "Reading" },
      { folderId: "folder-1", name: " " },
      { folderId: "folder-1", name: "a".repeat(FOLDER_NAME_MAX_CHARS + 1) },
    ])
      expect(() => parse(renameFolderArgs, args)).toThrow();
  });

  it("keeps frontend command name lengths aligned with Rust validation", () => {
    expect(
      parse(renameAccountArgs, {
        accountId: "acc-1",
        name: ` ${"a".repeat(ACCOUNT_NAME_MAX_CHARS)} `,
      }),
    ).toEqual({
      accountId: "acc-1",
      name: "a".repeat(ACCOUNT_NAME_MAX_CHARS),
    });
    expect(
      parse(renameFeedArgs, {
        feedId: "feed-1",
        title: ` ${"a".repeat(FEED_TITLE_MAX_CHARS)} `,
      }),
    ).toEqual({
      feedId: "feed-1",
      title: "a".repeat(FEED_TITLE_MAX_CHARS),
    });
    expect(
      parse(createFolderArgs, {
        accountId: "acc-1",
        name: ` ${"a".repeat(FOLDER_NAME_MAX_CHARS)} `,
      }),
    ).toEqual({
      accountId: "acc-1",
      name: "a".repeat(FOLDER_NAME_MAX_CHARS),
    });
    expect(
      parse(renameTagArgs, {
        tagId: "tag-1",
        name: ` ${"a".repeat(TAG_NAME_MAX_CHARS)} `,
      }),
    ).toEqual({
      tagId: "tag-1",
      name: "a".repeat(TAG_NAME_MAX_CHARS),
    });

    expect(() =>
      parse(renameAccountArgs, {
        accountId: "acc-1",
        name: "a".repeat(ACCOUNT_NAME_MAX_CHARS + 1),
      }),
    ).toThrow(`Account name must be ${ACCOUNT_NAME_MAX_CHARS} characters or less`);
    expect(() =>
      parse(renameFeedArgs, {
        feedId: "feed-1",
        title: "a".repeat(FEED_TITLE_MAX_CHARS + 1),
      }),
    ).toThrow(`Feed title must be ${FEED_TITLE_MAX_CHARS} characters or less`);
    expect(() =>
      parse(createFolderArgs, {
        accountId: "acc-1",
        name: "a".repeat(FOLDER_NAME_MAX_CHARS + 1),
      }),
    ).toThrow(`Folder name must be ${FOLDER_NAME_MAX_CHARS} characters or less`);
    expect(() =>
      parse(renameTagArgs, {
        tagId: "tag-1",
        name: "a".repeat(TAG_NAME_MAX_CHARS + 1),
      }),
    ).toThrow(`Tag name must be ${TAG_NAME_MAX_CHARS} characters or less`);

    expect(extractRustValidationLimit(readRustCommandSource("account_commands/mod.rs"), "Account name")).toBe(
      ACCOUNT_NAME_MAX_CHARS,
    );
    expect(extractRustUsizeConst(readRustServiceSource("feed_validation.rs"), "FEED_TITLE_MAX_CHARS")).toBe(
      FEED_TITLE_MAX_CHARS,
    );
    expect(extractRustUsizeConst(readRustDomainSource("folder.rs"), "FOLDER_NAME_MAX_CHARS")).toBe(
      FOLDER_NAME_MAX_CHARS,
    );
    expect(extractRustValidationLimit(readRustCommandSource("tag_commands.rs"), "Tag name")).toBe(TAG_NAME_MAX_CHARS);
  });

  it("keeps frontend byte and share command limits aligned with Rust validation", () => {
    const shareCommands = readRustCommandSource("share_commands.rs");
    const preferenceDomain = readRustDomainSource("preference.rs");

    expect(extractRustUsizeConst(shareCommands, "CLIPBOARD_TEXT_MAX_CHARS")).toBe(SHARE_COMMAND_TEXT_MAX_CHARS);
    expect(
      extractRustComputedUsizeConst(
        shareCommands,
        "CLIPBOARD_TEXT_MAX_BYTES",
        "CLIPBOARD_TEXT_MAX_CHARS",
        SHARE_COMMAND_TEXT_MAX_CHARS,
      ),
    ).toBe(SHARE_COMMAND_TEXT_MAX_BYTES);
    expect(extractRustUsizeConst(shareCommands, "SHARE_URL_MAX_BYTES")).toBe(SHARE_URL_MAX_BYTES);
    expect(shareCommands).toMatch(/const READING_LIST_URL_MAX_BYTES: usize = SHARE_URL_MAX_BYTES;/);
    expect(READING_LIST_URL_MAX_BYTES).toBe(SHARE_URL_MAX_BYTES);
    expect(extractRustUsizeConst(preferenceDomain, "PREFERENCE_VALUE_MAX_BYTES")).toBe(PREFERENCE_VALUE_MAX_BYTES);
    expect(extractRustUsizeConst(readRustServiceSource("opml/mod.rs"), "OPML_IMPORT_CONTENT_MAX_BYTES")).toBe(
      OPML_IMPORT_CONTENT_MAX_BYTES,
    );

    expect(parse(addToReadingListArgs, { url: "https://example.com/" }).url).toBe("https://example.com/");
    expect(
      parse(copyToClipboardArgs, {
        text: "x".repeat(SHARE_COMMAND_TEXT_MAX_CHARS),
      }).text,
    ).toBe("x".repeat(SHARE_COMMAND_TEXT_MAX_CHARS));
    expect(() =>
      parse(copyToClipboardArgs, {
        text: "x".repeat(SHARE_COMMAND_TEXT_MAX_CHARS + 1),
      }),
    ).toThrow(`Clipboard text must be ${SHARE_COMMAND_TEXT_MAX_CHARS} graphemes or less`);
  });

  it("keeps OPML import command args bounded for large files", () => {
    expect(parse(importOpmlArgs, { accountId: "acc-1", opmlContent: "<opml />" })).toEqual({
      accountId: "acc-1",
      opmlContent: "<opml />",
    });
    expect(() =>
      parse(importOpmlArgs, {
        accountId: "acc-1",
        opmlContent: "a".repeat(OPML_IMPORT_CONTENT_MAX_BYTES + 1),
      }),
    ).toThrow(`OPML import file must be ${OPML_IMPORT_CONTENT_MAX_BYTES} UTF-8 bytes or less`);
  });

  it("normalizes tag colors with the same command and view helper contract", () => {
    expect(parse(renameTagArgs, { tagId: "tag-1", name: "Review", color: "#Cf7868" })).toEqual({
      tagId: "tag-1",
      name: "Review",
      color: "#cf7868",
    });
    expect(parse(renameTagArgs, { tagId: "tag-1", name: "Review", color: "   " })).toEqual({
      tagId: "tag-1",
      name: "Review",
      color: null,
    });
    expect(parse(renameTagArgs, { tagId: "tag-1", name: "Review", color: null })).toEqual({
      tagId: "tag-1",
      name: "Review",
      color: null,
    });
    expect(parse(createTagArgs, { name: "Review", color: "   " })).toEqual({
      name: "Review",
      color: undefined,
    });
    expect(normalizeTagColorForCommand("#FF0000")).toBe("#ff0000");
    expect(normalizeTagColorForCommand("   ")).toBeNull();
    expect(normalizeTagColorForView("#Cf7868")).toBe("#cf7868");
    expect(normalizeTagColorForView("#fff")).toBeNull();
    expect(parse(TagDtoSchema, { id: "tag-1", name: "Review", color: "#ABCDEF" }).color).toBe("#abcdef");

    expect(() => parse(renameTagArgs, { tagId: "tag-1", name: "Review", color: "#fff" })).toThrow(
      TAG_COLOR_VALIDATION_MESSAGE,
    );
    expect(() => parse(renameTagArgs, { tagId: "tag-1", name: "Review", color: "ff0000" })).toThrow(
      TAG_COLOR_VALIDATION_MESSAGE,
    );
    expect(() => parse(renameTagArgs, { tagId: "tag-1", name: "Review", color: "#gg0000" })).toThrow(
      TAG_COLOR_VALIDATION_MESSAGE,
    );
  });

  it("rejects max length drift and invalid tag colors before invoking Tauri", async () => {
    let invoked = false;
    setupTauriMocks((cmd) => {
      if (cmd === "rename_account" || cmd === "rename_feed" || cmd === "rename_tag") {
        invoked = true;
      }
      return null;
    });

    const accountResult = await renameAccount("acc-1", "a".repeat(ACCOUNT_NAME_MAX_CHARS + 1));
    const feedResult = await renameFeed("feed-1", "a".repeat(FEED_TITLE_MAX_CHARS + 1));
    const tagNameResult = await renameTag("tag-1", "a".repeat(TAG_NAME_MAX_CHARS + 1), null);
    const tagColorResult = await renameTag("tag-1", "Review", "#fff");

    expect(Result.isFailure(accountResult)).toBe(true);
    expect(Result.isFailure(feedResult)).toBe(true);
    expect(Result.isFailure(tagNameResult)).toBe(true);
    expect(Result.isFailure(tagColorResult)).toBe(true);
    expect(Result.unwrapError(accountResult).message).toContain(
      `Account name must be ${ACCOUNT_NAME_MAX_CHARS} characters or less`,
    );
    expect(Result.unwrapError(feedResult).message).toContain(
      `Feed title must be ${FEED_TITLE_MAX_CHARS} characters or less`,
    );
    expect(Result.unwrapError(tagNameResult).message).toContain(
      `Tag name must be ${TAG_NAME_MAX_CHARS} characters or less`,
    );
    expect(Result.unwrapError(tagColorResult).message).toContain(TAG_COLOR_VALIDATION_MESSAGE);
    expect(invoked).toBe(false);
  });

  it("normalizes valid tag colors before invoking Tauri", async () => {
    const invokedArgs: unknown[] = [];
    setupTauriMocks((cmd, args) => {
      if (cmd === "create_tag" || cmd === "rename_tag") {
        invokedArgs.push(args);
      }
      return cmd === "create_tag" || cmd === "rename_tag" ? { id: "tag-1", name: "Review", color: "#cf7868" } : null;
    });

    Result.unwrap(await createTag("Review", "#Cf7868"));
    Result.unwrap(await renameTag("tag-1", "Review", "   "));

    expect(invokedArgs).toEqual([
      { name: "Review", color: "#cf7868" },
      { tagId: "tag-1", name: "Review", color: null },
    ]);
  });

  it("aligns Local account blank credential policy with FreshRSS command args", () => {
    expect(
      parse(addAccountArgs, {
        kind: "Local",
        name: " Local ",
        serverUrl: "   ",
        appId: "   ",
        appKey: "   ",
        username: "   ",
        password: "   ",
      }),
    ).toEqual({
      kind: "Local",
      name: "Local",
      serverUrl: undefined,
      appId: undefined,
      appKey: undefined,
      username: undefined,
      password: undefined,
    });
    expect(parse(addAccountArgs, { kind: "Local", name: "Local" })).toEqual({
      kind: "Local",
      name: "Local",
    });

    expect(() =>
      parse(addAccountArgs, {
        kind: "FreshRss",
        name: "FreshRSS",
        serverUrl: "   ",
        username: "reader",
        password: "secret",
      }),
    ).toThrow();
    expect(() =>
      parse(addAccountArgs, {
        kind: "FreshRss",
        name: "FreshRSS",
        serverUrl: "https://example.com",
        username: "   ",
        password: "secret",
      }),
    ).toThrow();
  });

  it("applies the user-provided host policy to feed discovery and add URL schemas", () => {
    const cases = [
      {
        label: "uppercase scheme",
        input: " HTTPS://example.com/feed.xml ",
        expected: "HTTPS://example.com/feed.xml",
        valid: true,
      },
      {
        label: "https URL",
        input: "https://example.com/feed.xml",
        expected: "https://example.com/feed.xml",
        valid: true,
      },
      {
        label: "http URL",
        input: "http://example.com/feed.xml",
        expected: "http://example.com/feed.xml",
        valid: true,
      },
      { label: "ftp URL", input: "ftp://example.com/feed.xml", valid: false },
      { label: "mailto URL", input: "mailto:reader@example.com", valid: false },
      { label: "newline URL", input: "https://example.com/\nfeed.xml", valid: false },
      {
        label: "mixed-case localhost",
        input: "http://LOCALHOST./feed.xml",
        valid: false,
        feedValid: true,
        feedExpected: "http://LOCALHOST./feed.xml",
      },
      {
        label: "private IPv4",
        input: "http://192.168.1.2/feed.xml",
        valid: false,
        feedValid: true,
        feedExpected: "http://192.168.1.2/feed.xml",
      },
      { label: "IPv6 zone identifier", input: "http://[fe80::1%25en0]/feed.xml", valid: false },
      {
        label: "IPv4-mapped loopback",
        input: "http://[::ffff:7f00:1]/feed.xml",
        valid: false,
        feedValid: true,
        feedExpected: "http://[::ffff:7f00:1]/feed.xml",
      },
      {
        label: "IPv4-mapped RFC1918",
        input: "http://[::ffff:172.16.0.1]/feed.xml",
        valid: false,
        feedValid: true,
        feedExpected: "http://[::ffff:172.16.0.1]/feed.xml",
      },
      {
        label: "embedded credentials",
        input: "https://user:pass@example.com/feed.xml",
        expected: "https://user:pass@example.com/feed.xml",
        valid: true,
        feedValid: false,
      },
      {
        label: "Unicode IDNA public URL",
        input: "https://例え.テスト/feed.xml",
        expected: "https://例え.テスト/feed.xml",
        valid: true,
      },
      {
        label: "punycode public URL",
        input: "https://xn--r8jz45g.xn--zckzah/feed.xml",
        expected: "https://xn--r8jz45g.xn--zckzah/feed.xml",
        valid: true,
      },
    ] satisfies Array<{
      label: string;
      input: string;
      expected?: string;
      valid: boolean;
      feedValid?: boolean;
      feedExpected?: string;
    }>;

    for (const { input, expected, valid, feedValid, feedExpected } of cases) {
      const browserParse = () => parse(openInBrowserArgs, { url: input });
      if (valid) {
        expect(browserParse().url).toBe(expected);
      } else {
        expect(browserParse).toThrow();
      }

      const feedParsers = [
        () => parse(discoverFeedsArgs, { url: input }),
        () => parse(addLocalFeedArgs, { accountId: "acc-1", url: input }),
      ];
      for (const feedParse of feedParsers) {
        if (feedValid ?? valid) {
          expect(feedParse().url).toBe(feedExpected ?? expected);
        } else {
          expect(feedParse).toThrow();
        }
      }
    }
  });

  it("lets users open LAN-style hosts and use them as feed URLs but blocks them for automatic requests (host privacy policy)", () => {
    const lanUrls = ["http://nas.local/", "http://100.64.0.1/"];

    for (const url of lanUrls) {
      expect(parse(openInBrowserArgs, { url }).url).toBe(url);
      expect(parse(addToReadingListArgs, { url }).url).toBe(url);
      expect(parse(discoverFeedsArgs, { url }).url).toBe(url);
      expect(parse(addLocalFeedArgs, { accountId: "acc-1", url }).url).toBe(url);
      expect(() => parse(checkBrowserEmbedSupportArgs, { url })).toThrow();
    }

    for (const schema of [openInBrowserArgs, addToReadingListArgs]) {
      expect(() => parse(schema, { url: "http://app.localhost/" })).toThrow();
    }
    expect(parse(discoverFeedsArgs, { url: "http://app.localhost/" }).url).toBe("http://app.localhost/");
    expect(parse(addLocalFeedArgs, { accountId: "acc-1", url: "http://app.localhost/" }).url).toBe(
      "http://app.localhost/",
    );
  });

  it("keeps external opener URL schema aligned with the Tauri capability scope", () => {
    const cases = [
      { label: "http URL", input: "http://example.com/article", expected: "http://example.com/article", valid: true },
      {
        label: "https URL",
        input: " https://example.com/article ",
        expected: "https://example.com/article",
        valid: true,
      },
      {
        label: "mailto URL",
        input: "mailto:?subject=First&body=https%3A%2F%2Fexample.com",
        expected: "mailto:?subject=First&body=https%3A%2F%2Fexample.com",
        valid: true,
      },
      { label: "file URL", input: "file:///tmp/article.html", valid: false },
      { label: "custom scheme URL", input: "reader://article/1", valid: false },
      { label: "encoded newline URL", input: "https://example.com/%0Aarticle", valid: false },
      { label: "encoded carriage return URL", input: "https://example.com/%0darticle", valid: false },
      { label: "userinfo URL", input: "https://user:secret@example.com/article", valid: false },
      { label: "mixed-case localhost", input: "http://LOCALHOST./article", valid: false },
      { label: "private IPv4", input: "http://10.0.0.2/article", valid: false },
      { label: "IPv6 zone identifier", input: "http://[fe80::1%25en0]/article", valid: false },
      { label: "IPv4-mapped loopback", input: "http://[::ffff:7f00:1]/article", valid: false },
      { label: "IPv4-mapped RFC1918", input: "http://[::ffff:172.16.0.1]/article", valid: false },
      {
        label: "Unicode IDNA public URL",
        input: "https://例え.テスト/article",
        expected: "https://例え.テスト/article",
        valid: true,
      },
      {
        label: "punycode public URL",
        input: "https://xn--r8jz45g.xn--zckzah/article",
        expected: "https://xn--r8jz45g.xn--zckzah/article",
        valid: true,
      },
    ] satisfies Array<{ label: string; input: string; expected?: string; valid: boolean }>;

    for (const { input, expected, valid } of cases) {
      if (valid) {
        expect(parse(openExternalUrlArgs, { url: input }).url).toBe(expected);
        continue;
      }

      expect(() => parse(openExternalUrlArgs, { url: input })).toThrow();
    }
  });

  it("aligns external URL uppercase scheme policy with browser/open commands", () => {
    expect(parse(openExternalUrlArgs, { url: " HTTPS://example.com/article " })).toEqual({
      url: "HTTPS://example.com/article",
    });
    expect(parse(openExternalUrlArgs, { url: " MAILTO:reader@example.com " })).toEqual({
      url: "MAILTO:reader@example.com",
    });
    expect(parse(openInBrowserArgs, { url: " HTTPS://example.com/article " })).toEqual({
      url: "HTTPS://example.com/article",
    });

    expect(() => parse(openExternalUrlArgs, { url: "javascript:alert(1)" })).toThrow();
    expect(() => parse(openExternalUrlArgs, { url: "https://example.com/\rarticle" })).toThrow();
    expect(() => parse(openExternalUrlArgs, { url: "mailto:?subject=Hello world" })).toThrow();
    expect(() => parse(openExternalUrlArgs, { url: "mailto:?subject=Hello\tworld" })).toThrow();
    expect(() => parse(openInBrowserArgs, { url: "MAILTO:reader@example.com" })).toThrow();
  });

  it("fixes Safari Reading List URL control, whitespace, credential, and length policy", () => {
    expect(parse(addToReadingListArgs, { url: " HTTPS://example.com/article " })).toEqual({
      url: "HTTPS://example.com/article",
    });

    const maxUrl = `https://example.com/article?token=${"x".repeat(
      READING_LIST_URL_MAX_BYTES - "https://example.com/article?token=".length,
    )}`;
    expect(parse(addToReadingListArgs, { url: maxUrl })).toEqual({
      url: maxUrl,
    });

    for (const url of [
      "https://example.com/a\tb",
      "https://example.com/a\u0000b",
      "https://example.com/a b",
      "https://user@example.com/article",
      "https://user:pass@example.com/article",
      `${maxUrl}x`,
    ]) {
      expect(() => parse(addToReadingListArgs, { url })).toThrow();
    }
  });

  it("normalizes Raindrop share URLs with the external browser URL policy", () => {
    expect(parse(saveToRaindropArgs, { url: "https://example.com/my article?q=a b" })).toEqual({
      url: "https://example.com/my%20article?q=a%20b",
    });
    expect(parse(saveToRaindropArgs, { url: " HTTPS://example.com/article " })).toEqual({
      url: "https://example.com/article",
    });

    const maxUrl = `https://example.com/article?token=${"x".repeat(
      SHARE_URL_MAX_BYTES - "https://example.com/article?token=".length,
    )}`;
    expect(parse(saveToRaindropArgs, { url: maxUrl })).toEqual({ url: maxUrl });

    const encodedOverLimit = `https://example.com/${" ".repeat(SHARE_URL_MAX_BYTES - "https://example.com/x".length)}x`;
    for (const url of [
      "https://user@example.com/article",
      "https://user:pass@example.com/a",
      "http://127.0.0.1/a",
      "http://10.0.0.1/a",
      "https://example.com/a\tb",
      "https://example.com/a\nb",
      "https://example.com/a\rb",
      "https://example.com/a\u0000b",
      "mailto:reader@example.com",
      "javascript:alert(1)",
      `${maxUrl}x`,
      encodedOverLimit,
    ]) {
      expect(() => parse(saveToRaindropArgs, { url }), url).toThrow();
    }

    expect(() => parse(addToReadingListArgs, { url: "https://example.com/a b" })).toThrow();
  });

  it("fixes clipboard text policy by control characters, graphemes, and UTF-8 bytes", () => {
    expect(
      parse(copyToClipboardArgs, {
        text: "🙂".repeat(SHARE_COMMAND_TEXT_MAX_CHARS),
      }).text,
    ).toBe("🙂".repeat(SHARE_COMMAND_TEXT_MAX_CHARS));
    expect(parse(copyToClipboardArgs, { text: `e${"\u0301".repeat(16)}` }).text).toBe(`e${"\u0301".repeat(16)}`);
    expect(parse(copyToClipboardArgs, { text: "👨‍👩‍👧‍👦" }).text).toBe("👨‍👩‍👧‍👦");

    for (const text of ["hello\u0000", "hello\tworld", "hello\nworld"]) {
      expect(() => parse(copyToClipboardArgs, { text })).toThrow();
    }

    expect(() =>
      parse(copyToClipboardArgs, {
        text: "x".repeat(SHARE_COMMAND_TEXT_MAX_CHARS + 1),
      }),
    ).toThrow();
    expect(() =>
      parse(copyToClipboardArgs, {
        text: `e${"\u0301".repeat(SHARE_COMMAND_TEXT_MAX_BYTES / 2 + 1)}`,
      }),
    ).toThrow();
  });
});
