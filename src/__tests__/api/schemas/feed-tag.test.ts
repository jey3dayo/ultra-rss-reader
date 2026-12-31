import { parse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import {
  addFeedTagLinksArgs,
  createFeedTagArgs,
  FeedTagDtoSchema,
  importFeedTagsArgs,
  listFeedTaggedArticlesArgs,
  previewFeedTagImportArgs,
} from "@/api/schemas";
import { MAX_FEED_TAG_FILE_BYTES } from "@/api/schemas/commands/feed-tag";

describe("feed tag IPC", () => {
  it("requires 64 lowercase hexadecimal digits for an import revision", () => {
    const revision = "0123456789abcdef".repeat(4);
    const read = (value: string) => parse(importFeedTagsArgs, { accountId: "a", tagJson: "{}", revision: value });
    expect(read(revision).revision).toBe(revision);
    for (const invalid of [revision.slice(1), `${revision}0`, revision.toUpperCase(), "g".repeat(64)]) {
      expect(() => read(invalid)).toThrow();
    }
  });

  it("limits tag JSON by UTF-8 bytes even when the character count is smaller", () => {
    const tagJson = JSON.stringify("é".repeat((MAX_FEED_TAG_FILE_BYTES - 2) / 2));
    const preview = (value: string) => parse(previewFeedTagImportArgs, { accountId: "a", tagJson: value });
    expect(preview(tagJson).tagJson).toBe(tagJson);
    expect(() => preview(`${tagJson} `)).toThrow();
  });

  it("normalizes names without silently changing target IDs", () => {
    expect(parse(createFeedTagArgs, { accountId: "a", name: "  News  " }).name).toBe("News");
    for (const name of [" ", "x".repeat(51), "News\nTech"]) {
      expect(() => parse(createFeedTagArgs, { accountId: "a", name })).toThrow();
    }
    for (const feedIds of [[], ["f", " "], ["f", " g"]]) {
      expect(() => parse(addFeedTagLinksArgs, { accountId: "a", tagIds: ["t"], feedIds })).toThrow();
    }
  });

  it("canonicalizes selected tags without accepting an empty or ambiguous reader scope", () => {
    const scope = { kind: "account", accountId: "a", tagIds: ["y", "x", "y"] };
    const list = (input: unknown) => parse(listFeedTaggedArticlesArgs, { scope: input, mode: "all" });
    expect(list(scope).scope.tagIds).toEqual(["x", "y"]);
    for (const tagIds of [[], [" x"], Array.from({ length: 65 }, (_, i) => String(i)), Array(129).fill("x")]) {
      expect(() => list({ ...scope, tagIds })).toThrow();
    }
    expect(() => list({ ...scope, folderId: "f" })).toThrow();
    expect(() => list({ ...scope, kind: "folder" })).toThrow();
  });

  it("distinguishes an unassigned feed tag from a malformed response", () => {
    const tag = { id: "t", account_id: "a", name: "News" };
    expect(parse(FeedTagDtoSchema, { ...tag, feed_ids: [] }).feed_ids).toEqual([]);
    expect(() => parse(FeedTagDtoSchema, tag)).toThrow();
    expect(() => parse(FeedTagDtoSchema, { ...tag, feed_ids: ["f", "f"] })).toThrow();
  });
});
