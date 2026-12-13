import { describe, expect, it } from "vitest";
import { parseReleaseNotes } from "@/lib/release-notes";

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
