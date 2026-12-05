import { loadDevRuntimeOptions, readDevWebUrl } from "@/dev/intent";
import { DEV_SCENARIO_ID } from "@/dev/scenario-ids";
import {
  OPEN_WEB_PREVIEW_URL_SCENARIO_REPLAY_DELAY_MS,
  OPEN_WEB_PREVIEW_URL_SCENARIO_REPLAY_LATE_DELAY_MS,
} from "@/dev/scenarios/constants";
import { findRankedLandingFeedSelection, selectFeedArticle } from "@/dev/scenarios/feed-scenarios";
import { createDevScenarioSeedDraft, isCurrentDevScenarioRun, stageAccounts } from "@/dev/scenarios/seed-draft";
import type { DevScenarioContext } from "@/dev/scenarios/types";
import { useUiStore } from "@/stores/ui-store";
import { applyDevWindowSize } from "./dev-window-size";

const OPEN_WEB_PREVIEW_URL_REPLAY_DELAYS_MS = [
  OPEN_WEB_PREVIEW_URL_SCENARIO_REPLAY_DELAY_MS,
  OPEN_WEB_PREVIEW_URL_SCENARIO_REPLAY_LATE_DELAY_MS,
] as const;
const OPEN_FEED_WEB_PREVIEW_REPLAY_DELAYS_MS = [250, 750, 1500, 3000, 5000] as const;

let openWebPreviewUrlReplayGeneration = 0;
let openWebPreviewUrlReplayTimerIds: number[] = [];

export function cancelOpenWebPreviewUrlScenarioReplay(): void {
  openWebPreviewUrlReplayGeneration += 1;
  for (const timerId of openWebPreviewUrlReplayTimerIds) {
    window.clearTimeout(timerId);
  }
  openWebPreviewUrlReplayTimerIds = [];
}

function beginOpenWebPreviewUrlScenarioReplay(): number {
  cancelOpenWebPreviewUrlScenarioReplay();
  return openWebPreviewUrlReplayGeneration;
}

function isCurrentOpenWebPreviewUrlScenarioReplay(generation: number): boolean {
  return generation === openWebPreviewUrlReplayGeneration;
}

export async function runOpenWebPreviewUrlScenario(ctx: DevScenarioContext): Promise<void> {
  await loadDevRuntimeOptions();
  const webUrl = readDevWebUrl();
  if (!webUrl) {
    ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openWebPreviewUrl}" requires VITE_DEV_WEB_URL.`);
    return;
  }

  const replayGeneration = beginOpenWebPreviewUrlScenarioReplay();
  const isCurrentReplay = () => isCurrentOpenWebPreviewUrlScenarioReplay(replayGeneration);

  await applyDevWindowSize(ctx.ui.showToast, isCurrentReplay);
  if (!isCurrentReplay()) {
    return;
  }

  const applyPreviewState = () => {
    if (!isCurrentReplay()) {
      return;
    }

    void applyDevWindowSize(ctx.ui.showToast, isCurrentReplay).then(() => {
      if (isCurrentReplay()) {
        ctx.ui.openBrowser(webUrl);
      }
    });
  };

  applyPreviewState();
  openWebPreviewUrlReplayTimerIds = OPEN_WEB_PREVIEW_URL_REPLAY_DELAYS_MS.map((delayMs) =>
    window.setTimeout(applyPreviewState, delayMs),
  );
}

export async function runOpenFeedFirstArticleWebPreviewScenario(ctx: DevScenarioContext): Promise<void> {
  try {
    const seedDraft = createDevScenarioSeedDraft();
    const accounts = await stageAccounts(ctx, seedDraft);
    if (!accounts) {
      return;
    }
    if (accounts.length === 0) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticleWebPreview}" could not find any accounts.`);
      return;
    }

    const selection = await findRankedLandingFeedSelection(ctx, seedDraft, accounts);
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    if (!selection) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticleWebPreview}" could not find any articles.`);
      return;
    }

    selectFeedArticle(ctx, seedDraft, selection.account.id, selection.feed.id, selection.article.id, "on", "on");
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    const replayGeneration = beginOpenWebPreviewUrlScenarioReplay();
    const isCurrentReplay = () =>
      isCurrentOpenWebPreviewUrlScenarioReplay(replayGeneration) && isCurrentDevScenarioRun(ctx);
    const applyPreviewState = () => {
      if (isCurrentReplay()) {
        useUiStore.setState({
          accountPaneOpen: false,
          contentMode: "browser",
          browserUrl: selection.article.url,
          browserNavigationState: { canGoBack: false, canGoForward: false },
          focusedPane: "content",
          webPreviewSessionMode: "forced-on",
          browserCloseInFlight: false,
          pendingBrowserCloseAction: null,
          pendingBrowserCloseActionQueue: [],
        });
      }
    };

    applyPreviewState();
    openWebPreviewUrlReplayTimerIds = OPEN_FEED_WEB_PREVIEW_REPLAY_DELAYS_MS.map((delayMs) =>
      window.setTimeout(applyPreviewState, delayMs),
    );
  } catch (error) {
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    console.error(`Failed to run dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticleWebPreview}":`, error);
    ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticleWebPreview}" failed to open a web preview.`);
  }
}
