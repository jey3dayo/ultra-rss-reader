import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ArticleDto } from "@/api/tauri-commands";
import { ArticleReaderBody } from "@/components/reader/article-reader-body";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { useBrowserOverlayFocusReturn } from "@/components/reader/hooks/browser/use-browser-overlay-focus-return";
import { ResumeReadingButton } from "@/components/reader/resume-reading-button";
import { STORAGE_KEYS } from "@/constants/storage";
import { patchCachedArticleReadState, patchCachedArticleStarState } from "@/hooks/article-cache-projection";
import { queryKeys } from "@/lib/query/query-invalidation";
import { scrollArticleContentByViewport } from "@/lib/reader/reader-content-scroll";
import { readReadingPosition, saveReadingPosition } from "@/lib/reader/reading-position-storage";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/components/reader/article-tag-chips", () => ({ ArticleTagChips: () => null }));

const feed = sampleFeeds[0];
const article = { ...sampleArticles[0], content_sanitized: "<p>Start</p><p>Private paragraph</p>" };
const tag = { id: "pinned", account_id: feed.account_id, name: "Priority", feed_ids: [feed.id] };
let imageHeight = 0;

function Reader({ current }: { current: ArticleDto }) {
  const selected = useUiStore((s) => s.selectedArticleId);
  return (
    <>
      <ResumeReadingButton />
      {selected === article.id && (
        <section tabIndex={-1} data-article-content-pane="true">
          <ArticleReaderBody article={current} feed={feed} feedName={feed.title} />
        </section>
      )}
    </>
  );
}

function viewport() {
  const element = screen
    .getByTestId("article-reader-scroll-area")
    .querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
  if (!element) throw new Error("Missing reader viewport");
  return element;
}

function scrollAndSave(deltaY = 225) {
  fireEvent.wheel(viewport(), { deltaY });
  fireEvent(window, new Event("pagehide"));
  const saved = readReadingPosition();
  if (!saved) throw new Error("Missing reading position");
  return saved;
}

beforeEach(() => {
  imageHeight = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.tagName !== "P") return new DOMRect(0, 0, 400, 500);
    const scroll = this.closest('[data-slot="scroll-area-viewport"]')?.scrollTop ?? 0;
    const index = Array.from(this.parentElement?.children ?? []).indexOf(this);
    return new DOMRect(0, index * 200 + imageHeight - scroll, 400, 200);
  });
  useUiStore.setState({
    ...useUiStore.getInitialState(),
    selectedAccountId: feed.account_id,
    selection: { type: "all", feedTagIds: [tag.id] },
    viewMode: "unread",
  });
  useUiStore.getState().selectArticle(article.id);
});

afterEach(() => {
  teardownTauriMocks();
  vi.restoreAllMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

it("restores the same paragraph in the saved unread and tag scope once, without losing focus or persisting content", async () => {
  const changed = { ...article, content_sanitized: `<p>Inserted</p>${article.content_sanitized}`, is_read: true };
  setupTauriMocks((cmd, args) => {
    if (cmd === "get_article") return changed;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_feed_tags") return [tag];
    if (cmd === "list_feed_tagged_articles") return args.mode === "all" ? [changed] : [];
    return undefined;
  });
  const { queryClient, wrapper } = createQueryWrapper();
  const { rerender } = render(<Reader current={article} />, { wrapper });
  expect(screen.queryByRole("button", { name: "Resume reading" })).toBeNull();
  const position = scrollAndSave();
  expect(position.anchor).toMatchObject({ block: 1, fraction: 0.125 });
  expect(window.localStorage.getItem(STORAGE_KEYS.readingPosition)).not.toMatch(/Private|https:|Alice|query|title/);
  act(() => useUiStore.getState().selectSmartView("starred"));
  rerender(<Reader current={changed} />);
  const button = screen.getByRole("button", { name: "Resume reading" });
  button.focus();
  expect(useUiStore.getState().selectedArticleId).toBeNull();
  fireEvent.click(button);
  await screen.findByText("Private paragraph");
  expect(useUiStore.getState()).toMatchObject({
    selectedArticleId: article.id,
    selection: position.selection,
    viewMode: "unread",
    focusedPane: "content",
  });
  expect(viewport().scrollTop).toBe(425);
  expect(document.activeElement).toBe(viewport().closest("section"));
  expect(queryClient.getQueryData(queryKeys.articles.byId(article.id))).toEqual(changed);
  const { result } = renderHook(() => useArticleListSources(useUiStore.getState()), { wrapper });
  await waitFor(() => expect(result.current.articles?.map((row) => row.id)).toEqual([article.id]));
  imageHeight = 40;
  fireEvent.load(viewport());
  expect(viewport().scrollTop).toBe(465);
  fireEvent.scroll(viewport());
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toEqual(position);
  fireEvent.wheel(viewport(), { deltaY: 10 });
  imageHeight = 80;
  fireEvent.load(viewport());
  expect(viewport().scrollTop).toBe(475);
});

it("does not save automatic movement, a no-op, a layout shift, or a queued scroll owned by another account", () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  reader.scrollTop = 100;
  fireEvent.scroll(reader);
  fireEvent.wheel(reader, { deltaY: 0 });
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toBeNull();
  fireEvent.wheel(reader, { deltaY: 35 });
  reader.scrollTop += 10;
  imageHeight = 25;
  fireEvent.load(reader);
  fireEvent.scroll(reader);
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()?.anchor).toMatchObject({ block: 0, fraction: 135 / 200 });
  const position = scrollAndSave(100);
  fireEvent.keyDown(reader, { key: "ArrowDown" });
  act(() => useUiStore.getState().selectAccount("second"));
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toEqual(position);
  act(() => useUiStore.getState().handleAccountDeleted(feed.account_id, ["second"]));
  expect(screen.queryByRole("button", { name: "Resume reading" })).toBeNull();
});

it("saves only a deliberate move in an automatically selected preview, including the end of a long drag", () => {
  useUiStore.getState().selectArticle(article.id, { engagement: "preview" });
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  reader.scrollTop = 100;
  fireEvent.scroll(reader);
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toBeNull();
  const now = vi.spyOn(performance, "now").mockReturnValue(100);
  Object.defineProperty(reader, "clientWidth", { value: 400 });
  fireEvent.pointerDown(reader, { button: 0, clientX: 395, clientY: 10, pointerId: 1 });
  now.mockReturnValue(1200);
  fireEvent.pointerMove(window, { pointerId: 1, clientY: 125 });
  reader.scrollTop = 225;
  fireEvent.scroll(reader);
  fireEvent.pointerUp(window, { pointerId: 1, clientY: 125 });
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()?.anchor).toMatchObject({ block: 1, fraction: 0.125 });
  expect(useUiStore.getState().articleEngagement).toBe("preview");
});

it("keeps the last manual position when opening the next article in the same view immediately", () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  fireEvent.wheel(viewport(), { deltaY: 225 });
  act(() => useUiStore.getState().selectArticle("next-article"));
  expect(readReadingPosition()).toMatchObject({
    articleId: article.id,
    anchor: { block: 1, fraction: 0.125 },
  });
});

it("ignores a malformed save and programmatic movement but commits a keyboard scroll when it settles", async () => {
  window.localStorage.setItem(STORAGE_KEYS.readingPosition, '{"version":0}');
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  Object.defineProperties(reader, { clientHeight: { value: 200 }, scrollHeight: { value: 1400 } });
  reader.scrollBy = vi.fn();
  scrollArticleContentByViewport(-1, "keyboard");
  reader.scrollTop = 20;
  fireEvent.scroll(reader);
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toBeNull();
  scrollArticleContentByViewport(1, "keyboard");
  fireEvent.focusIn(reader);
  reader.scrollTop = 65;
  fireEvent.scroll(reader);
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toBeNull();
  reader.scrollTop = 0;
  reader.scrollBy = () => {
    reader.scrollTop += 150;
  };
  scrollArticleContentByViewport(1);
  fireEvent.scroll(reader);
  fireEvent(window, new Event("pagehide"));
  expect(screen.queryByRole("button", { name: "Resume reading" })).toBeNull();
  scrollArticleContentByViewport(1, "keyboard");
  fireEvent.scroll(reader);
  await screen.findByRole("button", { name: "Resume reading" });
  expect(readReadingPosition()?.anchor).toMatchObject({ block: 1, fraction: 0.5 });
});

it("does not let the previous browser overlay steal focus back from a resumed article", async () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const position = scrollAndSave();
  const formerControl = screen.getByRole("button", { name: "Resume reading" });
  const { result, rerender } = renderHook(
    ({ open }) => useBrowserOverlayFocusReturn({ articleId: article.id, isBrowserOpen: open }),
    { initialProps: { open: true } },
  );
  formerControl.focus();
  result.current.rememberOverlayFocusReturnTarget();
  act(() => {
    useUiStore.getState().resumeReading(position, null);
    rerender({ open: false });
  });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(document.activeElement).toBe(viewport().closest("section"));
});

it("keeps an older resumed article visible after selecting its row again without distorting page offsets", async () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ ...article, id: `newer-${i}` }));
  setupTauriMocks((cmd, args) => {
    if (cmd === "get_article") return article;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_feed_tags") return [tag];
    if (cmd === "list_feed_tagged_articles") return args.offset === 0 ? rows : [article];
    return undefined;
  });
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("current"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await screen.findByText("Private paragraph");
  const { result, rerender } = renderHook(() => useArticleListSources(useUiStore.getState()), { wrapper });
  await waitFor(() => expect(result.current.articles).toHaveLength(51));
  act(() => useUiStore.getState().selectArticle(article.id));
  rerender();
  expect(useUiStore.getState().readingResume).toBeNull();
  expect(result.current.articles?.filter((row) => row.id === article.id)).toHaveLength(1);
  await act(async () => {
    await result.current.fetchNextPage?.();
  });
  await waitFor(() => expect(result.current.hasNextPage).toBe(false));
  expect(result.current.articles?.filter((row) => row.id === article.id)).toHaveLength(1);
});

it.each(["removed tag", "unstarred", "muted", "list unavailable"])(
  "keeps the current selection if unavailable: %s",
  async (scenario) => {
    setupTauriMocks((cmd) => {
      if (cmd === "get_article") return article;
      if (cmd === "list_feeds") return [feed];
      if (cmd === "list_feed_tags") return scenario === "removed tag" ? [] : [tag];
      if (cmd === "list_feed_tagged_articles") {
        if (scenario === "list unavailable") throw { type: "UserVisible", message: "Cannot list" };
        return [];
      }
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<Reader current={article} />, { wrapper });
    const position = scrollAndSave();
    if (scenario === "unstarred") act(() => saveReadingPosition({ ...position, viewMode: "starred" }));
    act(() => {
      useUiStore.getState().selectFeed("current-feed");
      useUiStore.getState().selectArticle("current-article");
    });
    fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
    await waitFor(() => expect(useUiStore.getState().toastMessage?.severity).toBe("warning"));
    expect(useUiStore.getState()).toMatchObject({
      selection: { type: "feed", feedId: "current-feed" },
      selectedArticleId: "current-article",
      readingResume: null,
    });
  },
);

it("never switches accounts and discards an in-flight response after the user navigates away", async () => {
  const deferred = createDeferred<ArticleDto>();
  const { handler, calls } = createTauriMockCallRecorder((cmd) =>
    cmd === "get_article" ? deferred.promise : undefined,
  );
  setupTauriMocks(handler);
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectAccount("second"));
  const button = screen.getByRole("button", { name: "Resume reading" });
  fireEvent.click(button);
  expect(calls.some(({ cmd }) => cmd === "get_article")).toBe(false);
  expect(useUiStore.getState().selectedAccountId).toBe("second");
  expect(useUiStore.getState().toastMessage).toMatchObject({
    message: expect.stringContaining("another account"),
    severity: "warning",
  });
  act(() => useUiStore.getState().selectAccount(feed.account_id));
  fireEvent.click(button);
  await waitFor(() => expect(calls.some(({ cmd }) => cmd === "get_article")).toBe(true));
  act(() => useUiStore.getState().selectFeed("another-feed"));
  await act(async () => deferred.resolve(article));
  expect(useUiStore.getState()).toMatchObject({
    selection: { type: "feed", feedId: "another-feed" },
    selectedArticleId: null,
    readingResume: null,
  });
});

it.each([
  { count: 45, target: 27, staleTime: Infinity, expectedOffsets: [20] },
  { count: 115, target: 0, staleTime: 0, expectedOffsets: [0] },
  { count: 115, target: 85, staleTime: 0, expectedOffsets: [0, 80] },
])(
  "preserves loaded recent pages, page parameters and real neighbors when resuming row $target of $count",
  async ({ count, target, staleTime, expectedOffsets }) => {
    const rows = Array.from({ length: count }, (_, i) => (i === target ? article : { ...article, id: `recent-${i}` }));
    const offsets: number[] = [];
    const pageParams = Array.from({ length: Math.ceil(count / 20) }, (_, i) => i * 20);
    const pages = pageParams.map((offset) => rows.slice(offset, offset + 20));
    const key = queryKeys.recentArticles.byAccount(feed.account_id, "all");
    setupTauriMocks((cmd, args) => {
      if (cmd === "get_article") return article;
      if (cmd === "list_feeds") return [feed];
      if (cmd === "list_recent_articles") {
        offsets.push(Number(args.offset));
        return pages[Number(args.offset) / 20];
      }
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper({
      queryClientConfig: { defaultOptions: { queries: { staleTime, refetchOnMount: false } } },
    });
    useUiStore.setState({ selection: { type: "smart", kind: "recent" }, viewMode: "all" });
    queryClient.setQueryData(key, { pages, pageParams });
    render(<Reader current={article} />, { wrapper });
    scrollAndSave();
    act(() => useUiStore.getState().selectArticle(rows[2].id));
    const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
    await waitFor(() => expect(result.current.articles).toHaveLength(rows.length));
    fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
    await screen.findByText("Private paragraph");
    expect(offsets).toEqual(expectedOffsets);
    expect(queryClient.getQueryData(key)).toMatchObject({ pageParams });
    expect(result.current.articles?.map((row) => row.id)).toEqual(rows.map((row) => row.id));
    expect(viewport().scrollTop).toBe(225);
  },
);

it("refreshes the star on a retained resumed row from live detail and drops it on navigation", async () => {
  const saved = { ...article, is_read: true, is_starred: true };
  const newer = Array.from({ length: 50 }, (_, i) => ({ ...article, id: `newer-${i}` }));
  setupTauriMocks((cmd, args) => {
    if (cmd === "get_article") return saved;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_account_articles") return args.unreadOnly || args.offset === 0 ? newer : [saved];
    return undefined;
  });
  const { wrapper, queryClient } = createQueryWrapper({
    queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
  });
  useUiStore.setState({ selection: { type: "all" } });
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("other"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await screen.findByText("Private paragraph");
  const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
  const visible = () => result.current.articles?.filter((row) => row.id === article.id);
  await waitFor(() => expect(visible()).toMatchObject([{ is_starred: true }]));
  act(() => useUiStore.getState().selectArticle(article.id));
  expect(visible()).toMatchObject([{ is_starred: true }]);
  act(() => {
    queryClient.setQueryData(queryKeys.articles.byId(article.id), { ...saved, is_starred: false });
  });
  await waitFor(() => expect(visible()).toMatchObject([{ is_starred: false }]));
  act(() => useUiStore.getState().selectArticle(newer[0].id));
  expect(visible()).toEqual([]);
  expect(useUiStore.getState().retainedArticleIds.has(article.id)).toBe(false);
});

it("does not move back to the anchor after focus leaves it, or save a layout shift during a stationary drag", () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const position = scrollAndSave();
  act(() => useUiStore.getState().resumeReading(position, null));
  const reader = viewport();
  fireEvent.focusIn(reader.querySelectorAll("p")[0]);
  reader.scrollTop = 25;
  imageHeight = 30;
  fireEvent.load(reader);
  expect(reader.scrollTop).toBe(25);
  let height = 1200;
  Object.defineProperty(reader, "scrollHeight", { get: () => height });
  fireEvent.pointerDown(reader, { button: 0, clientX: 10, clientY: 10, pointerId: 5 });
  height += 50;
  reader.scrollTop = 75;
  fireEvent.scroll(reader);
  fireEvent.pointerUp(window, { pointerId: 5, clientY: 10 });
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toEqual(position);
});

it("saves the final scrollbar movement even if a resize shares its last scroll event", () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  let height = 1000;
  Object.defineProperty(reader, "scrollHeight", { get: () => height });
  fireEvent.pointerDown(reader, { button: 0, clientX: 10, clientY: 10, pointerId: 8 });
  fireEvent.pointerMove(window, { pointerId: 8, clientY: 40 });
  height += 40;
  reader.scrollTop = 225;
  fireEvent.scroll(reader);
  fireEvent.pointerUp(window, { pointerId: 8, clientY: 40 });
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()?.anchor).toMatchObject({ block: 1, fraction: 0.125 });
});

it("bounds a cold list scan without replacing the current view or caching incomplete pages", async () => {
  const offsets: number[] = [];
  setupTauriMocks((cmd, args) => {
    if (cmd === "get_article") return article;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_account_articles") {
      offsets.push(Number(args.offset));
      return Array.from({ length: 50 }, (_, i) => ({ ...article, id: `other-${Number(args.offset)}-${i}` }));
    }
    return undefined;
  });
  const { wrapper, queryClient } = createQueryWrapper();
  useUiStore.setState({ selection: { type: "all" }, viewMode: "all" });
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("current"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await waitFor(() => expect(useUiStore.getState().toastMessage?.message).toContain("farther down"));
  expect(offsets).toEqual([0, 50, 100, 150]);
  expect(useUiStore.getState().selection).toMatchObject({ feedId: "current" });
  expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount(feed.account_id, "all"))).toBeUndefined();
});

it("leaves the current view usable when the request times out and never continues the late lookup", async () => {
  const deferred = createDeferred<ArticleDto>();
  const { handler, calls } = createTauriMockCallRecorder((cmd) =>
    cmd === "get_article" ? deferred.promise : undefined,
  );
  setupTauriMocks(handler);
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("current"));
  vi.useFakeTimers();
  try {
    const button = screen.getByRole("button", { name: "Resume reading" });
    const status = document.querySelector('[aria-live="polite"]');
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Checking article…");
    expect(button).toHaveAccessibleName(status?.textContent ?? "");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(button).toHaveAttribute("aria-busy", "false");
    expect(status).toBeEmptyDOMElement();
    expect(useUiStore.getState().toastMessage?.severity).toBe("warning");
    await act(async () => deferred.resolve(article));
    expect(useUiStore.getState().selection).toMatchObject({ feedId: "current" });
    expect(calls.some(({ cmd }) => cmd === "list_feeds")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("does not leave a page-two article in Starred after removing its star and moving on", async () => {
  const saved = { ...article, is_starred: true };
  const newer = Array.from({ length: 50 }, (_, i) => ({ ...saved, id: `star-${i}` }));
  setupTauriMocks((cmd, args) => {
    if (cmd === "get_article") return saved;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_starred_articles") return args.offset === 0 ? newer : [saved];
    if (cmd === "list_account_articles") return newer;
    return undefined;
  });
  const { wrapper, queryClient } = createQueryWrapper({
    queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
  });
  useUiStore.setState({
    selection: { type: "smart", kind: "starred" },
    viewMode: "starred",
    retainedArticleIds: new Set(),
  });
  render(<Reader current={saved} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("other"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await screen.findByText("Private paragraph");
  const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
  const visible = () => result.current.articles?.filter((row) => row.id === article.id);
  await waitFor(() => expect(visible()).toMatchObject([{ is_starred: true }]));
  act(() => {
    patchCachedArticleStarState(queryClient, article.id, false);
  });
  act(() => useUiStore.getState().selectArticle(newer[0].id));
  await waitFor(() => expect(visible()).toEqual([]));
  expect(useUiStore.getState().retainedArticleIds.has(article.id)).toBe(false);
});

it("keeps a resumed unread article marked read in place when selecting the next article", async () => {
  const next = { ...article, id: "next" };
  setupTauriMocks((cmd) => {
    if (cmd === "get_article") return article;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_account_articles") return [article, next];
    return undefined;
  });
  const { wrapper, queryClient } = createQueryWrapper({
    queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
  });
  useUiStore.setState({ selection: { type: "all" } });
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("other"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await screen.findByText("Private paragraph");
  const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
  const visible = () => result.current.articles?.filter((row) => row.id === article.id);
  await waitFor(() => expect(visible()).toMatchObject([{ is_read: false }]));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  act(() => {
    patchCachedArticleReadState(queryClient, article.id, true);
  });
  await waitFor(() => expect(visible()).toMatchObject([{ is_read: true }]));
  act(() => useUiStore.getState().selectArticle(next.id));
  expect(useUiStore.getState().retainedArticleIds.has(article.id)).toBe(true);
  expect(visible()).toMatchObject([{ is_read: true }]);
});

it.each([
  ["deleted", "The article is unavailable."],
  ["revised", "The article changed and the saved paragraph could not be found."],
])("explains a %s article and keeps the current selection and list usable", async (scenario, message) => {
  setupTauriMocks((cmd) => {
    if (cmd === "get_article") {
      if (scenario === "deleted") throw { type: "UserVisible", message: "Unavailable" };
      return { ...article, content_sanitized: "<p>Unrelated</p>" };
    }
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_feed_tags") return [tag];
    return undefined;
  });
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const position = scrollAndSave();
  act(() => {
    useUiStore.getState().selectFeed("current");
    useUiStore.getState().selectArticle("current-article");
  });
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await waitFor(() => expect(useUiStore.getState().toastMessage?.message).toContain(message));
  expect(useUiStore.getState()).toMatchObject({
    selection: { type: "feed", feedId: "current" },
    selectedArticleId: "current-article",
    readingResume: null,
  });
  act(() => useUiStore.getState().selectArticle("next"));
  expect(useUiStore.getState().selectedArticleId).toBe("next");
  expect(readReadingPosition()).toEqual(position);
});

it.each([false, true])(
  "rebuilds from zero on a new first row that shifts the saved page (invalidated: %s)",
  async (invalidated) => {
    const old = Array.from({ length: 40 }, (_, i) => (i === 39 ? article : { ...article, id: `recent-${i}` }));
    const synced = [{ ...article, id: "just-in" }, ...old];
    const offsets: number[] = [];
    const key = queryKeys.recentArticles.byAccount(feed.account_id, "all");
    setupTauriMocks((cmd, args) => {
      if (cmd === "get_article") return article;
      if (cmd === "list_feeds") return [feed];
      if (cmd === "list_recent_articles") {
        const offset = Number(args.offset);
        offsets.push(offset);
        return synced.slice(offset, offset + 20);
      }
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    useUiStore.setState({ selection: { type: "smart", kind: "recent" }, viewMode: "all" });
    queryClient.setQueryData(key, { pages: [old.slice(0, 20), old.slice(20)], pageParams: [0, 20] });
    if (invalidated) await queryClient.invalidateQueries({ queryKey: key, refetchType: "none" });
    render(<Reader current={article} />, { wrapper });
    scrollAndSave();
    act(() => useUiStore.getState().selectFeed("other"));
    fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Resume reading" })).toHaveAttribute("aria-busy", "false"),
    );
    expect(offsets).toEqual([0, 20, 40]);
    expect(queryClient.getQueryData(key)).toEqual({
      pageParams: [0, 20, 40],
      pages: [synced.slice(0, 20), synced.slice(20, 40), synced.slice(40)],
    });
    expect(viewport().scrollTop).toBe(225);
  },
);

it("waits for an in-flight refresh and retries exactly once if data changes during verification", async () => {
  const feeds = createDeferred<typeof sampleFeeds>();
  const lookup = createDeferred<ArticleDto>();
  const { wrapper, queryClient } = createQueryWrapper();
  const key = queryKeys.feeds.byAccount(feed.account_id);
  const inflight = queryClient.fetchQuery({ queryKey: key, queryFn: () => feeds.promise });
  let reads = 0;
  setupTauriMocks((cmd) => {
    if (cmd === "get_article") return ++reads === 1 ? lookup.promise : article;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_feed_tags") return [tag];
    if (cmd === "list_feed_tagged_articles") return [article];
    return undefined;
  });
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("other"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  expect(reads).toBe(0);
  await act(async () => {
    feeds.resolve(sampleFeeds);
    await inflight;
  });
  await waitFor(() => expect(reads).toBe(1));
  await act(async () => {
    queryClient.setQueryData(key, [{ ...feed, title: "Updated" }]);
    lookup.resolve(article);
  });
  await waitFor(() => expect(reads).toBe(2));
  await screen.findByText("Private paragraph");
  expect(viewport().scrollTop).toBe(225);
});

it("cancels the sync wait on another user input without starting a deferred restore", async () => {
  const { wrapper } = createQueryWrapper();
  const { handler, calls } = createTauriMockCallRecorder(() => undefined);
  setupTauriMocks(handler);
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => {
    useUiStore.getState().selectFeed("current");
    useUiStore.setState((state) => ({
      syncProgress: { ...state.syncProgress, active: true, activeAccountIds: new Set([feed.account_id]) },
    }));
  });
  const button = screen.getByRole("button", { name: "Resume reading" });
  fireEvent.click(button);
  fireEvent.input(document.body);
  await act(async () => {
    useUiStore.getState().clearSyncProgress();
  });
  expect(calls.some(({ cmd }) => cmd === "get_article")).toBe(false);
  expect(button).toHaveAttribute("aria-busy", "false");
  expect(useUiStore.getState().selection).toMatchObject({ feedId: "current" });
});

it("does not mistake a viewport click followed by programmatic scrolling for a drag", () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  fireEvent.pointerDown(reader, { button: 0, clientX: 25, clientY: 1, pointerId: 3 });
  reader.scrollTop = 125;
  fireEvent.scroll(reader);
  fireEvent.pointerUp(window, { pointerId: 3, clientY: 1 });
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()).toBeNull();
});

it.each([
  { targetIndex: 0, restores: true },
  { targetIndex: 85, restores: false },
])(
  "uses the actual rebuilt pages for row $targetIndex and preserves the current view if not verified",
  async ({ targetIndex, restores }) => {
    const rows = Array.from({ length: 115 }, (_, i) =>
      i === targetIndex ? article : { ...article, id: `loaded-${i}` },
    );
    const synced = [{ ...article, id: "newer" }, ...rows];
    const key = queryKeys.recentArticles.byAccount(feed.account_id, "all");
    const pageParams = [0, 20, 40, 60, 80, 100];
    const previous = { pages: pageParams.map((offset) => rows.slice(offset, offset + 20)), pageParams };
    const offsets: number[] = [];
    setupTauriMocks((cmd, args) => {
      if (cmd === "get_article") return article;
      if (cmd === "list_feeds") return [feed];
      if (cmd === "list_recent_articles") {
        const offset = Number(args.offset);
        offsets.push(offset);
        return synced.slice(offset, offset + 20);
      }
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper({
      queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
    });
    useUiStore.setState({ selection: { type: "smart", kind: "recent" }, viewMode: "all" });
    queryClient.setQueryData(key, previous);
    await queryClient.invalidateQueries({ queryKey: key, refetchType: "none" });
    render(<Reader current={article} />, { wrapper });
    scrollAndSave();
    act(() => useUiStore.getState().selectFeed("current"));
    fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
    if (!restores) {
      await waitFor(() =>
        expect(useUiStore.getState().toastMessage?.message).toContain("couldn’t recheck the updated list"),
      );
      expect(offsets).toEqual([0, 20, 40, 60]);
      expect(queryClient.getQueryData(key)).toBe(previous);
      expect(useUiStore.getState().selection).toMatchObject({ feedId: "current" });
      return;
    }
    await screen.findByText("Private paragraph");
    expect(offsets).toEqual([0]);
    expect(queryClient.getQueryData(key)).toEqual({ pages: [synced.slice(0, 20)], pageParams: [0] });
    const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => {
      await result.current.fetchNextPage?.();
    });
    expect(offsets).toEqual([0, 20]);
    await waitFor(() =>
      expect(result.current.articles?.map((row) => row.id)).toEqual(synced.slice(0, 40).map((row) => row.id)),
    );
    expect(viewport().scrollTop).toBe(225);
  },
);

it("saves the last page jump while holding a real scrollbar gutter without moving the pointer", () => {
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  Object.defineProperties(reader, {
    clientWidth: { value: 385 },
    offsetWidth: { value: 400 },
    scrollHeight: { value: 1200 },
    clientHeight: { value: 500 },
  });
  const now = vi.spyOn(performance, "now").mockReturnValue(100);
  fireEvent.pointerDown(reader, { button: 0, clientX: 395, clientY: 450, pointerId: 4 });
  reader.scrollTop = 125;
  fireEvent.scroll(reader);
  now.mockReturnValue(1200);
  reader.scrollTop = 225;
  fireEvent.scroll(reader);
  fireEvent.pointerUp(window, { pointerId: 4, clientX: 395, clientY: 450 });
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()?.anchor).toMatchObject({ block: 1, fraction: 0.125 });
});

it("uses a fresh four-page budget if the first check is invalidated just as it locates the article", async () => {
  const checked = createDeferred<ArticleDto[]>();
  const rows = Array.from({ length: 170 }, (_, i) => (i === 169 ? article : { ...article, id: `loaded-${i}` }));
  const { wrapper, queryClient } = createQueryWrapper();
  const offsets: number[] = [];
  setupTauriMocks((cmd, args) => {
    if (cmd === "get_article") return article;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_account_articles") {
      const offset = Number(args.offset);
      offsets.push(offset);
      return offsets.length === 4 ? checked.promise : rows.slice(offset, offset + 50);
    }
    return undefined;
  });
  useUiStore.setState({ selection: { type: "all" }, viewMode: "all" });
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("current"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await waitFor(() => expect(offsets).toEqual([0, 50, 100, 150]));
  await act(async () => {
    queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
    checked.resolve(rows.slice(150));
  });
  await screen.findByText("Private paragraph");
  expect(offsets).toEqual([0, 50, 100, 150, 0, 50, 100, 150]);
  expect(viewport().scrollTop).toBe(225);
});

it("reports a global sync separately when its wait expires without changing the current view", async () => {
  const { wrapper } = createQueryWrapper();
  const { handler, calls } = createTauriMockCallRecorder(() => undefined);
  setupTauriMocks(handler);
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => {
    useUiStore.getState().selectFeed("current");
    useUiStore.setState((state) => ({
      syncProgress: { ...state.syncProgress, active: true, activeAccountIds: new Set() },
    }));
  });
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(useUiStore.getState().toastMessage).toMatchObject({
      message: expect.stringContaining("while syncing"),
      severity: "warning",
    });
    expect(useUiStore.getState().selection).toMatchObject({ feedId: "current" });
    await act(async () => useUiStore.getState().clearSyncProgress());
    expect(calls.some(({ cmd }) => cmd === "get_article")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("leaves the normal selected row visible when the detail query temporarily has no data", async () => {
  const key = queryKeys.articles.byId(article.id);
  const next = { ...article, id: "next" };
  setupTauriMocks((cmd) => {
    if (cmd === "get_article") return article;
    if (cmd === "list_feeds") return [feed];
    if (cmd === "list_articles") return [article, next];
    return undefined;
  });
  const { wrapper, queryClient } = createQueryWrapper({
    queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
  });
  useUiStore.getState().selectFeed(feed.id);
  useUiStore.getState().setViewMode("all");
  useUiStore.getState().selectArticle(article.id);
  render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  act(() => useUiStore.getState().selectFeed("current"));
  fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
  await screen.findByText("Private paragraph");
  const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
  const ids = () => result.current.articles?.map((row) => row.id);
  await waitFor(() => expect(ids()).toEqual([article.id, next.id]));
  act(() => queryClient.removeQueries({ queryKey: key, exact: true }));
  expect(queryClient.getQueryData(key)).toBeUndefined();
  expect(ids()).toEqual([article.id, next.id]);
  expect(useUiStore.getState().selectedArticleId).toBe(article.id);
});

it.each([
  { unreadCount: 55, refresh: true, expectedReads: [0, 50], resumes: true },
  { unreadCount: 105, refresh: true, expectedReads: [0, 50, 100], resumes: true },
  { unreadCount: 155, refresh: true, expectedReads: [0, 50, 100], resumes: false },
  { unreadCount: 155, refresh: false, expectedReads: [0], resumes: true },
])(
  "reserves a lookup page without dropping loaded unread rows ($unreadCount rows, refresh $refresh)",
  async ({ unreadCount, refresh, expectedReads, resumes }) => {
    const saved = { ...article, is_read: true };
    const unread = Array.from({ length: unreadCount }, (_, index) => ({ ...article, id: `unread-${index}` }));
    const synced = refresh ? [{ ...article, id: "new-unread" }, ...unread] : unread;
    const offsets: number[] = [];
    const lookupOffsets: number[] = [];
    const key = queryKeys.accountArticles.byAccount(feed.account_id, "unread");
    const allKey = queryKeys.accountArticles.byAccount(feed.account_id, "all");
    setupTauriMocks((cmd, args) => {
      if (cmd === "get_article") return saved;
      if (cmd === "list_feeds") return [feed];
      if (cmd === "list_account_articles") {
        const offset = Number(args.offset);
        if (!args.unreadOnly) {
          lookupOffsets.push(offset);
          return [saved];
        }
        offsets.push(offset);
        return synced.slice(offset, offset + 50);
      }
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper({
      queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
    });
    const pageParams = Array.from({ length: Math.ceil(unreadCount / 50) }, (_, index) => index * 50);
    const previous = { pages: pageParams.map((offset) => unread.slice(offset, offset + 50)), pageParams };
    useUiStore.setState({ selection: { type: "all" } });
    queryClient.setQueryData(key, previous);
    if (refresh) await queryClient.invalidateQueries({ queryKey: key, refetchType: "none" });
    render(<Reader current={article} />, { wrapper });
    scrollAndSave();
    act(() => {
      useUiStore.getState().selectFeed("other");
      useUiStore.getState().selectArticle("current");
    });
    fireEvent.click(screen.getByRole("button", { name: "Resume reading" }));
    if (!resumes) {
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Resume reading" })).toHaveAttribute("aria-busy", "false"),
      );
      expect(useUiStore.getState()).toMatchObject({
        selection: { type: "feed", feedId: "other" },
        selectedArticleId: "current",
        readingResume: null,
      });
      expect(queryClient.getQueryData(key)).toBe(previous);
      expect(lookupOffsets).toEqual([]);
      expect(queryClient.getQueryData(allKey)).toBeUndefined();
      expect(useUiStore.getState().toastMessage?.message).toContain("couldn’t recheck the updated list");
      expect(offsets).toEqual(expectedReads);
      return;
    }
    await screen.findByText("Private paragraph");
    expect(offsets).toEqual(expectedReads);
    expect(lookupOffsets).toEqual([0]);
    expect(queryClient.getQueryData(key)).toEqual({
      pages: pageParams.map((offset) => synced.slice(offset, offset + 50)),
      pageParams,
    });
    const { result } = renderHook(() => useArticleListSources(useUiStore()), { wrapper });
    expect(result.current.articles?.map((row) => row.id)).toEqual([saved.id, ...synced.map((row) => row.id)]);
  },
);
