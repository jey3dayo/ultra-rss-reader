import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vitest";
import { useSidebarTagItems } from "@/components/reader/hooks/sidebar/use-sidebar-tag-items";
import { SidebarFeedTags } from "@/components/reader/reader-feed-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const fullTag = { id: "full", name: "Full", color: null };
const emptyTag = { id: "empty", name: "Empty", color: null };
const feedTag = { id: "linked", account_id: "acc-1", name: "Linked", feed_ids: ["feed-1"] };
const emptyFeedTag = { id: "unlinked", account_id: "acc-1", name: "Unlinked", feed_ids: [] };

describe("hide empty article tags", () => {
  it("hides zero-count tags only when enabled and counts are loaded", () => {
    const { result: loaded } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "all" },
        hideEmpty: true,
      }),
    );
    expect(loaded.current.map((item) => item.id)).toEqual(["full"]);

    const { result: unloaded } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: undefined,
        selection: { type: "all" },
        hideEmpty: true,
      }),
    );
    expect(unloaded.current.map((item) => item.id)).toEqual(["full", "empty"]);

    const { result: off } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "all" },
        hideEmpty: false,
      }),
    );
    expect(off.current.map((item) => item.id)).toEqual(["full", "empty"]);
  });

  it("keeps the selected zero-count tag, then hides it after navigation", () => {
    const { result: selected } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "tag", tagId: "empty" },
        hideEmpty: true,
      }),
    );
    expect(selected.current.map((item) => item.id)).toEqual(["full", "empty"]);

    const { result: navigated } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "all" },
        hideEmpty: true,
      }),
    );
    expect(navigated.current.map((item) => item.id)).toEqual(["full"]);
  });
});

describe("hide empty feed tags", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().selectAccount("acc-1");
    usePreferencesStore.setState({ prefs: {}, loaded: true });
  });

  it("hides unlinked feed tags when enabled, keeping the selected one until navigation", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Linked" });
    expect(screen.queryByRole("button", { name: "Unlinked" })).toBeInTheDocument();

    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());

    act(() => useUiStore.getState().selectFeedTag("acc-1", "unlinked"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument());

    act(() => useUiStore.getState().selectAll());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());
  });

  it("keeps unlinked feed tags visible on fetch failure while enabled", async () => {
    let failing = false;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") {
        if (failing) throw new Error("Label refresh failed");
        return [feedTag, emptyFeedTag];
      }
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Linked" });
    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());
    failing = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.feedTags.byAccount("acc-1") });
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument());
  });

  it("shows unlinked feed tags when the preference is off", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Linked" });
    expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument();
  });
});
