import type { AccountSyncStatusDto } from "@/api/tauri-commands";
import {
  failDevMockLocalFeedOnce,
  readDevMockLocalFeedSyncStatus,
  setDevMockAccountSyncStatusOverride,
} from "@/dev/mock-state";
import { DEV_SCENARIO_ID } from "@/dev/scenario-ids";
import {
  commitDevScenarioSeedDraft,
  createDevScenarioSeedDraft,
  isCurrentDevScenarioRun,
  stageAccounts,
  stageDevScenarioQueryData,
} from "@/dev/scenarios/seed-draft";
import type { DevScenarioContext } from "@/dev/scenarios/types";
import { useUpdaterPendingStore } from "@/hooks/updater/updater-pending-store";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import { localFeedSyncStatusesQueryKey } from "@/hooks/use-local-feed-sync-statuses";

export async function runShowFeedSyncFailureScenario(ctx: DevScenarioContext): Promise<void> {
  try {
    const seedDraft = createDevScenarioSeedDraft();
    const accounts = await stageAccounts(ctx, seedDraft);
    if (!accounts) {
      return;
    }
    const localAccount = accounts.find((account) => account.kind.toLowerCase() === "local");
    if (!localAccount) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.showFeedSyncFailure}" could not find a local account.`);
      return;
    }

    const feeds = await Promise.resolve(ctx.actions.listFeeds(localAccount.id));
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    const feed = feeds[0];
    if (!feed) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.showFeedSyncFailure}" could not find any feeds.`);
      return;
    }

    failDevMockLocalFeedOnce(feed.id, new Date().toISOString());
    stageDevScenarioQueryData(
      seedDraft,
      localFeedSyncStatusesQueryKey(localAccount.id),
      feeds.map((item) => readDevMockLocalFeedSyncStatus(item.id)),
    );
    commitDevScenarioSeedDraft(ctx, seedDraft);
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    ctx.ui.openSubscriptionsIndex();
    ctx.ui.selectAccount(localAccount.id);
    ctx.ui.selectFeed(feed.id);
  } catch (error) {
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    console.error(`Failed to run dev scenario "${DEV_SCENARIO_ID.showFeedSyncFailure}":`, error);
    ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.showFeedSyncFailure}" failed to show the feed sync failure.`);
  }
}

async function runShowAccountSyncStatusScenario(
  ctx: DevScenarioContext,
  scenarioId: string,
  status: AccountSyncStatusDto,
  options?: { openAccountSettings?: boolean },
): Promise<void> {
  try {
    const seedDraft = createDevScenarioSeedDraft();
    const accounts = await stageAccounts(ctx, seedDraft);
    if (!accounts) {
      return;
    }
    const remoteAccount = accounts.find((account) => account.kind.toLowerCase() !== "local");
    if (!remoteAccount) {
      ctx.ui.showToast(`Dev scenario "${scenarioId}" could not find a remote account.`);
      return;
    }

    setDevMockAccountSyncStatusOverride(remoteAccount.id, status);
    stageDevScenarioQueryData(seedDraft, accountSyncStatusQueryKey(remoteAccount.id), status);
    commitDevScenarioSeedDraft(ctx, seedDraft);
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    ctx.ui.selectAccount(remoteAccount.id);
    if (options?.openAccountSettings) {
      ctx.ui.openSettingsAccount(remoteAccount.id);
    }
  } catch (error) {
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    console.error(`Failed to run dev scenario "${scenarioId}":`, error);
    ctx.ui.showToast(`Dev scenario "${scenarioId}" failed to show the account sync status.`);
  }
}

export async function runShowAccountSyncFailureScenario(ctx: DevScenarioContext): Promise<void> {
  const now = Date.now();
  await runShowAccountSyncStatusScenario(ctx, DEV_SCENARIO_ID.showAccountSyncFailure, {
    last_success_at: new Date(now - 60 * 60 * 1000).toISOString(),
    last_error: "Network request failed",
    error_count: 3,
    next_retry_at: new Date(now + 5 * 60 * 1000).toISOString(),
    waiting_for_credential_access: false,
  });
}

export async function runShowAccountCredentialWaitScenario(ctx: DevScenarioContext): Promise<void> {
  const now = Date.now();
  await runShowAccountSyncStatusScenario(
    ctx,
    DEV_SCENARIO_ID.showAccountCredentialWait,
    {
      last_success_at: new Date(now - 60 * 60 * 1000).toISOString(),
      last_error: null,
      error_count: 0,
      next_retry_at: null,
      waiting_for_credential_access: true,
    },
    { openAccountSettings: true },
  );
}

export function runShowUpdaterReadyScenario(): void {
  useUpdaterPendingStore.setState({
    pending: { status: "waiting", kind: "restart", version: "99.0.0", requestId: 1 },
  });
}

export function runShowUpdaterFailedScenario(): void {
  useUpdaterPendingStore.setState({
    pending: { status: "failed", kind: "download", version: "99.0.0", reason: "Network request failed", requestId: 1 },
  });
}
