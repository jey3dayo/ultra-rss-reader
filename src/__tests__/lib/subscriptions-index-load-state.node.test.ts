import { describe, expect, it } from "vite-plus/test";
import {
  areQueriesReady,
  isQueryUnavailable,
  type QueryLoadState,
  resolveListLoadState,
  resolveListPaneDisplay,
} from "@/components/subscriptions-index/hooks/subscriptions-index-load-state";

function query(overrides: Partial<QueryLoadState>): QueryLoadState {
  return { pending: false, error: false, hasData: false, fetching: false, retry: () => {}, ...overrides };
}

describe("isQueryUnavailable", () => {
  it("is unavailable only when the query errored and has no data", () => {
    expect(isQueryUnavailable(query({ error: true, hasData: false }))).toBe(true);
    expect(isQueryUnavailable(query({ error: true, hasData: true }))).toBe(false);
    expect(isQueryUnavailable(query({ error: false, hasData: false }))).toBe(false);
    expect(isQueryUnavailable(query({ error: false, hasData: true }))).toBe(false);
  });
});

describe("areQueriesReady", () => {
  it("tolerates pending queries until an account is selected", () => {
    const pending = query({ pending: true, hasData: false });
    expect(areQueriesReady(false, [pending])).toBe(true);
    expect(areQueriesReady(true, [pending])).toBe(false);
  });

  it("is not ready while any query is unavailable, even with no account selected", () => {
    expect(areQueriesReady(false, [query({ error: true, hasData: false })])).toBe(false);
    expect(areQueriesReady(true, [query({ hasData: true }), query({ error: true, hasData: false })])).toBe(false);
    expect(areQueriesReady(true, [query({ hasData: true })])).toBe(true);
  });
});

describe("resolveListLoadState", () => {
  const labels = { loading: "Loading", failure: "Failed", retry: "Retry" };

  it("prioritizes feed errors over pending rows and preserves cached data and retry state", () => {
    const feeds = query({ error: true, hasData: true, fetching: true });
    expect(resolveListLoadState({ accountSelected: true, rowsPending: true, feeds, labels })).toEqual({
      status: "error",
      failure: { message: labels.failure, retryLabel: labels.retry, retrying: true, onRetry: feeds.retry },
      hasData: true,
    });
  });

  it.each([
    [true, true, "loading"],
    [false, true, "ready"],
    [true, false, "ready"],
    [false, false, "ready"],
  ] as const)("with accountSelected=%s and rowsPending=%s returns %s", (accountSelected, rowsPending, status) => {
    expect(resolveListLoadState({ accountSelected, rowsPending, feeds: query({}), labels }).status).toBe(status);
  });
});

describe("resolveListPaneDisplay", () => {
  it("hides the kept banner and the empty state while loading", () => {
    const display = resolveListPaneDisplay({ status: "loading", label: "loading" }, false);
    expect(display.showKeptBanner).toBe(false);
    expect(display.showEmptyState).toBe(false);
    expect(display.showRows).toBe(false);
  });

  it("hides the kept banner when the list failed without data", () => {
    const display = resolveListPaneDisplay(
      {
        status: "error",
        failure: { message: "failed", retryLabel: "retry", retrying: false, onRetry: () => {} },
        hasData: false,
      },
      false,
    );
    expect(display.listUnavailable).toBe(true);
    expect(display.showKeptBanner).toBe(false);
    expect(display.showEmptyState).toBe(false);
  });

  it("shows the kept banner when the list failed but still has data", () => {
    const display = resolveListPaneDisplay(
      {
        status: "error",
        failure: { message: "failed", retryLabel: "retry", retrying: false, onRetry: () => {} },
        hasData: true,
      },
      true,
    );
    expect(display.listUnavailable).toBe(false);
    expect(display.showKeptBanner).toBe(true);
    expect(display.showRows).toBe(true);
  });
});
