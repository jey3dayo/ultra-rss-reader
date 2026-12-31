import { act, fireEvent, render, screen } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { ArticleDto } from "@/api/tauri-commands";
import { ArticleReaderBody } from "@/components/reader/article-reader-body";
import { STORAGE_KEYS } from "@/constants/storage";
import { scrollArticleContentByViewport } from "@/lib/reader/reader-content-scroll";
import { readReadingPosition, saveReadingPosition } from "@/lib/reader/reading-position-storage";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/components/reader/article-tag-chips", () => ({ ArticleTagChips: () => null }));

const feed = sampleFeeds[0];
const article = { ...sampleArticles[0], content_sanitized: "<p>Start</p><p>Private paragraph</p>" };
let imageHeight = 0;

function Reader({ current }: { current: ArticleDto }) {
  const selected = useUiStore((s) => s.selectedArticleId);
  return (
    <>
      {selected === article.id && (
        <section tabIndex={-1} data-article-content-pane="true">
          <ArticleReaderBody article={current} feed={feed} feedName={feed.title} />
        </section>
      )}
    </>
  );
}

function SwitchingReader({ current }: { current: ArticleDto }) {
  const selected = useUiStore((s) => s.selectedArticleId);
  return selected === null ? null : (
    <section tabIndex={-1} data-article-content-pane="true">
      <ArticleReaderBody article={current} feed={feed} feedName={feed.title} />
    </section>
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

function selectRecentViewAndArticle(id = article.id) {
  useUiStore.setState({
    ...useUiStore.getInitialState(),
    selectedAccountId: feed.account_id,
    selection: { type: "smart", kind: "recent" },
    viewMode: "all",
  });
  useUiStore.getState().selectArticle(id);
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
    selection: { type: "smart", kind: "recent" },
    viewMode: "all",
  });
  useUiStore.getState().selectArticle(article.id);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.removeItem(STORAGE_KEYS.readingPosition);
  useUiStore.setState(useUiStore.getInitialState());
});

it("restores the saved paragraph when opening the article from recently viewed after a restart", () => {
  const { wrapper } = createQueryWrapper();
  const first = render(<Reader current={article} />, { wrapper });
  const position = scrollAndSave();
  expect(position.anchor).toMatchObject({ block: 1, fraction: 0.125 });
  expect(window.localStorage.getItem(STORAGE_KEYS.readingPosition)).not.toMatch(/Private|https:|Alice|query|title/);
  first.unmount();

  selectRecentViewAndArticle();
  render(<Reader current={article} />, { wrapper });

  expect(viewport().scrollTop).toBe(225);
  imageHeight = 40;
  fireEvent.load(viewport());
  expect(viewport().scrollTop).toBe(265);
});

it("restores the saved paragraph when a browser-mode open switches to reader mode", () => {
  const { wrapper } = createQueryWrapper();
  const first = render(<Reader current={article} />, { wrapper });
  const position = scrollAndSave();
  expect(position.anchor).toMatchObject({ block: 1, fraction: 0.125 });
  first.unmount();

  useUiStore.setState({
    ...useUiStore.getInitialState(),
    selectedAccountId: feed.account_id,
    selection: { type: "smart", kind: "recent" },
    viewMode: "all",
    contentMode: "browser",
  });
  useUiStore.getState().selectArticle(article.id);
  render(<Reader current={article} />, { wrapper });

  expect(viewport().scrollTop).toBe(0);
  act(() => useUiStore.getState().closeBrowser());
  expect(viewport().scrollTop).toBe(225);
});

it("opens from the top when the article has no saved reading position", () => {
  saveReadingPosition({
    version: 1,
    accountId: feed.account_id,
    articleId: "another-article",
    selection: { type: "smart", kind: "recent" },
    viewMode: "all",
    retained: false,
    anchor: { block: 1, fingerprint: 1, fraction: 0, gap: 0 },
  });
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  expect(viewport().scrollTop).toBe(0);
});

it("opens from the top without error when the saved paragraph no longer exists", () => {
  const { wrapper } = createQueryWrapper();
  const first = render(<Reader current={article} />, { wrapper });
  scrollAndSave();
  first.unmount();

  const changed = { ...article, content_sanitized: "<p>Unrelated</p><p>Other text</p>" };
  selectRecentViewAndArticle();
  render(<Reader current={changed} />, { wrapper });

  expect(viewport().scrollTop).toBe(0);
  expect(useUiStore.getState().toastMessage).toBeNull();
});

it("does not restore a saved position that belongs to another account", () => {
  saveReadingPosition({
    version: 1,
    accountId: "another-account",
    articleId: article.id,
    selection: { type: "smart", kind: "recent" },
    viewMode: "all",
    retained: false,
    anchor: { block: 1, fingerprint: 1, fraction: 0.125, gap: 0 },
  });
  const { wrapper } = createQueryWrapper();
  render(<Reader current={article} />, { wrapper });
  expect(viewport().scrollTop).toBe(0);
});

it("keeps the in-session scroll position instead of the saved paragraph", () => {
  saveReadingPosition({
    version: 1,
    accountId: feed.account_id,
    articleId: article.id,
    selection: { type: "smart", kind: "recent" },
    viewMode: "all",
    retained: false,
    anchor: { block: 1, fingerprint: 1, fraction: 0.125, gap: 0 },
  });
  const other = { ...article, id: "other-article" };
  useUiStore.getState().selectArticle(other.id);
  const { wrapper } = createQueryWrapper();
  const { rerender } = render(<SwitchingReader current={other} />, { wrapper });
  useUiStore.getState().setArticleReaderScrollPosition(article.id, 40);
  act(() => useUiStore.getState().selectArticle(article.id));
  rerender(<SwitchingReader current={article} />);
  expect(viewport().scrollTop).toBe(40);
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
  expect(readReadingPosition()).toBeNull();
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

it("ignores a malformed save and programmatic movement but commits a keyboard scroll when it settles", () => {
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
  expect(readReadingPosition()).toBeNull();
  scrollArticleContentByViewport(1, "keyboard");
  fireEvent.scroll(reader);
  fireEvent(window, new Event("pagehide"));
  expect(readReadingPosition()?.anchor).toMatchObject({ block: 1, fraction: 0.5 });
});

it("does not move back to the anchor after focus leaves it, or save a layout shift during a stationary drag", () => {
  const { wrapper } = createQueryWrapper();
  const first = render(<Reader current={article} />, { wrapper });
  const position = scrollAndSave();
  first.unmount();

  selectRecentViewAndArticle();
  render(<Reader current={article} />, { wrapper });
  const reader = viewport();
  expect(reader.scrollTop).toBe(225);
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
