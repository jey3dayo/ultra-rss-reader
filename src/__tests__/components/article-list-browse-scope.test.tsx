import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleAccounts, sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArticleList } from "@/components/reader/article-list";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-keys";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

describe("browse scope in the article list header", () => {
  const primaryAccountName = "Local collection with a longer display name";
  const alternateAccountName = "Work collection";
  const primaryFeed = { ...sampleFeeds[0], folder_id: "folder-tech" };
  const alternateFeed = { ...sampleFeeds[0], id: "other-feed", account_id: "acc-2", title: "Other feed" };

  beforeEach(() => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-tech" },
      viewMode: "starred",
    });
    usePreferencesStore.setState({ prefs: {}, loaded: false });
  });

  afterEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState(usePreferencesStore.getInitialState());
    await i18n.changeLanguage("en");
  });

  function mockReader({ failTags = () => false }: { failTags?: () => boolean } = {}) {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return [
            { ...sampleAccounts[0], name: "Local", display_name: primaryAccountName },
            { ...sampleAccounts[1], name: alternateAccountName, display_name: alternateAccountName },
          ];
        case "list_feeds":
          return [primaryFeed, alternateFeed].filter((feed) => feed.account_id === args.accountId);
        case "list_folders":
          return args.accountId === "acc-1"
            ? [{ id: "folder-tech", account_id: "acc-1", name: "Tech", sort_order: 1 }]
            : [];
        case "list_feed_tags":
          if (failTags()) throw { type: "UserVisible", message: "Synthetic tag lookup failure" };
          return args.accountId === "acc-1"
            ? [{ id: "pick", account_id: "acc-1", name: "推し", feed_ids: [primaryFeed.id] }]
            : [];
        case "count_feed_tagged_unread_articles":
          return 1;
        case "search_articles":
        case "list_feed_tagged_articles":
        case "list_tags":
          return [];
        default:
          return undefined;
      }
    });
  }

  it("shows the resolved folder and mode, switches accounts, and leaves search and header focus alone", async () => {
    mockReader();
    const user = userEvent.setup();
    const { wrapper } = createQueryWrapper();
    render(<ArticleList />, { wrapper });

    const label = `${primaryAccountName} › Tech | STARRED`;
    const fullScope = await screen.findByText(label);
    const dragRegion = fullScope.parentElement?.parentElement?.querySelector("[data-tauri-drag-region]");
    expect(dragRegion).toBeEmptyDOMElement();
    expect(fullScope).toHaveClass("sr-only");
    expect(fullScope.closest("[title]")).toHaveAttribute("title", label);
    expect(fullScope.parentElement?.querySelector("bdi")).toHaveClass("truncate");
    const search = screen.getByRole("button", { name: "Search articles" });
    search.focus();

    act(() => {
      useUiStore.getState().selectAccount("acc-2");
      useUiStore.getState().selectSmartView("starred");
      useUiStore.getState().setViewMode("unread");
    });
    expect(await screen.findByText(`${alternateAccountName} › All articles | Unread and starred`)).toBeInTheDocument();
    act(() => {
      useUiStore.getState().selectFeed("other-feed");
      useUiStore.getState().setViewMode("unread");
    });
    expect(await screen.findByText(`${alternateAccountName} › Other feed | UNREAD`)).toBeInTheDocument();
    expect(screen.queryByText(label)).not.toBeInTheDocument();
    expect(search).toHaveFocus();

    await user.click(search);
    expect(screen.queryByTestId("reader-browse-scope")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Search articles" })).toHaveAccessibleDescription(
      /Search scope: Work collection › Other feed \| UNREAD/,
    );
  });

  it("shows Japanese names only while a matching subscription tag can be verified", async () => {
    await i18n.changeLanguage("ja");
    useUiStore.setState({ selection: { type: "folder", folderId: "folder-tech", feedTagIds: ["pick"] } });
    let failed = false;
    mockReader({ failTags: () => failed });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<ArticleList />, { wrapper });
    const label = `${primaryAccountName} › Tech › 購読タグ: 推し ｜ スター`;
    expect(await screen.findByText(label)).toBeInTheDocument();

    failed = true;
    await act(async () => queryClient.invalidateQueries({ queryKey: queryKeys.feedTags.byAccount("acc-1") }));
    const scope = screen.getByTestId("reader-browse-scope");
    expect(
      await within(scope).findByText(`${primaryAccountName} › Tech › 購読タグ: 確認できません ｜ スター`),
    ).toBeInTheDocument();
    expect(within(scope).queryByText(label)).not.toBeInTheDocument();
  });
});
