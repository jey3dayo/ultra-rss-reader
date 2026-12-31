import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts, requireSampleFeed } from "@tests/helpers/api-fixtures";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import type { SyncResultDto } from "@/api/schemas";
import { SubscriptionsIndexPage } from "@/components/subscriptions-index/subscriptions-index-page";
import { __resetFeedRetryStateForTests } from "@/hooks/use-local-feed-sync-statuses";
import i18n from "@/lib/i18n";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";

const feed = { ...requireSampleFeed("feed-1"), title: "Retry Test Feed" };
const incomplete = "再取得が完了しませんでした。結果を確認してください。";
const reconnect = "FreshRSS の認証情報を確認できませんでした。アカウント設定で認証情報を確認して再接続してください。";

async function retryFeed(
  accountKind: "Local" | "FreshRss",
  failure: Pick<SyncResultDto["failed"][number], "message" | "reason">,
) {
  const user = userEvent.setup();
  setupTauriMocks((cmd) => {
    switch (cmd) {
      case "list_accounts":
        return createSampleAccounts().map((account) =>
          account.id === feed.account_id ? { ...account, kind: accountKind } : account,
        );
      case "list_feeds":
        return [feed];
      case "get_local_feed_sync_statuses":
        return [
          {
            feed_id: feed.id,
            last_attempt_at: "2026-04-04T12:00:00Z",
            last_success_at: null,
            error_kind: "network",
            error_count: 1,
            diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
          },
        ];
      case "trigger_sync_feed":
        return {
          synced: true,
          total: 1,
          succeeded: 0,
          failed: [{ account_id: feed.account_id, account_name: accountKind, action_owner: "credential", ...failure }],
          warnings: [],
        };
      default:
        return undefined;
    }
  });

  render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
  await user.click(await screen.findByRole("button", { name: /Retry Test Feed/ }));
  const detailPane = screen.getByTestId("subscriptions-detail-pane");
  const label = accountKind === "FreshRss" ? i18n.t("subscriptions:detail_feed_reload_freshrss") : "再取得";
  await user.click(await within(detailPane).findByRole("button", { name: label }));
  return within(detailPane).findByTestId("subscriptions-fetch-error-retry-outcome");
}

describe("SubscriptionsIndexPage feed retry feedback", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
    __resetFeedRetryStateForTests();
    useSubscriptionReviewStore.setState({ kept: new Map() });
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: feed.account_id,
      subscriptionsWorkspace: { kind: "index", accountId: feed.account_id },
    });
  });

  it.each([401, 403])("uses generic retry feedback for Local RSS HTTP %i", async (status) => {
    expect(await retryFeed("Local", { message: `Auth error: HTTP ${status}` })).toHaveTextContent(incomplete);
  });

  it.each([
    ["Keychain access is denied", "Keychain error: access denied"],
    ["ClientLogin returns an HTML maintenance page", "Auth error: The API returned an HTML page."],
    ["a gateway returns an unconfirmed 401", "Auth error: HTTP 401 Unauthorized"],
  ])("uses generic FreshRSS retry feedback when %s", async (_case, message) => {
    expect(await retryFeed("FreshRss", { message })).toHaveTextContent(incomplete);
  });

  it("keeps generic feedback for Local RSS even if the result carries a rejection reason", async () => {
    expect(
      await retryFeed("Local", { message: "Auth error: HTTP 401", reason: "credentials_rejected" }),
    ).toHaveTextContent(incomplete);
  });

  it("asks users to check credentials and reconnect when FreshRSS rejects their credentials", async () => {
    const outcome = await retryFeed("FreshRss", {
      message: "Auth error: HTTP 401 Unauthorized",
      reason: "credentials_rejected",
    });

    expect(outcome).toHaveTextContent(reconnect);
    expect(outcome).toHaveAttribute("role", "alert");
  });
});
