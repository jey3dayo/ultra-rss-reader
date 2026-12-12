import { describe, expect, it, vi } from "vitest";
import {
  buildArticleListBodyEmptyState,
  selectShowListStartChoices,
} from "@/components/reader/hooks/article-list/use-article-list-body-props";
import i18n from "@/lib/i18n";

const t = i18n.getFixedT("en", "reader");

describe("buildArticleListBodyEmptyState", () => {
  it("keeps both start choices in the compact list even with a search term", () => {
    const props = buildArticleListBodyEmptyState({
      t,
      isSearchEmptyState: true,
      setupEmptyState: "no-accounts",
      trimmedDebouncedQuery: "rss",
      handleCloseSearch: vi.fn(),
      showStartChoices: selectShowListStartChoices({
        layoutMode: "compact",
        focusedPane: "list",
        selectedAccountId: null,
      }),
    });

    expect(props.emptyStateVariant).toBe("first-run");
    expect(props.emptyActionLabel).toBeUndefined();
  });

  it("offers to clear a search when an account exists without feeds", () => {
    const handleCloseSearch = vi.fn();
    const props = buildArticleListBodyEmptyState({
      t,
      isSearchEmptyState: true,
      setupEmptyState: "no-feeds",
      trimmedDebouncedQuery: "rss",
      handleCloseSearch,
    });

    expect(props).toEqual({
      emptyStateVariant: "default",
      emptyMessage: t("search_no_results_title", { query: "rss" }),
      emptyDescription: t("search_no_results_description"),
      emptyActionLabel: t("clear_search_action"),
      onEmptyAction: handleCloseSearch,
    });
  });

  it.each([
    ["wide", "list", null, "setup"],
    ["compact", "list", null, "first-run"],
    ["compact", "content", null, "setup"],
    ["mobile", "list", null, "setup"],
    ["mobile", "list", "removed-account", "first-run"],
    ["mobile", "content", "removed-account", "setup"],
  ] as const)(
    "offers start choices in a visible standalone list (%s, %s, %s)",
    (layoutMode, focusedPane, selectedAccountId, variant) => {
      const props = buildArticleListBodyEmptyState({
        t,
        isSearchEmptyState: false,
        setupEmptyState: "no-accounts",
        trimmedDebouncedQuery: "",
        handleCloseSearch: vi.fn(),
        showStartChoices: selectShowListStartChoices({ layoutMode, focusedPane, selectedAccountId }),
      });

      expect(props).toEqual({
        emptyStateVariant: variant,
        emptyMessage: t("article_list_setup_no_accounts_title"),
      });
    },
  );

  it("uses setup copy when feeds are missing", () => {
    const onAddFeed = vi.fn();
    const props = buildArticleListBodyEmptyState({
      t,
      isSearchEmptyState: false,
      setupEmptyState: "no-feeds",
      trimmedDebouncedQuery: "",
      handleCloseSearch: vi.fn(),
      onAddFeed,
    });

    expect(props).toEqual({
      emptyStateVariant: "setup",
      emptyMessage: t("article_list_setup_no_feeds_title"),
      emptyDescription: t("article_list_setup_no_feeds_description"),
      emptyActionLabel: t("add_feed"),
      onEmptyAction: onAddFeed,
    });
  });

  it("uses the default article empty state when setup is complete", () => {
    const props = buildArticleListBodyEmptyState({
      t,
      isSearchEmptyState: false,
      setupEmptyState: "none",
      trimmedDebouncedQuery: "",
      handleCloseSearch: vi.fn(),
    });

    expect(props).toEqual({
      emptyStateVariant: "default",
      emptyMessage: t("no_articles"),
      emptyDescription: t("no_articles_description"),
      emptyActionLabel: undefined,
      onEmptyAction: undefined,
    });
  });

  it("offers feed editing when the selected feed has no articles", () => {
    const onManageSelectedFeed = vi.fn();

    const props = buildArticleListBodyEmptyState({
      t,
      isSearchEmptyState: false,
      setupEmptyState: "none",
      trimmedDebouncedQuery: "",
      handleCloseSearch: vi.fn(),
      onManageSelectedFeed,
    });

    expect(props).toMatchObject({
      emptyStateVariant: "default",
      emptyMessage: t("no_articles"),
      emptyDescription: t("no_articles_description"),
      emptyActionLabel: t("edit_feed_ellipsis"),
      onEmptyAction: onManageSelectedFeed,
    });
  });

  it.each([
    ["permission", "Permission required", "The article list is unavailable until access is restored."],
    ["auth", "Authentication required", "Reconnect the account before treating this list as empty."],
    ["network", "Cannot refresh articles", "Check the connection or retry before assuming there are no articles."],
    ["schema", "Article data needs recovery", "The response could not be read. Open logs or contact support."],
  ] as const)("uses failure copy instead of true empty copy for %s failures", (failureState, message, description) => {
    const props = buildArticleListBodyEmptyState({
      t,
      isSearchEmptyState: false,
      setupEmptyState: failureState,
      trimmedDebouncedQuery: "",
      handleCloseSearch: vi.fn(),
    });

    expect(props).toEqual({
      emptyStateVariant: "setup",
      emptyMessage: message,
      emptyDescription: description,
      emptyActionLabel: undefined,
      onEmptyAction: undefined,
    });
  });
});
