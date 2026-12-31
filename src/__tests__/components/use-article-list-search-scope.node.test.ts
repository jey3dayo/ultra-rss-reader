import { describe, expect, it } from "vite-plus/test";
import { resolveArticleListSearchScope } from "@/components/reader/hooks/article-list/use-article-list-search";
import { MAX_RETAINED_ARTICLE_IDS } from "@/constants/article";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";

function resolvePlanSearchScope(
  sourcePlan: ReturnType<typeof resolveReaderSourcePlan>,
  retainedArticleIds = new Set<string>(),
  selectedArticleId: string | null = null,
) {
  return resolveArticleListSearchScope({
    sourceKind: sourcePlan.sourceKind,
    feedId: sourcePlan.feedId,
    folderId: sourcePlan.folderId,
    tagId: sourcePlan.tagId,
    sourceFilter: sourcePlan.query?.filter ?? null,
    effectiveViewMode: sourcePlan.effectiveViewMode,
    retainedArticleIds,
    selectedArticleId,
  });
}

describe("resolveArticleListSearchScope", () => {
  it("resolves scoped search modes from the reader source plan and caps retained ids for IPC", () => {
    const starredUnreadPlan = resolveReaderSourcePlan({ type: "smart", kind: "starred" }, "unread", "acc-1");
    expect(resolvePlanSearchScope(starredUnreadPlan)).toEqual({ kind: "account", mode: "unreadStarred" });

    const folderPlan = resolveReaderSourcePlan({ type: "folder", folderId: "folder-1" }, "unread", "acc-1");
    const retainedArticleIds = new Set(
      Array.from({ length: MAX_RETAINED_ARTICLE_IDS + 2 }, (_, index) => `retained-${index}`),
    );
    const folderScope = resolvePlanSearchScope(folderPlan, retainedArticleIds);

    expect(folderScope).toMatchObject({ kind: "folder", id: "folder-1", mode: "unread" });
    expect(folderScope?.retainedArticleIds).toHaveLength(MAX_RETAINED_ARTICLE_IDS);
    expect(folderScope?.retainedArticleIds?.[0]).toBe("retained-2");
    expect(folderScope?.retainedArticleIds?.at(-1)).toBe(`retained-${MAX_RETAINED_ARTICLE_IDS + 1}`);
  });

  it("keeps recent search account-wide with its filter mode and disables invalid source plans", () => {
    const recentPlan = resolveReaderSourcePlan({ type: "smart", kind: "recent" }, "starred", "acc-1");
    expect(resolvePlanSearchScope(recentPlan)).toEqual({ kind: "account", mode: "starred" });

    const invalidPlan = resolveReaderSourcePlan({ type: "feed", feedId: "feed-1" }, "all", null);
    expect(resolvePlanSearchScope(invalidPlan)).toBeNull();
  });
});
