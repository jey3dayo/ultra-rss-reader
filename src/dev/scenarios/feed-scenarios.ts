import type { AccountDto, ArticleDto, FeedDto } from "@/api/tauri-commands";
import { DEV_SCENARIO_ID } from "@/dev/scenario-ids";
import {
  DEV_FEED_DISPLAY_MODE_SCORE,
  DEV_FEED_HINT_SCORE_STEP,
  DEV_FEED_MAX_UNREAD_SCORE,
  SHOWCASE_ARTICLE_ID,
} from "@/dev/scenarios/constants";
import {
  commitDevScenarioSeedDraft,
  createDevScenarioSeedDraft,
  type DevScenarioSeedDraft,
  isCurrentDevScenarioRun,
  stageAccounts,
  stageDevScenarioQueryData,
} from "@/dev/scenarios/seed-draft";
import type { DevScenarioContext } from "@/dev/scenarios/types";
import { resolveFeedLandingArticle } from "@/lib/feed/feed-landing";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";

type LandingFeedSelection = {
  account: AccountDto;
  feed: FeedDto;
  articles: ArticleDto[];
  article: ArticleDto;
};

const DEFAULT_DEV_FEED_HINTS = ["マガポケ", "ジャンプ+", "comic", "manga", "少年ジャンプ", "ゴリミー"];

export async function findRankedLandingFeedSelection(
  ctx: DevScenarioContext,
  draft: DevScenarioSeedDraft,
  accounts: readonly AccountDto[],
): Promise<LandingFeedSelection | null> {
  // Preserve first-match selection order and the matching query-cache writes.
  for (const account of accounts) {
    const feeds = await Promise.resolve(ctx.actions.listFeeds(account.id));
    if (!isCurrentDevScenarioRun(ctx)) {
      return null;
    }
    stageDevScenarioQueryData(draft, queryKeys.feeds.byAccount(account.id), feeds);

    for (const candidateFeed of rankPreferredDevFeeds(feeds)) {
      const candidateArticles = await Promise.resolve(ctx.actions.listArticles(candidateFeed.id));
      if (!isCurrentDevScenarioRun(ctx)) {
        return null;
      }
      stageDevScenarioQueryData(draft, queryKeys.articles.byFeed(candidateFeed.id, "all"), candidateArticles);
      if (candidateArticles.length === 0) {
        continue;
      }

      const article = pickFeedLandingArticle(candidateArticles);
      if (!article) {
        continue;
      }

      return {
        account,
        feed: candidateFeed,
        articles: candidateArticles,
        article,
      };
    }
  }

  return null;
}

function updateFeedDisplayModes(
  draft: DevScenarioSeedDraft,
  accountId: string,
  feedId: string,
  readerMode: FeedDto["reader_mode"],
  webPreviewMode: FeedDto["web_preview_mode"],
): void {
  const feedsKey = queryKeys.feeds.byAccount(accountId);
  const feedsEntry = draft.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(feedsKey));
  if (!feedsEntry || !Array.isArray(feedsEntry.data)) {
    return;
  }

  stageDevScenarioQueryData(
    draft,
    feedsKey,
    feedsEntry.data.map((feed: FeedDto) =>
      feed.id === feedId
        ? {
            ...feed,
            reader_mode: readerMode,
            web_preview_mode: webPreviewMode,
          }
        : feed,
    ),
  );
}

export function selectFeedArticle(
  ctx: DevScenarioContext,
  draft: DevScenarioSeedDraft,
  accountId: string,
  feedId: string,
  articleId: string,
  readerMode: FeedDto["reader_mode"],
  webPreviewMode: FeedDto["web_preview_mode"],
): void {
  updateFeedDisplayModes(draft, accountId, feedId, readerMode, webPreviewMode);
  commitDevScenarioSeedDraft(ctx, draft);
  if (!isCurrentDevScenarioRun(ctx)) {
    return;
  }
  ctx.ui.selectAccount(accountId);
  ctx.ui.selectFeed(feedId);
  ctx.ui.setViewMode("all");
  ctx.ui.selectArticle(articleId);
}

function getSortUnreadPreference(): string {
  return resolvePreferenceValue(usePreferencesStore.getState().prefs, "reading_sort");
}

function pickFeedLandingArticle(articles: ArticleDto[]): ArticleDto | null {
  return resolveFeedLandingArticle({
    articles,
    sortUnread: getSortUnreadPreference(),
  });
}

export async function runOpenFeedFirstArticleScenario(ctx: DevScenarioContext): Promise<void> {
  try {
    const seedDraft = createDevScenarioSeedDraft();
    const accounts = await stageAccounts(ctx, seedDraft);
    if (!accounts) {
      return;
    }
    if (accounts.length === 0) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticle}" could not find any accounts.`);
      return;
    }

    const selection = await findRankedLandingFeedSelection(ctx, seedDraft, accounts);
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    if (!selection) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticle}" could not find any articles.`);
      return;
    }

    selectFeedArticle(ctx, seedDraft, selection.account.id, selection.feed.id, selection.article.id, "on", "off");
  } catch (error) {
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    console.error(`Failed to run dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticle}":`, error);
    ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openFeedFirstArticle}" failed to open a feed article.`);
  }
}

export async function runOpenUnreadShowcaseArticleScenario(ctx: DevScenarioContext): Promise<void> {
  const scenarioId = DEV_SCENARIO_ID.openUnreadShowcaseArticle;
  try {
    const accounts = await Promise.resolve(ctx.actions.listAccounts());
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    const account = accounts[0];
    if (!account) {
      ctx.ui.showToast(`Dev scenario "${scenarioId}" could not find any accounts.`);
      return;
    }

    const feeds = await Promise.resolve(ctx.actions.listFeeds(account.id));
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    let found = false;
    for (const feed of feeds) {
      const articles = await Promise.resolve(ctx.actions.listArticles(feed.id));
      if (!isCurrentDevScenarioRun(ctx)) {
        return;
      }
      if (articles.some((article) => article.id === SHOWCASE_ARTICLE_ID)) {
        found = true;
        break;
      }
    }
    if (!found) {
      ctx.ui.showToast(`Dev scenario "${scenarioId}" could not find the showcase article.`);
      return;
    }

    ctx.ui.selectAccount(account.id);
    ctx.ui.selectSmartView("unread");
    // "preview" keeps the article unread so the sidebar badge counts stay fixed while capturing.
    ctx.ui.selectArticle(SHOWCASE_ARTICLE_ID, { engagement: "preview" });
  } catch (error) {
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    console.error(`Failed to run dev scenario "${scenarioId}":`, error);
    ctx.ui.showToast(`Dev scenario "${scenarioId}" failed to open the showcase article.`);
  }
}

function rankPreferredDevFeeds(feeds: FeedDto[]): FeedDto[] {
  return feeds.toSorted((left, right) => scorePreferredDevFeed(right) - scorePreferredDevFeed(left));
}

function scorePreferredDevFeed(feed: FeedDto): number {
  const normalized = [feed.title, feed.url, feed.site_url].filter(Boolean).join(" ").toLowerCase();
  const hintScore = DEFAULT_DEV_FEED_HINTS.reduce((score, hint, index) => {
    return normalized.includes(hint.toLowerCase())
      ? score + (DEFAULT_DEV_FEED_HINTS.length - index) * DEV_FEED_HINT_SCORE_STEP
      : score;
  }, 0);

  const unreadScore = Math.min(feed.unread_count, DEV_FEED_MAX_UNREAD_SCORE);
  const displayModeScore =
    feed.reader_mode === "on" && feed.web_preview_mode === "on" ? DEV_FEED_DISPLAY_MODE_SCORE : 0;
  return displayModeScore + hintScore + unreadScore;
}
