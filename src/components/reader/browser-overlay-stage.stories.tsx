import type { Meta, StoryObj } from "@storybook/react-vite";
import { createRef } from "react";
import { fn } from "storybook/test";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import type { BrowserSurfaceIssue } from "@/lib/browser/browser-surface-issue";
import { BrowserOverlayChrome } from "./browser-overlay-chrome";
import { BrowserOverlayStage } from "./browser-overlay-stage";
import type {
  BrowserOverlayChromeController,
  BrowserOverlayLoadingFeedback,
  BrowserOverlayStageController,
  BrowserViewGeometry,
  BrowserViewSurfacePresentation,
} from "./browser-view.types";

function createGeometry(): BrowserViewGeometry {
  return {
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
        left: 24,
        top: 12,
      },
      action: {
        right: 24,
        top: 12,
        size: 44,
      },
    },
    diagnostics: {
      compact: false,
      top: 64,
    },
  };
}

function createPresentation(): BrowserViewSurfacePresentation {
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
  };
}

const retryableSurfaceIssue: BrowserSurfaceIssue = {
  kind: "failed",
  title: "Web Preview couldn't display this page.",
  description: "Try again or open the original page in your browser.",
  detail: "Navigation timed out while creating the embedded browser surface.",
  canRetry: true,
};

const runtimeUnavailableSurfaceIssue: BrowserSurfaceIssue = {
  kind: "runtime_unavailable",
  title: "Web Preview isn't available in this environment.",
  description:
    "The embedded preview requires the desktop app. You can still open the original page in your external browser.",
  detail: null,
  canRetry: false,
};

function createChromeController(overrides?: Partial<BrowserOverlayChromeController>): BrowserOverlayChromeController {
  return {
    browserState: {
      url: "https://example.com/article",
      can_go_back: true,
      can_go_forward: false,
      is_loading: true,
      load_generation: 1,
    },
    geometry: createGeometry(),
    handleCloseOverlay: fn(),
    handleGoBack: fn(async () => {}),
    handleGoForward: fn(async () => {}),
    handleReload: fn(async () => {}),
    handleOpenExternal: fn(async () => {}),
    handleCurrentPageLink: fn(async (action) => {
      await action("https://example.com/article");
    }),
    ...overrides,
  };
}

function createStageController(overrides?: Partial<BrowserOverlayStageController>): BrowserOverlayStageController {
  return {
    stageRef: createRef<HTMLDivElement>(),
    hostRef: createRef<HTMLDivElement>(),
    presentation: createPresentation(),
    geometry: createGeometry(),
    showLoadingState: true,
    loadingLabel: "Loading",
    loadingAccessibleLabel: "Loading Web Preview",
    activeSurfaceIssue: null,
    showDiagnostics: false,
    handleRetry: fn(),
    handleOpenOriginal: fn(async () => {}),
    ...overrides,
  };
}

type BrowserOverlayStageStoryProps = {
  chromeController?: BrowserOverlayChromeController;
  stageController?: BrowserOverlayStageController;
  presentation?: BrowserViewSurfacePresentation;
  closeWebPreviewLabel?: string;
  loadingFeedback?: BrowserOverlayLoadingFeedback | null;
};

function BrowserOverlayStageStory({
  chromeController = createChromeController(),
  stageController = createStageController(),
  presentation = createPresentation(),
  closeWebPreviewLabel = "Close WebView",
  loadingFeedback = null,
}: BrowserOverlayStageStoryProps) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--browser-overlay-shell)] text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: "var(--browser-overlay-shell-veil)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute z-[50] rounded-none border-b backdrop-blur-md"
        style={{
          left: `${chromeController.geometry.chromeRail.left}px`,
          right: `${chromeController.geometry.chromeRail.right}px`,
          top: `${chromeController.geometry.chromeRail.top}px`,
          height: `${chromeController.geometry.chromeRail.height}px`,
          backgroundImage: "var(--browser-overlay-rail)",
          borderColor: "var(--color-browser-overlay-rail-border)",
        }}
      />
      <BrowserOverlayChrome
        controller={chromeController}
        presentation={presentation}
        closeWebPreviewLabel={closeWebPreviewLabel}
        loadingFeedback={loadingFeedback}
      />
      <BrowserOverlayStage controller={stageController} />
    </div>
  );
}

const meta = {
  title: "Reader/Browser/BrowserOverlayStage",
  component: BrowserOverlayStageStory,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Browser overlay shell chrome and stage overlays. Use this to review shell-role framing separately from loading and issue state overlays.",
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="min-h-[320px] bg-background p-6 text-foreground dark:bg-[var(--browser-overlay-shell)]">
        <div className="relative h-[220px] overflow-hidden rounded-xl border border-border/35 bg-surface-1 dark:bg-surface-2">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    chromeController: createChromeController(),
    stageController: createStageController(),
    presentation: createPresentation(),
    closeWebPreviewLabel: "Close WebView",
  },
} satisfies Meta<typeof BrowserOverlayStageStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const SwitchingLoading: Story = {
  args: {
    stageController: createStageController({
      showLoadingState: false,
      loadingLabel: "Loading Winter greenhouse",
    }),
    loadingFeedback: {
      label: "Loading Winter greenhouse",
      accessibleLabel: "Loading Web Preview",
    },
  },
};

export const Loaded: Story = {
  args: {
    chromeController: createChromeController({
      browserState: {
        url: "https://example.com/article",
        can_go_back: true,
        can_go_forward: false,
        is_loading: false,
        load_generation: 1,
      },
    }),
    stageController: createStageController({
      showLoadingState: false,
    }),
  },
};

export const RetryableIssue: Story = {
  parameters: denseNarrowViewportParameters,
  args: {
    chromeController: createChromeController({
      browserState: {
        url: "https://example.com/article",
        can_go_back: false,
        can_go_forward: false,
        is_loading: false,
        load_generation: 1,
      },
    }),
    stageController: createStageController({
      showLoadingState: false,
      activeSurfaceIssue: retryableSurfaceIssue,
      showDiagnostics: true,
    }),
  },
};

export const RuntimeUnavailableIssue: Story = {
  args: {
    chromeController: createChromeController({
      browserState: null,
    }),
    stageController: createStageController({
      showLoadingState: false,
      activeSurfaceIssue: runtimeUnavailableSurfaceIssue,
      showDiagnostics: false,
    }),
  },
};
