import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { READER_CHROME_HEIGHT_PX } from "@/constants/ui-layout";
import { resolveBrowserViewerGeometry } from "@/lib/browser/browser-viewer-geometry";
import { BrowserOverlayChrome } from "./browser-overlay-chrome";
import type {
  BrowserOverlayChromeController,
  BrowserOverlayLoadingFeedback,
  BrowserOverlayToolbarAction,
  BrowserViewSurfacePresentation,
} from "./browser-view.types";

function createController(overrides?: Partial<BrowserOverlayChromeController>): BrowserOverlayChromeController {
  return {
    browserState: {
      url: "https://example.com/article",
      can_go_back: true,
      can_go_forward: false,
      is_loading: false,
      load_generation: 1,
    },
    geometry: resolveBrowserViewerGeometry({ scope: "main-stage", viewportWidth: 1024, diagnosticsVisible: false }),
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

function createPresentation(overrides?: Partial<BrowserViewSurfacePresentation>): BrowserViewSurfacePresentation {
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

type BrowserOverlayChromeStoryProps = {
  controller?: BrowserOverlayChromeController;
  presentation?: BrowserViewSurfacePresentation;
  closeWebPreviewLabel?: string;
  toolbarActions?: BrowserOverlayToolbarAction[];
  loadingFeedback?: BrowserOverlayLoadingFeedback | null;
};

function BrowserOverlayChromeStory({
  controller = createController(),
  presentation = createPresentation(),
  closeWebPreviewLabel = "Close WebView",
  toolbarActions,
  loadingFeedback = null,
}: BrowserOverlayChromeStoryProps) {
  return (
    <BrowserOverlayChrome
      controller={controller}
      presentation={presentation}
      closeWebPreviewLabel={closeWebPreviewLabel}
      toolbarActions={toolbarActions}
      loadingFeedback={loadingFeedback}
    />
  );
}

const meta = {
  title: "Reader/Browser/BrowserOverlayChrome",
  component: BrowserOverlayChromeStory,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="min-h-[220px] bg-background p-6 text-foreground dark:bg-[var(--browser-overlay-shell)]">
        <div className="relative h-[160px] overflow-hidden rounded-xl border border-border/35 bg-surface-1 dark:bg-surface-2">
          <div
            className="absolute inset-x-0 top-0 border-b"
            style={{
              height: READER_CHROME_HEIGHT_PX,
              backgroundImage: "var(--browser-overlay-rail)",
              borderColor: "var(--color-browser-overlay-rail-border)",
            }}
          />
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    controller: createController(),
    presentation: createPresentation(),
    closeWebPreviewLabel: "Close WebView",
  },
} satisfies Meta<typeof BrowserOverlayChromeStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {},
};

export const DisabledHistory: Story = {
  parameters: {
    docs: {
      description: {
        story:
          "Back and forward actions are disabled and read one tonal step quieter than the resting chrome; enabled chrome actions keep the shared press scale.",
      },
    },
  },
  args: {
    controller: createController({
      browserState: {
        url: "https://example.com/article",
        can_go_back: false,
        can_go_forward: false,
        is_loading: false,
        load_generation: 1,
      },
    }),
  },
};

export const Compact: Story = {
  args: {
    controller: createController({
      geometry: resolveBrowserViewerGeometry({ scope: "main-stage", viewportWidth: 640, diagnosticsVisible: false }),
    }),
  },
};

export const SwitchingLoading: Story = {
  args: {
    loadingFeedback: {
      label: "Loading Winter greenhouse",
      accessibleLabel: "Loading Web Preview",
    },
  },
};

export const SwitchingLoadingNarrowLongTitle: Story = {
  args: {
    controller: createController({
      geometry: resolveBrowserViewerGeometry({ scope: "main-stage", viewportWidth: 380, diagnosticsVisible: false }),
    }),
    loadingFeedback: {
      label: "Loading A very long article title that must truncate inside the toolbar without covering controls",
      accessibleLabel: "Loading Web Preview",
    },
  },
  render: (args) => (
    <div className="relative h-[160px] w-[380px] overflow-hidden rounded-xl border border-border/35 bg-surface-1">
      <div
        className="absolute inset-x-0 top-0 border-b"
        style={{
          height: READER_CHROME_HEIGHT_PX,
          backgroundImage: "var(--browser-overlay-rail)",
          borderColor: "var(--color-browser-overlay-rail-border)",
        }}
      />
      <BrowserOverlayChromeStory {...args} />
    </div>
  ),
};
