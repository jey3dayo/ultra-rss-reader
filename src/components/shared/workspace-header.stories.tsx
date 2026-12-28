import { Controls, Primary, Subtitle, Title } from "@storybook/addon-docs/blocks";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { fn } from "storybook/test";
import { setStoryTauriRuntimeMissing, setStoryTauriRuntimePresent } from "@/components/storybook/story-tauri-runtime";
import { Button } from "@/design-system";
import { usePlatformStore } from "@/stores/platform-store";
import { WorkspaceHeader, WorkspaceHeaderActionButton, type WorkspaceHeaderLayoutMode } from "./workspace-header";

type RuntimeMode = "browser" | "mac" | "windows";
type StoryActionsMode = "shortcut" | "add-feed";
type StoryWidth = "full" | "medium" | "narrow";

type WorkspaceHeaderStoryProps = {
  runtimeMode: RuntimeMode;
  layout: WorkspaceHeaderLayoutMode;
  actionsMode: StoryActionsMode;
  width: StoryWidth;
  eyebrow: string;
  title: string;
  subtitle: string;
  backLabel: string;
  closeLabel: string;
};

const runtimeCapabilities = {
  supports_reading_list: false,
  supports_background_browser_open: false,
  supports_runtime_window_icon_replacement: true,
  supports_native_browser_navigation: true,
  uses_dev_file_credentials: false,
};

function resetRuntimeMode() {
  setStoryTauriRuntimeMissing();
  window.__DEV_BROWSER_MOCKS__ = false;
  window.__ULTRA_RSS_BROWSER_MOCKS__ = false;
  usePlatformStore.setState(usePlatformStore.getInitialState());
}

function resolveRuntimeMode(runtimeMode: RuntimeMode | undefined): RuntimeMode {
  if (runtimeMode === "mac" || runtimeMode === "windows") {
    return runtimeMode;
  }

  return "browser";
}

function applyRuntimeMode(runtimeMode: RuntimeMode) {
  if (runtimeMode === "browser") {
    delete window.__TAURI_INTERNALS__;
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;
    usePlatformStore.setState({
      platform: {
        kind: "unknown",
        capabilities: runtimeCapabilities,
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });
    return;
  }

  setStoryTauriRuntimePresent();
  window.__DEV_BROWSER_MOCKS__ = false;
  window.__ULTRA_RSS_BROWSER_MOCKS__ = false;
  usePlatformStore.setState({
    platform: {
      kind: runtimeMode === "mac" ? "macos" : "windows",
      capabilities: runtimeCapabilities,
    },
    loaded: true,
    loadError: false,
    inFlightLoad: null,
  });
}

function WorkspaceHeaderStoryFrame({ runtimeMode, children }: { runtimeMode: RuntimeMode; children: ReactNode }) {
  // Storybook docs/controls can render once before effects run. Apply the
  // runtime mode synchronously so the first frame matches the selected mode.
  applyRuntimeMode(runtimeMode);

  useEffect(() => resetRuntimeMode, []);

  return <div className="min-h-[320px] bg-background text-foreground">{children}</div>;
}

function WorkspaceHeaderStory({
  runtimeMode,
  layout,
  actionsMode,
  width,
  eyebrow,
  title,
  subtitle,
  backLabel,
  closeLabel,
}: WorkspaceHeaderStoryProps) {
  const actions =
    actionsMode === "add-feed" ? (
      <Button type="button" variant="default" size="sm" onClick={fn()}>
        <Plus aria-hidden="true" className="size-3.5" />
        フィードを追加
      </Button>
    ) : (
      <WorkspaceHeaderActionButton type="button" presentation="text">
        ショートカット
      </WorkspaceHeaderActionButton>
    );

  const widthClassName =
    width === "narrow" ? "w-[360px] max-w-full" : width === "medium" ? "w-[520px] max-w-full" : undefined;

  return (
    <WorkspaceHeaderStoryFrame runtimeMode={resolveRuntimeMode(runtimeMode)}>
      <div className={widthClassName}>
        <WorkspaceHeader
          layout={layout === "single-row" ? "single-row" : "stacked"}
          eyebrow={eyebrow || undefined}
          title={title}
          subtitle={subtitle || undefined}
          backLabel={backLabel || undefined}
          onBack={fn()}
          closeLabel={closeLabel}
          onClose={fn()}
          actions={actions}
        />
      </div>
    </WorkspaceHeaderStoryFrame>
  );
}

const meta = {
  title: "Shared/Layout/WorkspaceHeader",
  component: WorkspaceHeaderStory,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    docs: {
      page: () => (
        <>
          <Title />
          <Subtitle>runtimeMode を切り替えて browser / mac / windows のヘッダー差分を確認します。</Subtitle>
          <Primary />
          <Controls />
        </>
      ),
    },
  },
  argTypes: {
    runtimeMode: {
      control: "inline-radio",
      options: ["browser", "mac", "windows"],
    },
    layout: {
      control: "inline-radio",
      options: ["stacked", "single-row"],
    },
    actionsMode: {
      control: "inline-radio",
      options: ["shortcut", "add-feed"],
    },
    width: {
      control: "inline-radio",
      options: ["full", "medium", "narrow"],
    },
  },
  args: {
    runtimeMode: "browser",
    layout: "stacked",
    actionsMode: "shortcut",
    width: "full",
    eyebrow: "TRIAGE",
    title: "購読一覧",
    subtitle: "動きの少ない購読を見直します。",
    backLabel: "戻る",
    closeLabel: "閉じる",
  },
} satisfies Meta<typeof WorkspaceHeaderStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const BrowserPreview: Story = {
  args: {
    runtimeMode: "browser",
  },
};

export const MacDesktop: Story = {
  args: {
    runtimeMode: "mac",
  },
};

export const WindowsDesktop: Story = {
  args: {
    runtimeMode: "windows",
  },
};

const subscriptionsArgs = {
  layout: "single-row",
  actionsMode: "add-feed",
  eyebrow: "",
  backLabel: "",
  title: "購読一覧",
  subtitle: "FreshRss",
  closeLabel: "閉じる",
} satisfies Partial<WorkspaceHeaderStoryProps>;

export const SubscriptionsBrowserPreview: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "browser",
  },
};

export const SubscriptionsMacDesktop: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "mac",
  },
};

export const SubscriptionsWindowsDesktop: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "windows",
  },
};

export const SubscriptionsLongAccountNameTruncated: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "windows",
    width: "medium",
    subtitle: "Very long account name for international research and reading teams",
  },
};

export const SubscriptionsNarrowLongJapanese: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "windows",
    width: "narrow",
    subtitle: "日本の技術コミュニティ向けに運営しているとても長いアカウント名",
  },
};

export const SubscriptionsNarrowLongEnglish: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "windows",
    width: "narrow",
    subtitle: "Very long account name for international research and reading teams",
  },
};

export const SubscriptionsNoAccount: Story = {
  args: {
    ...subscriptionsArgs,
    runtimeMode: "windows",
    subtitle: "",
  },
};
