import { describe, expect, it } from "vite-plus/test";
import {
  type BrowserOverlayEvent,
  type BrowserOverlayPhase,
  type BrowserOverlayState,
  INITIAL_BROWSER_OVERLAY_STATE,
  type OverlaySyncSnapshot,
  transitionBrowserOverlay,
} from "@/components/reader/hooks/article/article-browser-overlay-state";

const ARTICLE_A_URL = "https://example.com/a";
const ARTICLE_B_URL = "https://example.com/b";

const OPEN_A: OverlaySyncSnapshot = { articleId: "article-1", articleUrl: ARTICLE_A_URL, show: true };

type SyncEvent = Extract<BrowserOverlayEvent, { kind: "sync" }>;

function syncEvent(overrides: Partial<SyncEvent> = {}): BrowserOverlayEvent {
  return {
    kind: "sync",
    articleId: "article-1",
    articleUrl: ARTICLE_A_URL,
    shouldShowOverlay: true,
    isBrowserOpen: true,
    browserArticleId: "article-1",
    ...overrides,
  };
}

describe("article browser overlay state machine", () => {
  it("emits at most one overlay action and keeps the phase consistent", () => {
    const phases: BrowserOverlayPhase[] = [
      { kind: "closed" },
      { kind: "open", articleId: "article-1", reopenSuppressed: false },
      { kind: "open", articleId: "article-1", reopenSuppressed: true },
      { kind: "suppressed", articleId: "article-1" },
    ];
    const snapshots: (OverlaySyncSnapshot | null)[] = [
      null,
      OPEN_A,
      { articleId: "article-2", articleUrl: ARTICLE_B_URL, show: true },
      { articleId: "article-1", articleUrl: ARTICLE_A_URL, show: false },
    ];
    const events: BrowserOverlayEvent[] = [];
    for (const isBrowserOpen of [true, false]) {
      for (const browserArticleId of ["article-1", "article-2", null]) {
        for (const shouldShowOverlay of [true, false]) {
          for (const articleUrl of [ARTICLE_A_URL, null]) {
            events.push(syncEvent({ isBrowserOpen, browserArticleId, shouldShowOverlay, articleUrl }));
          }
        }
      }
    }
    events.push(
      { kind: "requestOpen", articleId: "article-1", articleUrl: ARTICLE_A_URL },
      { kind: "requestOpen", articleId: "article-1", articleUrl: null },
      { kind: "requestClose", articleId: "article-1" },
    );

    for (const phase of phases) {
      for (const snapshot of snapshots) {
        for (const event of events) {
          const { state, effect } = transitionBrowserOverlay({ phase, snapshot }, event);
          expect(["none", "rememberFocus", "open", "close"]).toContain(effect.kind);
          if (effect.kind === "close") {
            expect(state.phase).toEqual({ kind: "closed" });
          }
          if (effect.kind === "open") {
            expect(state.phase.kind).toBe("open");
            if (event.kind !== "requestClose") {
              expect(effect.articleUrl).toBe(event.articleUrl);
            }
          }
          if (state.phase.kind === "suppressed" && event.kind === "sync") {
            expect(event.isBrowserOpen).toBe(false);
          }
        }
      }
    }
  });

  it("closes a stale article overlay when preview is disabled", () => {
    const state: BrowserOverlayState = {
      phase: { kind: "open", articleId: "article-1", reopenSuppressed: false },
      snapshot: { articleId: "article-2", articleUrl: null, show: false },
    };
    const result = transitionBrowserOverlay(
      state,
      syncEvent({
        articleId: "article-2",
        articleUrl: null,
        shouldShowOverlay: false,
        isBrowserOpen: true,
        browserArticleId: "article-1",
      }),
    );

    expect(result.effect).toEqual({ kind: "close" });
    expect(result.state.phase).toEqual({ kind: "closed" });
  });

  it("preserves an intentionally opened same-article overlay when preview is disabled", () => {
    const state: BrowserOverlayState = {
      phase: { kind: "closed" },
      snapshot: { articleId: "article-1", articleUrl: ARTICLE_A_URL, show: false },
    };
    const result = transitionBrowserOverlay(
      state,
      syncEvent({ shouldShowOverlay: false, isBrowserOpen: true, browserArticleId: "article-1" }),
    );

    expect(result.effect).toEqual({ kind: "none" });
    expect(result.state.phase).toEqual({ kind: "open", articleId: "article-1", reopenSuppressed: false });
  });

  it("keeps a suppressed overlay closed across article changes while preview stays requested", () => {
    const state: BrowserOverlayState = {
      phase: { kind: "suppressed", articleId: "article-1" },
      snapshot: { articleId: "article-1", articleUrl: ARTICLE_A_URL, show: false },
    };
    const result = transitionBrowserOverlay(
      state,
      syncEvent({
        articleId: "article-2",
        articleUrl: ARTICLE_B_URL,
        shouldShowOverlay: true,
        isBrowserOpen: false,
        browserArticleId: null,
      }),
    );

    expect(result.effect).toEqual({ kind: "none" });
    expect(result.state.phase).toEqual({ kind: "suppressed", articleId: "article-1" });
  });

  it("clears suppression once preview is no longer requested", () => {
    const state: BrowserOverlayState = {
      phase: { kind: "suppressed", articleId: "article-1" },
      snapshot: { articleId: "article-1", articleUrl: ARTICLE_A_URL, show: true },
    };
    const result = transitionBrowserOverlay(
      state,
      syncEvent({ shouldShowOverlay: false, isBrowserOpen: false, browserArticleId: null }),
    );

    expect(result.effect).toEqual({ kind: "none" });
    expect(result.state.phase).toEqual({ kind: "closed" });
  });

  it("opens on first render with focus remembered, but preserves an existing same-article overlay", () => {
    const opened = transitionBrowserOverlay(
      INITIAL_BROWSER_OVERLAY_STATE,
      syncEvent({ isBrowserOpen: false, browserArticleId: null }),
    );
    expect(opened.effect).toEqual({ kind: "open", articleUrl: ARTICLE_A_URL, rememberFocus: true });
    expect(opened.state.phase).toEqual({ kind: "open", articleId: "article-1", reopenSuppressed: false });

    const preserved = transitionBrowserOverlay(
      INITIAL_BROWSER_OVERLAY_STATE,
      syncEvent({ isBrowserOpen: true, browserArticleId: "article-1" }),
    );
    expect(preserved.effect).toEqual({ kind: "none" });
    expect(preserved.state.phase).toEqual({ kind: "open", articleId: "article-1", reopenSuppressed: false });
  });

  it("switches the overlay to the next article without re-remembering focus", () => {
    const state: BrowserOverlayState = {
      phase: { kind: "open", articleId: "article-1", reopenSuppressed: false },
      snapshot: OPEN_A,
    };
    const result = transitionBrowserOverlay(
      state,
      syncEvent({
        articleId: "article-2",
        articleUrl: ARTICLE_B_URL,
        isBrowserOpen: true,
        browserArticleId: "article-1",
      }),
    );

    expect(result.effect).toEqual({ kind: "open", articleUrl: ARTICLE_B_URL, rememberFocus: false });
    expect(result.state.phase).toEqual({ kind: "open", articleId: "article-2", reopenSuppressed: false });
  });

  it("clears suppression on explicit open and restores it on explicit close", () => {
    const suppressed: BrowserOverlayState = {
      phase: { kind: "suppressed", articleId: "article-1" },
      snapshot: OPEN_A,
    };
    const opened = transitionBrowserOverlay(suppressed, {
      kind: "requestOpen",
      articleId: "article-1",
      articleUrl: ARTICLE_A_URL,
    });
    expect(opened.effect).toEqual({ kind: "open", articleUrl: ARTICLE_A_URL, rememberFocus: true });
    expect(opened.state.phase).toEqual({ kind: "open", articleId: "article-1", reopenSuppressed: false });

    const closed = transitionBrowserOverlay(opened.state, { kind: "requestClose", articleId: "article-1" });
    expect(closed.effect).toEqual({ kind: "none" });
    expect(closed.state.phase).toEqual({ kind: "suppressed", articleId: "article-1" });

    const reopen = transitionBrowserOverlay(closed.state, syncEvent({ isBrowserOpen: false, browserArticleId: null }));
    expect(reopen.effect).toEqual({ kind: "none" });
    expect(reopen.state.phase.kind).toBe("suppressed");
  });

  it("keeps suppression when an externally opened overlay closes without a display change", () => {
    const state: BrowserOverlayState = {
      phase: { kind: "open", articleId: "article-1", reopenSuppressed: true },
      snapshot: OPEN_A,
    };
    const result = transitionBrowserOverlay(state, syncEvent({ isBrowserOpen: false, browserArticleId: null }));

    expect(result.state.phase).toEqual({ kind: "suppressed", articleId: "article-1" });
  });
});
