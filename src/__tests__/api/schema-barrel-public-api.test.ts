import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expectSortedKeysForTarget } from "@tests/helpers/repo-contract-parser";
import { describe, expect, it } from "vitest";
import * as apiSchemas from "@/api/schemas";

const commandArgExportNameOverrides = new Map<string, string>([
  ["count_old_unread_articles", "oldUnreadArticlesArgs"],
  ["export_migration_bundle", "exportFeedTagsArgs"],
  ["get_local_mcp_access", "getFeedTagSyncArgs"],
  ["mark_account_starred_read", "markAccountReadArgs"],
  ["mark_old_unread_read", "oldUnreadArticlesArgs"],
  ["plugin:opener|open_url", "openExternalUrlArgs"],
  ["preview_settings_profile_import", "importSettingsProfileArgs"],
  ["save_to_raindrop", "addToReadingListArgs"],
  ["set_local_mcp_organization_access", "setLocalMcpAccessArgs"],
  ["set_local_mcp_read_access", "setLocalMcpAccessArgs"],
  ["trigger_startup_sync", "startupSyncArgs"],
  ["trigger_sync_account", "syncAccountArgs"],
  ["trigger_sync_feed", "syncFeedArgs"],
]);

const toCommandArgExportName = (commandName: string): string => {
  const override = commandArgExportNameOverrides.get(commandName);
  if (override) {
    return override;
  }

  const camelName = commandName.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());
  return `${camelName}Args`;
};

const publicCommandArgSchemaExports = [
  ...new Set(Object.keys(apiSchemas.commandArgsSchemas).map(toCommandArgExportName)),
];

function readSource(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function readDirectoryFileStems(path: string) {
  return readdirSync(join(process.cwd(), path))
    .filter((fileName) => fileName.endsWith(".ts"))
    .map((fileName) => fileName.replace(/\.ts$/, ""))
    .filter((fileName) => fileName !== "index")
    .toSorted();
}

function extractSchemaBarrelExportTargets(source: string) {
  return [...source.matchAll(/from "\.\/([^"]+)";/g)]
    .map((match) => match[1])
    .filter(Boolean)
    .toSorted();
}

describe("schema barrel public API", () => {
  it("keeps command argument schemas public through the schema barrel", () => {
    const barrelExportNames = new Set(Object.keys(apiSchemas));

    expect(publicCommandArgSchemaExports.filter((exportName) => !barrelExportNames.has(exportName))).toEqual([]);
  });

  it("keeps every API schema file either barrel-exported or intentionally internal", () => {
    const schemaFileStems = readDirectoryFileStems("src/api/schemas").filter((stem) => stem !== "validation");
    const schemaBarrelExportTargets = extractSchemaBarrelExportTargets(readSource("src/api/schemas/index.ts"));

    expectSortedKeysForTarget("src/api/schemas barrel export targets", schemaBarrelExportTargets, schemaFileStems);
  });
});
