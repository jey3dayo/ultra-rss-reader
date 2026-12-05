import type { QueryKey } from "@tanstack/react-query";
import type { AccountDto } from "@/api/tauri-commands";
import type { DevScenarioContext } from "@/dev/scenarios/types";

type DevScenarioSeedEntry = {
  key: QueryKey;
  data: unknown;
};

export type DevScenarioSeedDraft = {
  entries: DevScenarioSeedEntry[];
};

export function isCurrentDevScenarioRun(ctx: DevScenarioContext): boolean {
  return ctx.isCurrentRun?.() ?? true;
}

export function createDevScenarioSeedDraft(): DevScenarioSeedDraft {
  return {
    entries: [],
  };
}

export function stageDevScenarioQueryData(draft: DevScenarioSeedDraft, key: QueryKey, data: unknown): void {
  const existingEntryIndex = draft.entries.findIndex((entry) => JSON.stringify(entry.key) === JSON.stringify(key));
  if (existingEntryIndex >= 0) {
    draft.entries[existingEntryIndex] = { key, data };
    return;
  }

  draft.entries.push({ key, data });
}

export function commitDevScenarioSeedDraft(ctx: DevScenarioContext, draft: DevScenarioSeedDraft): void {
  if (!isCurrentDevScenarioRun(ctx)) {
    return;
  }

  for (const entry of draft.entries) {
    ctx.queryClient.setQueryData(entry.key, entry.data);
  }
}

export async function stageAccounts(
  ctx: DevScenarioContext,
  draft: DevScenarioSeedDraft,
): Promise<AccountDto[] | null> {
  const accounts = await Promise.resolve(ctx.actions.listAccounts());
  if (!isCurrentDevScenarioRun(ctx)) {
    return null;
  }
  stageDevScenarioQueryData(draft, ["accounts"], accounts);
  return accounts;
}
