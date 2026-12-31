import { cleanup, screen, within } from "@testing-library/react";
import { createWrapper } from "@tests/helpers/create-wrapper";
import {
  renderStory as renderStoryHelper,
  type StoryArgs,
  type StoryDecorator,
  type StoryLike,
  type StoryMeta,
} from "@tests/helpers/render-story";
import { storybookStoryExportRegistry } from "@tests/helpers/storybook-story-export-registry";
import { describe, expect, it } from "vite-plus/test";
import appToastMeta, { AllVariants as AppToastAllVariants } from "@/components/shared/app-toast-view.stories";
import copyableReadonlyFieldMeta, {
  Default as CopyableReadonlyFieldDefault,
  Disabled as CopyableReadonlyFieldDisabled,
} from "@/components/shared/copyable-readonly-field.stories";
import copyableReadonlyFieldListMeta, {
  CardSurface as CopyableReadonlyFieldListCardSurface,
  Plain as CopyableReadonlyFieldListPlain,
} from "@/components/shared/copyable-readonly-field-list.stories";
import formActionButtonsMeta, {
  Loading as FormActionButtonsLoading,
  LongLocalizedLabels as FormActionButtonsLongLocalizedLabels,
} from "@/components/shared/form-action-buttons.stories";
import gradientSwitchMeta, {
  SettingsRow as GradientSwitchSettingsRow,
  WithLabel as GradientSwitchWithLabel,
} from "@/components/shared/gradient-switch.stories";
import iconToolbarSurfaceButtonMeta, {
  ChromeVariantComparison,
} from "@/components/shared/icon-toolbar-surface-button.stories";
import labeledActionInputRowMeta, {
  WithTrailingAction as LabeledActionInputRowWithTrailingAction,
} from "@/components/shared/labeled-action-input-row.stories";
import labeledActionSelectRowMeta, {
  WithTrailingAction as LabeledActionSelectRowWithTrailingAction,
} from "@/components/shared/labeled-action-select-row.stories";
import labeledInputRowMeta, {
  Disabled as LabeledInputRowDisabled,
  InsideIconAction as LabeledInputRowInsideIconAction,
  InsideTextAction as LabeledInputRowInsideTextAction,
} from "@/components/shared/labeled-input-row.stories";
import labeledSelectRowMeta, { Open as LabeledSelectRowOpen } from "@/components/shared/labeled-select-row.stories";
import labeledSwitchRowMeta, { On as LabeledSwitchRowOn } from "@/components/shared/labeled-switch-row.stories";
import stackedInputFieldMeta, {
  Disabled as StackedInputFieldDisabled,
} from "@/components/shared/stacked-input-field.stories";
import stackedSelectFieldMeta from "@/components/shared/stacked-select-field.stories";
import workspaceHeaderMeta, {
  BrowserPreview as WorkspaceHeaderBrowserPreview,
  MacDesktop as WorkspaceHeaderMacDesktop,
  SubscriptionsBrowserPreview as WorkspaceHeaderSubscriptionsBrowserPreview,
  SubscriptionsLongAccountNameTruncated as WorkspaceHeaderSubscriptionsLongAccountNameTruncated,
  SubscriptionsMacDesktop as WorkspaceHeaderSubscriptionsMacDesktop,
  SubscriptionsNarrowLongEnglish as WorkspaceHeaderSubscriptionsNarrowLongEnglish,
  SubscriptionsNoAccount as WorkspaceHeaderSubscriptionsNoAccount,
  SubscriptionsWindowsDesktop as WorkspaceHeaderSubscriptionsWindowsDesktop,
  WindowsDesktop as WorkspaceHeaderWindowsDesktop,
} from "@/components/shared/workspace-header.stories";

const sharedStoryModules = import.meta.glob<unknown>("/src/components/shared/*.stories.tsx", {
  eager: true,
});

const requiredSharedStoryExportsByFilePath = {
  "/src/components/shared/app-toast-stack.stories.tsx": [
    "ToastStackBottomCollapsedCue",
    "ToastStackBottomPendingViewport",
    "ToastStackBrowserRailUngrouped",
    "ToastStackBrowserUpdateOperation",
    "ToastStackBrowserUpdateViewport",
    "ToastStackComparison",
    "ToastStackDockedRail",
    "ToastStackDockedRailLong",
    "ToastStackDockedRailRecoveryShort",
    "ToastStackDockedRailShort",
    "ToastStackExpandedScroll",
    "ToastStackInteraction",
    "ToastStackKeyboard",
    "ToastStackNonRailViewport",
    "ToastStackProtectedViewport",
    "ToastStackTopAnchoredViewport",
  ],
  "/src/components/shared/app-toast-view.stories.tsx": [
    "AllVariants",
    "BrowserRail",
    "BrowserRailScenarios",
    "Dark",
    "ErrorSeverity",
    "IndeterminateProgress",
    "Light",
    "MultiSentenceWarning",
    "NarrowLongContent",
    "NeutralSeverities",
    "Progress",
    "SeveritySingleAction",
    "SingleActionInformational",
    "UpdatePendingWithToast",
    "UpdateReadyDecision",
    "UpdateRestartPendingAfterSync",
    "UpdateRestarting",
    "WarningSeverity",
  ],
  "/src/components/shared/confirm-dialog-view.stories.tsx": [
    "Default",
    "DestructiveWithHold",
    "JapaneseFeedCount",
    "LongCopy",
    "PrivateLinkWarning",
    "PrivateLinkWarningJapanese",
    "FolderResetOrderConfirm",
    "SuccessTone",
    "WarningTone",
    "WithError",
  ],
  "/src/components/shared/copyable-readonly-field-list.stories.tsx": ["CardSurface", "Plain"],
  "/src/components/shared/copyable-readonly-field.stories.tsx": ["Default", "Disabled", "EmptyValue"],
  "/src/components/shared/destructive-confirm-dialog-view.stories.tsx": ["Default", "LongCopy", "Pending", "WithError"],
  "/src/components/shared/destructive-dialog-footer.stories.tsx": ["Default", "LongConfirmLabel", "Pending"],
  "/src/components/shared/edit-name-dialog-view.stories.tsx": ["FolderRename", "Loading"],
  "/src/components/shared/feed-url-row.stories.tsx": ["EmptyValue", "LinkedLabel", "LongUrl", "PlainLabel"],
  "/src/components/shared/form-action-buttons.stories.tsx": ["Default", "Disabled", "Loading", "LongLocalizedLabels"],
  "/src/components/shared/gradient-switch.stories.tsx": [
    "Disabled",
    "DisabledChecked",
    "Off",
    "On",
    "SettingsRow",
    "WithLabel",
  ],
  "/src/components/shared/icon-toolbar-surface-button.stories.tsx": ["ChromeVariantComparison", "Default"],
  "/src/components/shared/indeterminate-progress.stories.tsx": ["Default", "ToolbarPreview"],
  "/src/components/shared/labeled-action-input-row.stories.tsx": ["WithTrailingAction"],
  "/src/components/shared/labeled-action-select-row.stories.tsx": ["WithTrailingAction"],
  "/src/components/shared/labeled-control-row.stories.tsx": [
    "NarrowLongLabelHelp",
    "WithInput",
    "WithLabelHelp",
    "WithLongLabel",
    "WithSelect",
  ],
  "/src/components/shared/labeled-input-row.stories.tsx": [
    "Default",
    "Disabled",
    "InlineAction",
    "InsideIconAction",
    "InsideIconActionWithError",
    "InsideTextAction",
    "LongLabelActions",
    "LongLabelInsideAction",
  ],
  "/src/components/shared/labeled-select-row.stories.tsx": ["Default", "Disabled", "Open"],
  "/src/components/shared/labeled-switch-row.stories.tsx": ["Disabled", "Off", "On"],
  "/src/components/shared/nav-row-button.stories.tsx": ["Default", "Disabled", "SidebarSelected", "WithDescription"],
  "/src/components/shared/section-heading.stories.tsx": ["Default", "InSectionContext", "LongLabel"],
  "/src/components/shared/stacked-input-field.stories.tsx": ["Default", "Disabled"],
  "/src/components/shared/stacked-select-field.stories.tsx": ["Default", "Disabled"],
  "/src/components/shared/workspace-header.stories.tsx": [
    "BrowserPreview",
    "MacDesktop",
    "Playground",
    "SubscriptionsBrowserPreview",
    "SubscriptionsLongAccountNameTruncated",
    "SubscriptionsMacDesktop",
    "SubscriptionsNarrowLongEnglish",
    "SubscriptionsNarrowLongJapanese",
    "SubscriptionsNoAccount",
    "SubscriptionsWindowsDesktop",
    "WindowsDesktop",
  ],
} as const;

function renderStory<TArgs extends StoryArgs>(meta: StoryMeta<TArgs>, story: StoryLike<TArgs>) {
  return renderStoryHelper(meta, story);
}

function renderStoryWithWrapper<TArgs extends StoryArgs>(meta: StoryMeta<TArgs>, story: StoryLike<TArgs>) {
  return renderStoryHelper(meta, story, { wrapper: createWrapper() });
}

describe("Shared stories", () => {
  it("shows representative toast configurations together in the gallery", () => {
    renderStory(appToastMeta, AppToastAllVariants);
    const section = (name: string) => within(screen.getByRole("region", { name }));
    expect(section("Update ready · two actions").getAllByRole("button")).toHaveLength(2);
    expect(section("Restarting · no close").queryAllByRole("button")).toHaveLength(0);
    expect(section("Error · single action").getByRole("button", { name: "再試行" })).toBeInTheDocument();
    expect(section("Neutral · success, info, default").getAllByTestId("app-toast")).toHaveLength(3);
    expect(section("Pending with another toast").getAllByTestId("app-toast")).toHaveLength(2);
    expect(section("Browser rail · compact fixed").getByTestId("app-toast")).toHaveClass("fixed", "top-1");
    expect(section("Determinate progress").getByTestId("app-toast").querySelector(".bg-primary")).toHaveStyle({
      transform: "scaleX(0.43)",
    });
    expect(
      section("Indeterminate progress").getByTestId("app-toast").querySelector(".animate-indeterminate"),
    ).toBeInTheDocument();
  });
  it("keeps shared component stories registered with required coverage", () => {
    const sharedStoryFilePaths = Object.keys(sharedStoryModules).toSorted();
    const requiredSharedStoryFilePaths = Object.keys(requiredSharedStoryExportsByFilePath).toSorted();
    const registeredSharedStories = new Map(
      storybookStoryExportRegistry
        .filter((entry) => entry.filePath.startsWith("/src/components/shared/"))
        .map((entry) => [entry.filePath, entry.storyExportNames.toSorted()] as const),
    );

    expect(sharedStoryFilePaths).toEqual(requiredSharedStoryFilePaths);
    expect([...registeredSharedStories.keys()].toSorted()).toEqual(requiredSharedStoryFilePaths);

    for (const [filePath, requiredStoryExports] of Object.entries(requiredSharedStoryExportsByFilePath)) {
      expect(registeredSharedStories.get(filePath)).toEqual([...requiredStoryExports].toSorted());
    }
  });

  it("applies meta and story decorators when rendering stories", () => {
    const meta = {
      component: ({ label }: { label: string }) => <span>{label}</span>,
      args: { label: "Meta label" },
      decorators: [
        ((Story) => (
          <section data-testid="meta-decorator">
            <Story />
          </section>
        )) satisfies StoryDecorator<{ label: string }>,
      ],
    } satisfies StoryMeta<{ label: string }>;
    const story = {
      args: { label: "Story label" },
      decorators: [
        ((Story) => (
          <div data-testid="story-decorator">
            <Story />
          </div>
        )) satisfies StoryDecorator<{ label: string }>,
      ],
    } satisfies StoryLike<{ label: string }>;

    renderStory(meta, story);

    expect(screen.getByTestId("meta-decorator")).toContainElement(screen.getByTestId("story-decorator"));
    expect(screen.getByText("Story label")).toBeInTheDocument();
  });

  it("renders labeled field stories with their story-specific controls", async () => {
    renderStory(copyableReadonlyFieldMeta, CopyableReadonlyFieldDefault);
    expect(screen.getByRole("textbox", { name: "Feed URL" })).toHaveValue("https://example.com/feed.xml");
    expect(screen.getByRole("button", { name: "Copy feed URL" })).toBeInTheDocument();

    cleanup();
    renderStory(copyableReadonlyFieldMeta, CopyableReadonlyFieldDisabled);
    expect(screen.getByRole("textbox", { name: "Feed URL" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copy feed URL" })).toBeDisabled();

    cleanup();
    renderStory(copyableReadonlyFieldListMeta, CopyableReadonlyFieldListPlain);
    expect(screen.getByRole("textbox", { name: "Website URL" })).toHaveValue("https://example.com");
    expect(screen.getByRole("textbox", { name: "Feed URL" })).toHaveValue("https://example.com/feed.xml");

    cleanup();
    const { container } = renderStory(copyableReadonlyFieldListMeta, CopyableReadonlyFieldListCardSurface);
    expect(container.querySelector(".rounded-md.border.bg-card")).not.toBeNull();

    cleanup();
    renderStory(labeledActionInputRowMeta, LabeledActionInputRowWithTrailingAction);
    expect(screen.getByRole("textbox", { name: "Tag name" })).toHaveValue("News");
    expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();

    cleanup();
    renderStoryWithWrapper(labeledActionSelectRowMeta, LabeledActionSelectRowWithTrailingAction);
    expect(screen.getByRole("combobox", { name: "Mute scope" })).toHaveTextContent("Title");
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();

    cleanup();
    renderStory(labeledInputRowMeta, LabeledInputRowInsideIconAction);
    expect(screen.getByRole("textbox", { name: "Username" })).toHaveValue("ultra-reader");
    expect(screen.getByRole("button", { name: "Reset username" })).toBeInTheDocument();

    cleanup();
    renderStory(labeledInputRowMeta, LabeledInputRowInsideTextAction);
    expect(screen.getByRole("textbox", { name: "Feed or Site URL" })).toHaveAttribute(
      "placeholder",
      "https://example.com/feed.xml",
    );
    expect(screen.getByRole("button", { name: "Discover feed" })).toHaveClass("h-7", "touch:h-11", "min-w-20");

    cleanup();
    renderStory(labeledInputRowMeta, LabeledInputRowDisabled);
    expect(screen.getByRole("textbox", { name: "Server URL" })).toBeDisabled();

    cleanup();
    renderStoryWithWrapper(labeledSelectRowMeta, LabeledSelectRowOpen);
    expect(screen.getByRole("combobox", { name: "Account type" })).toHaveTextContent("FreshRSS");
    expect(screen.getByRole("option", { name: "Feedbin" })).toBeInTheDocument();

    cleanup();
    renderStory(labeledSwitchRowMeta, LabeledSwitchRowOn);
    expect(screen.getByRole("switch", { name: "Open links in background" })).toHaveAttribute("aria-checked", "true");
  });

  it("renders action and stacked field stories with their state variants", () => {
    renderStory(formActionButtonsMeta, FormActionButtonsLoading);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saving" })).toBeInTheDocument();

    cleanup();
    renderStory(formActionButtonsMeta, FormActionButtonsLongLocalizedLabels);
    expect(screen.getByRole("button", { name: "詳細な同期設定を破棄" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "変更内容を保存して同期を再開" })).toBeInTheDocument();

    cleanup();
    renderStory(stackedInputFieldMeta, StackedInputFieldDisabled);
    expect(screen.getByRole("textbox", { name: "Feed title" })).toBeDisabled();

    cleanup();
    renderStoryWithWrapper(stackedSelectFieldMeta, {});
    expect(screen.getByRole("combobox", { name: "Display mode" })).toHaveTextContent("Web Preview");
  });

  it("renders shared design utility stories with their comparison layouts", () => {
    renderStory(gradientSwitchMeta, GradientSwitchWithLabel);
    expect(screen.getByText("バックグラウンドでリンクを開く")).toBeInTheDocument();

    cleanup();
    renderStory(gradientSwitchMeta, GradientSwitchSettingsRow);
    expect(screen.getAllByRole("switch")).toHaveLength(3);

    cleanup();
    renderStory(iconToolbarSurfaceButtonMeta, ChromeVariantComparison);
    expect(screen.getByText("Default Surface")).toBeInTheDocument();
    expect(screen.getByText("Chrome Variant")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Close Web Preview|Web back/ })).toHaveLength(4);
  });

  it("renders workspace header stories for browser and desktop runtime modes", () => {
    renderStory(workspaceHeaderMeta, WorkspaceHeaderBrowserPreview);
    expect(screen.getByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "戻る" })).toBeInTheDocument();
    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderMacDesktop);
    expect(screen.getAllByRole("button", { name: "閉じる" }).length).toBeGreaterThan(0);
    expect(screen.getByTestId("workspace-header-drag-region")).toHaveAttribute("data-tauri-drag-region");

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderWindowsDesktop);
    expect(screen.getByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();
  });

  it("renders subscriptions single-row header stories for browser, mac, windows, and narrow labels", () => {
    renderStory(workspaceHeaderMeta, WorkspaceHeaderSubscriptionsBrowserPreview);
    expect(screen.getByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "フィードを追加" })).toBeInTheDocument();
    expect(screen.queryByTestId("workspace-header-navigation-row")).toBeNull();
    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderSubscriptionsMacDesktop);
    expect(screen.getByTestId("workspace-header-drag-region")).toHaveAttribute("data-tauri-drag-region");
    expect(screen.getByRole("button", { name: "フィードを追加" })).toBeInTheDocument();

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderSubscriptionsWindowsDesktop);
    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();
    expect(screen.getByRole("button", { name: "閉じる" })).toBeInTheDocument();

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderSubscriptionsLongAccountNameTruncated);
    expect(screen.getByTestId("workspace-header-subtitle-content")).toHaveClass("truncate");

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderSubscriptionsNarrowLongEnglish);
    expect(screen.getByText("Very long account name for international research and reading teams")).toHaveAttribute(
      "title",
      "Very long account name for international research and reading teams",
    );
    expect(screen.getByRole("button", { name: "フィードを追加" })).toBeInTheDocument();

    cleanup();
    renderStory(workspaceHeaderMeta, WorkspaceHeaderSubscriptionsNoAccount);
    expect(screen.queryByTestId("workspace-header-subtitle-content")).toBeNull();
    expect(screen.getByRole("button", { name: "閉じる" })).toBeInTheDocument();
  });
});
