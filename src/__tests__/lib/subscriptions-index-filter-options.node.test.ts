import { requireSampleFeed } from "@tests/helpers/reader-fixtures";
import { describe, expect, it } from "vite-plus/test";
import {
  buildSubscriptionsFilterBarModel,
  resolveSubscriptionsFetchStatuses,
} from "@/components/subscriptions-index/hooks/subscriptions-index-filter-options";
import type { QueryLoadState } from "@/components/subscriptions-index/hooks/subscriptions-index-load-state";
import type { SubscriptionListRow, SubscriptionSummaryFilterKey } from "@/lib/subscriptions/subscriptions-index.types";

const ready: QueryLoadState = { pending: false, error: false, hasData: true, fetching: false, retry: () => {} };
const labels = { group: "g", all: "all", stale: "stale", frequent: "freq", frequentCriteria: "c", fetchErrors: "err" };

function buildModel(overrides: {
  rows?: SubscriptionListRow[];
  activeSummaryFilter?: SubscriptionSummaryFilterKey;
  summaries?: QueryLoadState;
  fetchStatuses?: { applicable: boolean; hasData: boolean; pending: boolean; error: boolean };
}) {
  return buildSubscriptionsFilterBarModel({
    rows: overrides.rows ?? [],
    keptFeedIds: new Set(),
    activeSummaryFilter: overrides.activeSummaryFilter ?? "all",
    accountSelected: true,
    feeds: ready,
    summaries: overrides.summaries ?? ready,
    fetchStatuses: overrides.fetchStatuses ?? { applicable: true, hasData: true, pending: false, error: false },
    labels,
  });
}

describe("buildSubscriptionsFilterBarModel", () => {
  it("hides the fetch errors filter at zero unless it is selected, and omits counts that are not ready", () => {
    expect(buildModel({}).options.map((option) => option.filterKey)).toEqual(["all", "stale", "frequent"]);
    expect(buildModel({ activeSummaryFilter: "fetch_errors" }).options.map((option) => option.filterKey)).toEqual([
      "all",
      "stale",
      "frequent",
      "fetch_errors",
    ]);

    const unreadySummaries = buildModel({ summaries: { ...ready, pending: true } }).options;
    expect(unreadySummaries.map((option) => option.count)).toEqual([0, null, null]);

    const unreadyStatuses = buildModel({
      activeSummaryFilter: "fetch_errors",
      fetchStatuses: { applicable: true, hasData: true, pending: false, error: true },
    }).options;
    expect(unreadyStatuses.at(-1)?.count).toBeNull();
  });

  it("shows unselected fetch errors with a positive count and describes the active frequent filter", () => {
    const row: SubscriptionListRow = {
      feed: requireSampleFeed("feed-1"),
      folderId: null,
      folderName: null,
      latestArticleAt: null,
      latestArticleDays: null,
      inactiveDays: null,
      recentArticleCount: 0,
      status: { labelKey: "normal" },
      reasonTooltipKey: "remote_fetch_error",
      remoteFetchFailure: { lastSuccessAt: "2026-11-10T00:00:00Z" },
    };
    const model = buildModel({ rows: [row], activeSummaryFilter: "frequent" });

    expect(model.options.find((option) => option.filterKey === "fetch_errors")).toMatchObject({
      count: 1,
      isActive: false,
    });
    expect(model.activeDescription).toBe(labels.frequentCriteria);
  });

  it("shows numeric stale and frequent counts once the derived queries are ready", () => {
    expect(buildModel({}).options.map((option) => option.count)).toEqual([0, 0, 0]);
  });

  it("nulls the fetch error count when any single readiness condition fails", () => {
    const fetchErrorCount = (overrides: Parameters<typeof buildModel>[0]) =>
      buildModel({ activeSummaryFilter: "fetch_errors", ...overrides }).options.at(-1)?.count;

    expect(fetchErrorCount({})).toBe(0);
    expect(
      fetchErrorCount({ fetchStatuses: { applicable: false, hasData: true, pending: false, error: false } }),
    ).toBeNull();
    expect(
      fetchErrorCount({ fetchStatuses: { applicable: true, hasData: false, pending: false, error: false } }),
    ).toBeNull();
    expect(
      fetchErrorCount({ fetchStatuses: { applicable: true, hasData: true, pending: true, error: false } }),
    ).toBeNull();
    expect(
      fetchErrorCount({ fetchStatuses: { applicable: true, hasData: true, pending: false, error: true } }),
    ).toBeNull();
  });

  it("nulls the fetch error count while the feeds query is pending or in error", () => {
    const fetchErrorCount = (feeds: QueryLoadState) =>
      buildSubscriptionsFilterBarModel({
        rows: [],
        keptFeedIds: new Set(),
        activeSummaryFilter: "fetch_errors",
        accountSelected: true,
        feeds,
        summaries: ready,
        fetchStatuses: { applicable: true, hasData: true, pending: false, error: false },
        labels,
      }).options.at(-1)?.count;

    expect(fetchErrorCount({ ...ready, pending: true })).toBeNull();
    expect(fetchErrorCount({ ...ready, error: true })).toBeNull();
  });
});

describe("resolveSubscriptionsFetchStatuses", () => {
  const allTrue = { hasData: true, pending: true, error: true };
  const allFalse = { hasData: false, pending: false, error: false };

  it("reads every flag from the local source for a local account and ignores the remote source", () => {
    expect(
      resolveSubscriptionsFetchStatuses({
        isLocalAccount: true,
        local: allFalse,
        isFreshRssAccount: false,
        remote: allTrue,
      }),
    ).toEqual({ applicable: true, hasData: false, pending: false, error: false });
    expect(
      resolveSubscriptionsFetchStatuses({
        isLocalAccount: true,
        local: allTrue,
        isFreshRssAccount: false,
        remote: allFalse,
      }),
    ).toEqual({ applicable: true, hasData: true, pending: true, error: true });
  });

  it("reads every flag from the remote source for a FreshRSS account and ignores the local source", () => {
    expect(
      resolveSubscriptionsFetchStatuses({
        isLocalAccount: false,
        local: allTrue,
        isFreshRssAccount: true,
        remote: allFalse,
      }),
    ).toEqual({ applicable: true, hasData: false, pending: false, error: false });
    expect(
      resolveSubscriptionsFetchStatuses({
        isLocalAccount: false,
        local: allFalse,
        isFreshRssAccount: true,
        remote: allTrue,
      }),
    ).toEqual({ applicable: true, hasData: true, pending: true, error: true });
  });

  it("is not applicable and reports no flags when neither source applies", () => {
    expect(
      resolveSubscriptionsFetchStatuses({
        isLocalAccount: false,
        local: allTrue,
        isFreshRssAccount: false,
        remote: allTrue,
      }),
    ).toEqual({ applicable: false, hasData: false, pending: false, error: false });
  });
});
