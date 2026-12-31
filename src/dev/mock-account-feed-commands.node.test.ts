import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { mockAccounts } from "@/dev/mock-data";
import { resetDevMockDataState } from "@/dev/mock-state";
import {
  createMockFolder,
  getMockFeedSiteDomainApproval,
  listMockFolders,
  reorderMockFoldersManually,
  resetMockFolderOrder,
  setMockFeedSiteDomainApproval,
} from "./mock-account-feed-commands";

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

it("rejects approving a site domain candidate that no longer matches the feed", () => {
  const feedId = "feed-automaton";
  expect(getMockFeedSiteDomainApproval({ feedId }).candidate_domain).toBe("automaton-media.com");

  expect(() => setMockFeedSiteDomainApproval({ feedId, approved: true, candidateDomain: "old.example.com" })).toThrow();
  expect(getMockFeedSiteDomainApproval({ feedId }).published).toBe(false);

  expect(
    setMockFeedSiteDomainApproval({ feedId, approved: true, candidateDomain: "automaton-media.com" }).published,
  ).toBe(true);
  expect(
    setMockFeedSiteDomainApproval({ feedId, approved: false, candidateDomain: "stale.example.com" }).published,
  ).toBe(false);
});
