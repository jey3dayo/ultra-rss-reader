import type { AccountDto, ArticleDto, TagDto } from "@/api/tauri-commands";
import { DEV_SCENARIO_ID } from "@/dev/scenario-ids";
import {
  commitDevScenarioSeedDraft,
  createDevScenarioSeedDraft,
  type DevScenarioSeedDraft,
  isCurrentDevScenarioRun,
  stageAccounts,
  stageDevScenarioQueryData,
} from "@/dev/scenarios/seed-draft";
import type { DevScenarioContext } from "@/dev/scenarios/types";
import { tagQueryKeys } from "@/hooks/use-tags";

type TagScenarioSelection = {
  account: AccountDto;
  tag: TagDto;
  counts: Record<string, number>;
  articles: ArticleDto[];
};

function resolvePreferredScenarioAccount(
  accounts: readonly AccountDto[],
  selectedAccountId: string | null,
): { account: AccountDto; shouldSelectAccount: boolean } | null {
  if (accounts.length === 0) {
    return null;
  }

  const selectedAccount = selectedAccountId ? accounts.find((account) => account.id === selectedAccountId) : null;
  if (selectedAccount) {
    return { account: selectedAccount, shouldSelectAccount: false };
  }

  return { account: accounts[0], shouldSelectAccount: true };
}

async function findTagScenarioSelection(
  ctx: DevScenarioContext,
  draft: DevScenarioSeedDraft,
  account: AccountDto,
): Promise<TagScenarioSelection | null> {
  const tags = await Promise.resolve(ctx.actions.listTags());
  if (!isCurrentDevScenarioRun(ctx)) {
    return null;
  }
  stageDevScenarioQueryData(draft, tagQueryKeys.tags.root, tags);
  if (tags.length === 0) {
    return null;
  }

  const counts = await Promise.resolve(ctx.actions.getTagArticleCounts(account.id));
  if (!isCurrentDevScenarioRun(ctx)) {
    return null;
  }
  stageDevScenarioQueryData(draft, tagQueryKeys.tagArticleCounts.byAccount(account.id), counts);

  const prioritizedTags = [
    ...tags.filter((tag) => (counts[tag.id] ?? 0) > 0),
    ...tags.filter((tag) => (counts[tag.id] ?? 0) <= 0),
  ];

  // Preserve tag priority because the first tag with articles becomes the opened view.
  for (const tag of prioritizedTags) {
    const articles = await Promise.resolve(ctx.actions.listArticlesByTag(tag.id, undefined, undefined, account.id));
    if (!isCurrentDevScenarioRun(ctx)) {
      return null;
    }
    stageDevScenarioQueryData(draft, tagQueryKeys.articlesByTag.byTagAndAccount(tag.id, account.id, "all"), articles);
    if (articles.length > 0) {
      return {
        account,
        tag,
        counts,
        articles,
      };
    }
  }

  return null;
}

export async function runOpenTagViewScenario(ctx: DevScenarioContext): Promise<void> {
  try {
    const seedDraft = createDevScenarioSeedDraft();
    const accounts = await stageAccounts(ctx, seedDraft);
    if (!accounts) {
      return;
    }
    if (accounts.length === 0) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openTagView}" could not find any accounts.`);
      return;
    }

    const accountSelection = resolvePreferredScenarioAccount(accounts, ctx.ui.selectedAccountId);
    if (!accountSelection) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openTagView}" could not find any accounts.`);
      return;
    }

    const selection = await findTagScenarioSelection(ctx, seedDraft, accountSelection.account);
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    if (!selection) {
      ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openTagView}" could not find any articles.`);
      return;
    }

    commitDevScenarioSeedDraft(ctx, seedDraft);
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    if (accountSelection.shouldSelectAccount) {
      ctx.ui.selectAccount(selection.account.id);
    }

    ctx.ui.selectTag(selection.tag.id);
    ctx.ui.setViewMode("all");
  } catch (error) {
    if (!isCurrentDevScenarioRun(ctx)) {
      return;
    }
    console.error(`Failed to run dev scenario "${DEV_SCENARIO_ID.openTagView}":`, error);
    ctx.ui.showToast(`Dev scenario "${DEV_SCENARIO_ID.openTagView}" failed to open the tag view.`);
  }
}
