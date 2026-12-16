import { describe, expect, it } from "vitest";
import { formatStoreReleaseNotes, parseReleaseNotes } from "@/lib/release-notes";

describe("parseReleaseNotes", () => {
  it("groups release bullets by heading and keeps the original text and order", () => {
    const body = [
      "## 🚀 Features",
      "",
      "- Smart folders (#1028)",
      "- <b>Raw text</b> (#1030)",
      "## 🐛 Bug Fixes",
      "* Fix selection",
      "## 📚 Documentation",
      "- Update setup instructions",
      "## 🔧 Maintenance",
      "- Update toolchain",
    ].join("\r\n");

    expect(
      parseReleaseNotes(body).map(({ heading, blocks }) => ({
        heading,
        items: blocks.flatMap((block) => (block.kind === "list" ? block.items.map(({ text }) => text) : [])),
      })),
    ).toEqual([
      { heading: { kind: "features" }, items: ["Smart folders (#1028)", "<b>Raw text</b> (#1030)"] },
      { heading: { kind: "fixes" }, items: ["Fix selection"] },
      { heading: { kind: "documentation" }, items: ["Update setup instructions"] },
      { heading: { kind: "other" }, items: ["Update toolchain"] },
    ]);
  });

  it("keeps custom headings, unsectioned bullets, and ordinary text", () => {
    const sections = parseReleaseNotes(
      "- Unsectioned\n## 📦 Packaging\nA note about installers.\n- New signing policy",
    );
    expect(sections).toMatchObject([
      { heading: { kind: "other" }, blocks: [{ kind: "list", items: [{ text: "Unsectioned" }] }] },
      {
        heading: { kind: "custom", text: "📦 Packaging" },
        blocks: [
          { kind: "text", text: "A note about installers." },
          { kind: "list", items: [{ text: "New signing policy" }] },
        ],
      },
    ]);
  });

  it.each(["", " \n\t\r\n", "## 🚀 Features\n\n## 🐛 Bug Fixes"])("finds no entries in %j", (body) => {
    expect(parseReleaseNotes(body)).toEqual([]);
  });
});
describe("formatStoreReleaseNotes", () => {
  it("removes trailing tracker ranges without stripping ranges in prose", () => {
    const body = [
      "- 内部処理を整理しました。(#365–#371、#374、#376–#382、#385)",
      "- 既存の挙動を維持しました。(#365–#371)",
      "- Fixed loading. （#100 - #102, #104）",
      "- GitHub Issues（#51〜#56）へ移行しました。",
    ].join("\n");

    expect(formatStoreReleaseNotes(body)).toBe(
      [
        "- 内部処理を整理しました。",
        "- 既存の挙動を維持しました。",
        "- Fixed loading.",
        "- GitHub Issues（#51〜#56）へ移行しました。",
      ].join("\n"),
    );
  });

  it("strips only tracker annotations and keeps the DB warning and real help", () => {
    const tracker = "https://github.com/jey3dayo/ultra-rss-reader";
    const warning =
      "この版はデータベースの形式を変更します。v0.67.59 以前から更新すると、更新後に前の版へ戻すことはできません。";
    const body = [
      warning,
      "- フィードにタグを付けられます。 （#1115, #1116、#1139）",
      "- Fixed filtering. (#1141, PR #1142)",
      `- Read [the help](https://example.com/guide#123) and [the details](${tracker}/issues/124). ([#125](${tracker}/pull/125))`,
      "- タグ #123 と v1.2.3 を確認しました（3件）",
      "- 値 `(#123)`、色 `#123456`、`#!/bin/sh` は変更しません。",
      `- Inline code: \`[#123](${tracker}/issues/123)\``,
      "```text",
      "literal (#123)",
      "```",
      `- [#126](${tracker}/issues/126)`,
    ].join("\n");
    expect(formatStoreReleaseNotes(body)).toBe(
      [
        warning,
        "- フィードにタグを付けられます。",
        "- Fixed filtering.",
        "- Read [the help](https://example.com/guide#123) and the details.",
        "- タグ #123 と v1.2.3 を確認しました（3件）",
        "- 値 `(#123)`、色 `#123456`、`#!/bin/sh` は変更しません。",
        `- Inline code: \`[#123](${tracker}/issues/123)\``,
        "```text",
        "literal (#123)",
        "```",
        "",
      ].join("\n"),
    );
  });
});
