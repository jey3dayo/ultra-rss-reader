import { parse } from "valibot";
import { expect, it } from "vite-plus/test";
import {
  configureFeedTagSyncArgs,
  FeedTagSyncStatusSchema,
  LocalAccountSyncSettingsDtoSchema,
  LocalMcpAccessInfoSchema,
} from "@/api/schemas";

it.each(["0", "01"])("rejects change ID %s when resuming sync", (id) => {
  const setting = { action: "resume", reviewed: [id], selected: [] };
  expect(() => parse(configureFeedTagSyncArgs, { accountId: "a", setting })).toThrow();
});

it("allows a missing local MCP command as null but rejects an empty string", () => {
  const access = {
    status: "disabled",
    read_granted: false,
    organization_status: "disabled",
    organization_granted: false,
    legacy_inbox_only: false,
    command: null,
  };
  expect(parse(LocalMcpAccessInfoSchema, access)).toEqual(access);
  expect(() => parse(LocalMcpAccessInfoSchema, { ...access, command: "" })).toThrow();
  expect(() => parse(LocalMcpAccessInfoSchema, { ...access, write_status: "disabled" })).toThrow();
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

it("accepts the settings-only sync folder path and rejects unknown folder fields", () => {
  const response = {
    configured: true,
    enabled: true,
    sync_folder_path: "/tmp/test",
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, folder: "/tmp/test" })).toThrow();
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, sync_folder_path: "" })).toThrow();
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, inbox_folder: "fixture/inbox" })).toThrow();
});

it("accepts a valid last sync time and outbox count and rejects invalid values", () => {
  const response = {
    configured: true,
    enabled: true,
    last_sync_at: "2026-12-20T12:34:00Z",
    outbox_count: 2,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(parse(FeedTagSyncStatusSchema, { ...response, last_sync_at: null })).toEqual({
    ...response,
    last_sync_at: null,
  });
  expect(parse(FeedTagSyncStatusSchema, { ...response, outbox_count: null })).toEqual({
    ...response,
    outbox_count: null,
  });
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, last_sync_at: "2026-12-20" })).toThrow();
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, outbox_count: -1 })).toThrow();
});

it("allows an unknown outbox count in local account sync settings", () => {
  const response = {
    account_id: "a",
    sync_folder_name: "Sync",
    sync_folder_path: "/tmp/Sync",
    sync_account_id: "sync-account",
    device_id: "device",
    enabled: true,
    last_sync_at: "2026-12-20T12:34:00Z",
    outbox_count: null,
  };
  expect(parse(LocalAccountSyncSettingsDtoSchema, response)).toEqual(response);
});

it("accepts held conflict names and rejects counts or blank names", () => {
  const response = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: ["Comic"], unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(() =>
    parse(FeedTagSyncStatusSchema, {
      ...response,
      report: { ...response.report, local_conflicts: 1 },
    }),
  ).toThrow();
  expect(() =>
    parse(FeedTagSyncStatusSchema, {
      ...response,
      report: { ...response.report, local_conflicts: [""] },
    }),
  ).toThrow();
});

it("accepts an other-group-only history warning and rejects non-booleans", () => {
  const response = {
    configured: true,
    enabled: true,
    other_group_history_only: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(parse(FeedTagSyncStatusSchema, { ...response, other_group_history_only: false })).toEqual({
    ...response,
    other_group_history_only: false,
  });
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, other_group_history_only: "true" })).toThrow();
});

it("exposes nonblank folder name and path for the chosen sync folder", () => {
  const response = {
    configured: true,
    enabled: true,
    sync_folder_name: "Sync Folder",
    sync_folder_path: "/Users/alice/Sync Folder",
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  expect(parse(FeedTagSyncStatusSchema, response)).toEqual(response);
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, sync_folder_name: "" })).toThrow();
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, sync_folder_name: null })).not.toThrow();
  expect(() => parse(FeedTagSyncStatusSchema, { ...response, sync_folder_path: null })).not.toThrow();
});
