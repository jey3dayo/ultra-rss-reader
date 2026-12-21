import { parse } from "valibot";
import { expect, it } from "vitest";
import { configureFeedTagSyncArgs, FeedTagSyncStatusSchema, LocalMcpAccessInfoSchema } from "@/api/schemas";

it.each(["0", "01"])("rejects change ID %s when resuming sync", (id) => {
  const setting = { action: "resume", reviewed: [id], selected: [] };
  expect(() => parse(configureFeedTagSyncArgs, { accountId: "a", setting })).toThrow();
});

it("allows a missing local MCP command as null but rejects an empty string", () => {
  const access = {
    status: "disabled",
    write_status: "blocked",
    read_granted: false,
    organization_status: "disabled",
    organization_granted: false,
    command: null,
  };
  expect(parse(LocalMcpAccessInfoSchema, access)).toEqual(access);
  expect(() => parse(LocalMcpAccessInfoSchema, { ...access, command: "" })).toThrow();
});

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

it("exposes only a nonblank folder name for the chosen sync folder", () => {
  const response = {
    configured: true,
    enabled: true,
    sync_folder_name: "Sync Folder",
    changes: [],
    report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, sync_folder_name: "" })).toThrow();
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, sync_folder_name: null })).not.toThrow();
});
