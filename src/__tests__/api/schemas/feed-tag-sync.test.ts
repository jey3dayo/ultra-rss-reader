import { parse } from "valibot";
import { expect, it } from "vitest";
import { configureFeedTagSyncArgs, FeedTagSyncStatusSchema } from "@/api/schemas";

it("accepts reviewed selection but does not accept a folder path through IPC", () => {
  const accountId = "a";
  expect(
    parse(configureFeedTagSyncArgs, { accountId, setting: { action: "resume", reviewed: ["1"], selected: [] } })
      .setting,
  ).toEqual({ action: "resume", reviewed: ["1"], selected: [] });
  expect(() =>
    parse(configureFeedTagSyncArgs, { accountId, setting: { action: "choose", path: "/tmp/test" } }),
  ).toThrow();
});

it("rejects a settings response that exposes the chosen private path", () => {
  const response = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, folder: "/tmp/test" })).toThrow();
});
