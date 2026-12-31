import { vi } from "vite-plus/test";
import type {
  BrowserOverlayChromeController,
  BrowserViewSurfacePresentation,
} from "@/components/reader/browser-view.types";

function browserState(canGoBack: boolean, canGoForward: boolean) {
  return {
    url: "https://example.com/article",
    can_go_back: canGoBack,
    can_go_forward: canGoForward,
    is_loading: false,
    load_generation: 1,
  };
}

export function createControllerWithBackHistory(canGoForward = false) {
  return createController({ browserState: browserState(true, canGoForward) });
}

export function createController(overrides?: Partial<BrowserOverlayChromeController>): BrowserOverlayChromeController {
  return {
    browserState: browserState(false, false),
    geometry: {
      compact: false,
      ultraCompact: false,
      chromeRail: {
        visible: true,
        left: 0,
        right: 0,
        top: 0,
        height: 56,
      },
      stage: {
        left: 0,
        top: 56,
        right: 0,
        bottom: 0,
      },
      host: {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
      },
      chrome: {
        visualHeaderHeight: 56,
        leadingSafeInset: 72,
        leading: {
          left: 72,
          top: 12,
        },
        action: {
          right: 16,
          top: 12,
          size: 44,
        },
      },
      diagnostics: {
        compact: false,
        top: 64,
      },
    },
    handleCloseOverlay: vi.fn(),
    handleGoBack: vi.fn(async () => {}),
    handleGoForward: vi.fn(async () => {}),
    handleReload: vi.fn(async () => {}),
    handleOpenExternal: vi.fn(async () => {}),
    handleCurrentPageLink: vi.fn(async (action) => {
      await action("https://example.com/article");
    }),
    ...overrides,
  };
}

export function createSurfacePresentation(
  overrides?: Partial<BrowserViewSurfacePresentation>,
): BrowserViewSurfacePresentation {
  return {
    leadingActionSurface: {
      compact: true,
      tone: "default",
    },
    actionButtonSurface: {
      compact: true,
      tone: "default",
    },
    stageSurface: {
      scope: "main-stage",
    },
    ...overrides,
  };
}
