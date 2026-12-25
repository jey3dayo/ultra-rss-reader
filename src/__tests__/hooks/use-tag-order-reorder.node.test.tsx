import type { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { suppressConsoleError } from "@tests/helpers/console-spies";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createSampleTags } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedTagDto, TagDto } from "@/api/tauri-commands";
import { useReorderFeedTags } from "@/hooks/use-feed-tags";
import { tagQueryKeys, useReorderTags } from "@/hooks/use-tags";
import { queryKeys } from "@/lib/query/query-keys";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

const feedTagsByAccount: Record<string, FeedTagDto[]> = {
  "acc-1": [
    { id: "work", account_id: "acc-1", name: "Work", feed_ids: [] },
    { id: "art", account_id: "acc-1", name: "Art", feed_ids: [] },
  ],
  "acc-2": [
    { id: "news", account_id: "acc-2", name: "News", feed_ids: [] },
    { id: "tech", account_id: "acc-2", name: "Tech", feed_ids: [] },
  ],
};

describe("tag order reorder hooks", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];
  let showToastMock: ReturnType<typeof vi.fn<(message: string | ToastData) => void>>;

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: { defaultOptions: { mutations: { retry: false } } },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    showToastMock = vi.fn();
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({ showToast: showToastMock });
  });

  afterEach(async () => {
    cleanup();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    queryClient.clear();
    await new Promise<void>((resolve) => setImmediate(resolve));
    teardownTauriMocks();
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("optimistically reorders article tags and keeps the saved backend order", async () => {
    const tags = createSampleTags();
    const pending = createDeferred<TagDto[]>();
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "reorder_tags") return pending.promise;
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    queryClient.setQueryData<TagDto[]>(tagQueryKeys.tags.root, tags);

    const { result } = renderHook(() => useReorderTags(), { wrapper });
    const request = result.current.mutateAsync({ orderedIds: ["tag-2", "tag-1"] });

    await waitFor(() =>
      expect(queryClient.getQueryData<TagDto[]>(tagQueryKeys.tags.root)?.map((tag) => tag.id)).toEqual([
        "tag-2",
        "tag-1",
      ]),
    );
    expect(recorder.calls).toContainEqual({
      cmd: "reorder_tags",
      args: { orderedTagIds: ["tag-2", "tag-1"] },
    });

    pending.resolve([tags[1], tags[0]]);
    await request;
    expect(queryClient.getQueryData<TagDto[]>(tagQueryKeys.tags.root)?.map((tag) => tag.id)).toEqual([
      "tag-2",
      "tag-1",
    ]);
  });

  it("rolls back a failed reorder and retries the same order from the error toast", async () => {
    suppressConsoleError();
    const tags = createSampleTags();
    let attempts = 0;
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "reorder_tags") {
        attempts += 1;
        if (attempts === 1) {
          throw { type: "UserVisible", message: "Tag list is out of date. Try again." };
        }
        return [tags[1], tags[0]];
      }
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    queryClient.setQueryData<TagDto[]>(tagQueryKeys.tags.root, tags);

    const { result } = renderHook(() => useReorderTags(), { wrapper });
    await expect(result.current.mutateAsync({ orderedIds: ["tag-2", "tag-1"] })).rejects.toBeDefined();

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(queryClient.getQueryData<TagDto[]>(tagQueryKeys.tags.root)).toEqual(tags);
    const toast = showToastMock.mock.calls.at(-1)?.[0];
    expect(toast).toEqual(
      expect.objectContaining({
        message: "Failed to save the order: Tag list is out of date. Try again.",
        severity: "error",
        actions: [expect.objectContaining({ label: "Retry" })],
      }),
    );
    const retryAction =
      typeof toast === "object" && toast !== null && "actions" in toast ? toast.actions?.[0] : undefined;
    expect(retryAction).toBeDefined();
    await act(async () => {
      retryAction?.onClick();
    });

    await waitFor(() =>
      expect(queryClient.getQueryData<TagDto[]>(tagQueryKeys.tags.root)?.map((tag) => tag.id)).toEqual([
        "tag-2",
        "tag-1",
      ]),
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.isPending).toBe(false);
    expect(recorder.calls.filter(({ cmd }) => cmd === "reorder_tags")).toHaveLength(2);
  });

  it("reorders feed tags only in the selected account cache", async () => {
    const tags = createSampleTags();
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "reorder_feed_tags") {
        return [...feedTagsByAccount["acc-1"]].toReversed();
      }
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    queryClient.setQueryData<TagDto[]>(tagQueryKeys.tags.root, tags);
    for (const accountId of ["acc-1", "acc-2"]) {
      queryClient.setQueryData<FeedTagDto[]>(queryKeys.feedTags.byAccount(accountId), feedTagsByAccount[accountId]);
    }

    const { result } = renderHook(() => useReorderFeedTags("acc-1"), { wrapper });
    await result.current.mutateAsync({ orderedIds: ["art", "work"] });

    expect(recorder.calls).toContainEqual({
      cmd: "reorder_feed_tags",
      args: { accountId: "acc-1", orderedTagIds: ["art", "work"] },
    });
    expect(queryClient.getQueryData<FeedTagDto[]>(queryKeys.feedTags.byAccount("acc-1"))?.map((tag) => tag.id)).toEqual(
      ["art", "work"],
    );
    expect(queryClient.getQueryData<FeedTagDto[]>(queryKeys.feedTags.byAccount("acc-2"))?.map((tag) => tag.id)).toEqual(
      ["news", "tech"],
    );
    expect(queryClient.getQueryData<TagDto[]>(tagQueryKeys.tags.root)?.map((tag) => tag.id)).toEqual([
      "tag-1",
      "tag-2",
    ]);
  });
});
