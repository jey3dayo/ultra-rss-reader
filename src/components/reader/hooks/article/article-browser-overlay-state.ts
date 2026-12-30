export type OverlaySyncSnapshot = {
  articleId: string;
  articleUrl: string | null;
  show: boolean;
};

/**
 * Overlay lifecycle for the current article. `open` keeps `reopenSuppressed`
 * so an explicit close still blocks auto-reopen if the browser closes externally.
 */
export type BrowserOverlayPhase =
  | { kind: "closed" }
  | { kind: "open"; articleId: string; reopenSuppressed: boolean }
  | { kind: "suppressed"; articleId: string };

export type BrowserOverlayState = {
  phase: BrowserOverlayPhase;
  snapshot: OverlaySyncSnapshot | null;
};

export const INITIAL_BROWSER_OVERLAY_STATE: BrowserOverlayState = {
  phase: { kind: "closed" },
  snapshot: null,
};

export type BrowserOverlayEffect =
  | { kind: "none" }
  | { kind: "rememberFocus" }
  | { kind: "open"; articleUrl: string; rememberFocus: boolean }
  | { kind: "close" };

export type BrowserOverlayEvent =
  | {
      kind: "sync";
      articleId: string;
      articleUrl: string | null;
      shouldShowOverlay: boolean;
      isBrowserOpen: boolean;
      browserArticleId: string | null;
    }
  | { kind: "requestOpen"; articleId: string; articleUrl: string | null }
  | { kind: "requestClose"; articleId: string };

type OverlaySyncEvent = Extract<BrowserOverlayEvent, { kind: "sync" }>;

type ObservedOpen = {
  isBrowserOpen: boolean;
  browserArticleId: string | null;
  articleId: string;
};

type BrowserOverlayTransition = {
  state: BrowserOverlayState;
  effect: BrowserOverlayEffect;
};

const NO_EFFECT: BrowserOverlayEffect = { kind: "none" };

function isReopenSuppressed(phase: BrowserOverlayPhase): boolean {
  return phase.kind === "suppressed" || (phase.kind === "open" && phase.reopenSuppressed);
}

function reconcilePhase(phase: BrowserOverlayPhase, observed: ObservedOpen): BrowserOverlayPhase {
  if (observed.isBrowserOpen) {
    if (phase.kind === "open") {
      return phase;
    }
    if (phase.kind === "suppressed") {
      return { kind: "open", articleId: phase.articleId, reopenSuppressed: true };
    }
    return {
      kind: "open",
      articleId: observed.browserArticleId ?? observed.articleId,
      reopenSuppressed: false,
    };
  }
  if (phase.kind === "open") {
    return phase.reopenSuppressed ? { kind: "suppressed", articleId: phase.articleId } : { kind: "closed" };
  }
  return phase;
}

function transitionSync(state: BrowserOverlayState, event: OverlaySyncEvent): BrowserOverlayTransition {
  const { articleId, articleUrl, shouldShowOverlay, isBrowserOpen, browserArticleId } = event;
  const previous = state.snapshot;
  const observed: ObservedOpen = { isBrowserOpen, browserArticleId, articleId };
  const staleOverlay = isBrowserOpen && browserArticleId !== articleId;
  const articleChanged =
    previous === null ? staleOverlay : previous.articleId !== articleId || previous.articleUrl !== articleUrl;
  const displayChanged = previous !== null && previous.show !== shouldShowOverlay;
  const nextSnapshot: OverlaySyncSnapshot = { articleId, articleUrl, show: shouldShowOverlay };

  if (previous !== null && !articleChanged && !displayChanged && !(staleOverlay && !shouldShowOverlay)) {
    return {
      state: { phase: reconcilePhase(state.phase, observed), snapshot: previous },
      effect: NO_EFFECT,
    };
  }

  if (!shouldShowOverlay) {
    const close = isBrowserOpen && (articleChanged || displayChanged || staleOverlay);
    if (close) {
      return {
        state: { phase: { kind: "closed" }, snapshot: nextSnapshot },
        effect: { kind: "close" },
      };
    }
    return {
      state: {
        phase: reconcilePhase({ kind: "closed" }, observed),
        snapshot: nextSnapshot,
      },
      effect: NO_EFFECT,
    };
  }

  const suppressed = isReopenSuppressed(state.phase);
  if (!articleUrl || (suppressed && !isBrowserOpen)) {
    return {
      state: { phase: reconcilePhase(state.phase, observed), snapshot: nextSnapshot },
      effect: NO_EFFECT,
    };
  }

  if (!articleChanged && isBrowserOpen) {
    return {
      state: { phase: reconcilePhase(state.phase, observed), snapshot: nextSnapshot },
      effect: NO_EFFECT,
    };
  }

  return {
    state: {
      phase: { kind: "open", articleId, reopenSuppressed: suppressed },
      snapshot: nextSnapshot,
    },
    effect: { kind: "open", articleUrl, rememberFocus: !isBrowserOpen },
  };
}

function transitionRequestOpen(
  state: BrowserOverlayState,
  event: Extract<BrowserOverlayEvent, { kind: "requestOpen" }>,
): BrowserOverlayTransition {
  if (!event.articleUrl) {
    return {
      state: { phase: { kind: "closed" }, snapshot: state.snapshot },
      effect: { kind: "rememberFocus" },
    };
  }
  return {
    state: {
      phase: { kind: "open", articleId: event.articleId, reopenSuppressed: false },
      snapshot: state.snapshot,
    },
    effect: { kind: "open", articleUrl: event.articleUrl, rememberFocus: true },
  };
}

function transitionRequestClose(
  state: BrowserOverlayState,
  event: Extract<BrowserOverlayEvent, { kind: "requestClose" }>,
): BrowserOverlayTransition {
  return {
    state: {
      phase: { kind: "suppressed", articleId: event.articleId },
      snapshot: state.snapshot,
    },
    effect: NO_EFFECT,
  };
}

export function transitionBrowserOverlay(
  state: BrowserOverlayState,
  event: BrowserOverlayEvent,
): BrowserOverlayTransition {
  switch (event.kind) {
    case "sync":
      return transitionSync(state, event);
    case "requestOpen":
      return transitionRequestOpen(state, event);
    case "requestClose":
      return transitionRequestClose(state, event);
  }
}
