import { afterEach, beforeEach, expect, it } from "vitest";
import {
  createMockFolder,
  listMockFolders,
  reorderMockFoldersManually,
  resetMockFolderOrder,
} from "@/dev/mock-account-feed-commands";
import { mockAccounts } from "@/dev/mock-data";
import { resetDevMockDataState } from "@/dev/mock-state";

beforeEach(resetDevMockDataState);
afterEach(resetDevMockDataState);

it("reorders and resets only the selected account's mock folders", () => {
  const accountId = "acc-freshrss";
  const otherAccountId = "acc-local";
  createMockFolder({ accountId: otherAccountId, name: "Local" });
  const otherFolders = listMockFolders({ accountId: otherAccountId });
  const originalFolders = listMockFolders({ accountId });
  const originalIds = originalFolders.map(({ id }) => id);

  const manualFolders = reorderMockFoldersManually({ accountId, orderedFolderIds: originalIds.toReversed() });
  expect(manualFolders.map(({ id }) => id)).toEqual(originalIds.toReversed());
  expect(mockAccounts.find(({ id }) => id === accountId)?.folder_order_mode).toBe("manual");

  for (const folder of manualFolders) {
    folder.name = "Changed locally";
  }

  expect(resetMockFolderOrder({ accountId, orderedFolderIds: originalIds })).toEqual(originalFolders);
  expect(mockAccounts.find(({ id }) => id === accountId)?.folder_order_mode).toBe("name");
  expect(listMockFolders({ accountId: otherAccountId })).toEqual(otherFolders);
});
