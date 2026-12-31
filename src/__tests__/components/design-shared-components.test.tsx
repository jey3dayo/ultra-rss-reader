import { render, screen, within } from "@testing-library/react";
import { stubNavigatorPlatform } from "@tests/helpers/navigator-platform";
import { resetTauriRuntimeFlags, setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  ArticleFilterToggleButton,
  ControlChipButton,
  GradientSwitch,
  LabelChip,
  Link,
  NavRowButton,
  SectionHeading,
  WorkspaceHeader,
} from "@/design-system";
import { LAYER_POINTER_EVENT_CLASS_NAMES, WORKSPACE_HEADER_STACKING_CLASS_NAMES } from "@/lib/window/window-chrome";
import { usePlatformStore } from "@/stores/platform-store";

describe("Design-themed shared components", () => {
  afterEach(() => {
    resetTauriRuntimeFlags();
    usePlatformStore.setState({
      platform: {
        kind: "unknown",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: false,
          supports_native_browser_navigation: false,
          uses_dev_file_credentials: false,
        },
      },
      loaded: false,
      loadError: false,
      inFlightLoad: null,
    });
  });

  it("reserves space for mac traffic lights before platform info resolves", () => {
    const restorePlatform = stubNavigatorPlatform({ platform: "MacIntel" });
    setTauriRuntimePresent();

    try {
      usePlatformStore.setState({
        platform: {
          kind: "unknown",
          capabilities: {
            supports_reading_list: false,
            supports_background_browser_open: false,
            supports_runtime_window_icon_replacement: false,
            supports_native_browser_navigation: false,
            uses_dev_file_credentials: false,
          },
        },
        loaded: false,
        loadError: false,
        inFlightLoad: null,
      });

      render(
        <WorkspaceHeader
          eyebrow="Workspace"
          title="購読一覧"
          subtitle="subtitle"
          backLabel="戻る"
          onBack={() => {}}
          closeLabel="閉じる"
          onClose={() => {}}
        />,
      );

      expect(screen.getByTestId("workspace-header-body").parentElement).toHaveAttribute(
        "style",
        expect.stringContaining("background-color: var(--workspace-header-surface)"),
      );
      expect(screen.getByTestId("workspace-header-drag-region")).toHaveAttribute("data-tauri-drag-region");
    } finally {
      restorePlatform();
    }
  });

  it("applies warm editorial styling to section headings", () => {
    render(<SectionHeading>Appearance</SectionHeading>);

    expect(screen.getByRole("heading", { level: 3, name: "Appearance" })).toHaveClass(
      "text-[color:var(--section-heading-color)]",
    );
  });

  it("uses layered surfaces for navigation rows and chips", () => {
    render(
      <>
        <NavRowButton title="General settings" />
        <ControlChipButton pressed>Unread</ControlChipButton>
        <GradientSwitch checked={true} aria-label="Live preview" />
        <LabelChip tone="muted">Muted chip</LabelChip>
        <LabelChip>Neutral chip</LabelChip>
        <LabelChip tone="success" size="compact">
          Success chip
        </LabelChip>
        <LabelChip tone="warning">Warning chip</LabelChip>
        <LabelChip tone="danger">Danger chip</LabelChip>
      </>,
    );

    expect(screen.getByRole("button", { name: "General settings" })).toHaveClass(
      "motion-interactive-surface",
      "motion-contextual-surface",
      "select-none",
      "hover:bg-surface-2",
    );
    expect(screen.getByRole("button", { name: "Unread" })).toHaveClass(
      "motion-interactive-surface",
      "motion-contextual-surface",
      "select-none",
      "motion-reduce:transition-none",
      "bg-surface-2/88",
      "border-border/70",
      "data-[pressed]:bg-surface-4",
      "data-[pressed]:border-border-strong",
      "data-[pressed]:shadow-[var(--control-chip-pressed-shadow)]",
    );
    expect(screen.getByRole("button", { name: "Unread" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Unread" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Unread" })).toHaveAttribute("data-pressed");
    expect(screen.getByRole("switch", { name: "Live preview" })).toHaveClass(
      "bg-[linear-gradient(to_right,var(--gradient-switch-track-on)_35%,var(--gradient-switch-track-off)_65%)]",
      "[background-position:100%_0%]",
      "data-checked:[background-position:0%_0%]",
    );
    expect(screen.getByRole("switch", { name: "Live preview" })).toHaveClass(
      "shadow-[var(--gradient-switch-track-shadow)]",
      "motion-reduce:transition-none",
    );
    expect(screen.getByText("Muted chip")).toHaveAttribute("data-label-chip", "muted");
    expect(screen.getByText("Muted chip")).toHaveClass("text-foreground-soft", "motion-reduce:transition-none");
    expect(screen.getByText("Neutral chip")).toHaveAttribute("data-label-chip", "neutral");
    expect(screen.getByText("Success chip")).toHaveClass(
      "border-state-success-border",
      "bg-state-success-surface",
      "text-state-success-foreground",
      "px-2",
      "py-0.5",
    );
    expect(screen.getByText("Warning chip")).toHaveClass(
      "border-state-warning-border",
      "bg-state-warning-surface",
      "text-state-warning-foreground",
    );
    expect(screen.getByText("Danger chip")).toHaveClass(
      "border-state-danger-border",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
    );
  });

  it("preserves label chip semantic tone when callers override compact shape", () => {
    render(
      <LabelChip tone="warning" size="compact" className="rounded-md px-2">
        Warning override
      </LabelChip>,
    );

    expect(screen.getByText("Warning override")).toHaveAttribute("data-label-chip", "warning");
    expect(screen.getByText("Warning override")).toHaveClass(
      "border-state-warning-border",
      "bg-state-warning-surface",
      "text-state-warning-foreground",
    );
  });

  it("renders link as an anchor with the default subtle variant and merges caller classes", () => {
    render(
      <Link href="https://example.com" className="custom-link">
        Example
      </Link>,
    );

    const anchor = screen.getByRole("link", { name: "Example" });
    expect(anchor).toHaveAttribute("href", "https://example.com");
    expect(anchor).toHaveAttribute("data-link", "subtle");
    expect(anchor).toHaveClass("custom-link");
  });

  it("exposes the detail link variant", () => {
    render(
      <Link variant="detail" href="https://example.com">
        Detail
      </Link>,
    );

    expect(screen.getByRole("link", { name: "Detail" })).toHaveAttribute("data-link", "detail");
  });

  it("centralizes colored article filter toggle buttons", () => {
    render(
      <>
        <ArticleFilterToggleButton mode="unread" pressed value="unread" aria-label="Unread">
          Unread
        </ArticleFilterToggleButton>
        <ArticleFilterToggleButton mode="starred" pressed value="starred" aria-label="Starred">
          Starred
        </ArticleFilterToggleButton>
      </>,
    );

    expect(screen.getByRole("button", { name: "Unread" })).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:text-[var(--semantic-tone-unread-content-foreground)]",
    );
    expect(screen.getByRole("button", { name: "Unread" })).not.toHaveClass(
      "data-[pressed]:bg-[var(--semantic-tone-unread-surface)]",
    );
    expect(screen.getByRole("button", { name: "Starred" })).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:text-[var(--semantic-tone-starred-content-foreground)]",
    );
    expect(screen.getByRole("button", { name: "Starred" })).not.toHaveClass(
      "data-[pressed]:bg-[var(--semantic-tone-starred-surface)]",
    );
  });

  it("reserves space for mac traffic lights in workspace headers", () => {
    setTauriRuntimePresent();
    usePlatformStore.setState({
      platform: {
        kind: "macos",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });

    render(
      <WorkspaceHeader
        eyebrow="Workspace"
        title="購読一覧"
        subtitle="subtitle"
        backLabel="戻る"
        onBack={() => {}}
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    const backButton = screen.getByRole("button", { name: "戻る" });
    const closeButton = screen.getByRole("button", { name: "閉じる" });
    const titleGroup = screen.getByTestId("workspace-header-title-group");
    const topDragRegion = screen.getByTestId("workspace-header-top-row-drag-region");
    const titleGroupDragRegion = screen.getByTestId("workspace-header-title-group-drag-region");
    const topRow = screen.getByTestId("workspace-header-top-row");

    expect(backButton).toHaveClass(
      "bg-transparent",
      "text-(length:--font-size-sm)",
      "hover:bg-[var(--workspace-header-action-surface)]",
      "focus-visible:ring-2",
      "focus-visible:ring-focus-ring",
    );
    expect(backButton).not.toHaveClass("hover:bg-transparent");
    expect(screen.getByTestId("workspace-header-drag-region")).toHaveAttribute("data-tauri-drag-region");
    expect(screen.getByTestId("workspace-header-drag-region")).toHaveStyle({
      width: "72px",
    });
    expect(backButton).not.toHaveClass("rounded-full");
    expect(backButton).toHaveClass("size-9");
    expect(backButton).not.toHaveClass("size-7", "h-7", "w-7");
    expect(backButton).toHaveAttribute("aria-label", "戻る");
    expect(within(titleGroup).getByRole("button", { name: "戻る" })).toBeInTheDocument();
    expect(topRow).not.toHaveClass("absolute");
    expect(topDragRegion).toHaveAttribute("data-tauri-drag-region");
    expect(titleGroupDragRegion).toHaveAttribute("data-tauri-drag-region");
    expect(topDragRegion).not.toContainElement(closeButton);
    expect(titleGroupDragRegion).not.toContainElement(backButton);
    expect(screen.getByTestId("workspace-header-leading")).toHaveClass(LAYER_POINTER_EVENT_CLASS_NAMES.inert);
    expect(screen.getByTestId("workspace-header-actions")).toHaveClass(
      WORKSPACE_HEADER_STACKING_CLASS_NAMES.interactiveControl,
    );
    expect(closeButton).not.toHaveClass("pointer-events-none");
    expect(backButton).toHaveClass(
      WORKSPACE_HEADER_STACKING_CLASS_NAMES.interactiveControl,
      LAYER_POINTER_EVENT_CLASS_NAMES.interactive,
    );
    expect(screen.getByTestId("workspace-header-title-drag-content")).toHaveClass(
      LAYER_POINTER_EVENT_CLASS_NAMES.inert,
    );
  });

  it("moves desktop back navigation into the title row", () => {
    setTauriRuntimePresent();
    usePlatformStore.setState({
      platform: {
        kind: "macos",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });

    render(
      <WorkspaceHeader
        eyebrow="Workspace"
        title="購読一覧"
        subtitle="subtitle"
        backLabel="戻る"
        onBack={() => {}}
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    const titleGroup = screen.getByTestId("workspace-header-title-group");
    const actionsRow = screen.getByTestId("workspace-header-actions");
    const topRow = screen.getByTestId("workspace-header-top-row");
    const navigationRow = screen.getByTestId("workspace-header-navigation-row");

    expect(within(actionsRow).getByRole("button", { name: "閉じる" })).toBeInTheDocument();
    expect(within(titleGroup).getByText("Workspace")).toBeInTheDocument();
    expect(within(topRow).queryByRole("button", { name: "戻る" })).toBeNull();
    expect(within(navigationRow).getByRole("button", { name: "戻る" })).toBeInTheDocument();
    expect(within(titleGroup).getByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
  });

  it("offsets the desktop workspace title group away from the mac drag region", () => {
    setTauriRuntimePresent();
    usePlatformStore.setState({
      platform: {
        kind: "macos",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });

    render(
      <WorkspaceHeader
        eyebrow="Workspace"
        title="購読一覧"
        subtitle="subtitle"
        backLabel="戻る"
        onBack={() => {}}
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    expect(screen.getByTestId("workspace-header-title-group")).toHaveStyle({
      paddingLeft: "24px",
    });
  });

  it("keeps the standard horizontal padding on windows without a mac titlebar offset", () => {
    setTauriRuntimePresent();
    usePlatformStore.setState({
      platform: {
        kind: "windows",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });

    render(
      <WorkspaceHeader
        eyebrow="Workspace"
        title="購読一覧"
        subtitle="subtitle"
        backLabel="戻る"
        onBack={() => {}}
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    const headerRoot = screen.getByTestId("workspace-header-body").parentElement;
    const topRow = screen.getByTestId("workspace-header-top-row");
    const titleGroup = screen.getByTestId("workspace-header-title-group");

    expect(headerRoot).toHaveClass("py-1");
    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();
    expect(screen.getByTestId("workspace-header-navigation-row")).toBeInTheDocument();
    expect(within(topRow).getByText("Workspace")).toBeInTheDocument();
    expect(within(titleGroup).queryByText("Workspace")).toBeNull();
  });

  it("shows the eyebrow inline with the back action in browser preview mode", () => {
    render(
      <WorkspaceHeader
        eyebrow="Workspace"
        title="購読一覧"
        subtitle="subtitle"
        backLabel="戻る"
        onBack={() => {}}
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    const topRow = screen.getByTestId("workspace-header-top-row");
    const titleGroup = screen.getByTestId("workspace-header-title-group");

    expect(within(topRow).getByRole("button", { name: "戻る" })).toBeInTheDocument();
    expect(within(topRow).getByText("Workspace")).toHaveClass("motion-content-swap");
    expect(within(titleGroup).queryByText("Workspace")).toBeNull();
    expect(screen.queryByTestId("workspace-header-navigation-row")).toBeNull();
    expect(screen.getByRole("heading", { name: "購読一覧" })).toHaveClass("motion-content-swap");
  });

  it("keeps title, account name, and actions in one centered row for the single-row layout", () => {
    render(
      <WorkspaceHeader
        layout="single-row"
        title="購読一覧"
        subtitle="FreshRss"
        closeLabel="閉じる"
        onClose={() => {}}
        actions={<button type="button">フィードを追加</button>}
      />,
    );

    const body = screen.getByTestId("workspace-header-body");
    const leading = screen.getByTestId("workspace-header-leading");
    const actions = screen.getByTestId("workspace-header-actions");
    const titleGroup = screen.getByTestId("workspace-header-title-group");
    const subtitle = screen.getByTestId("workspace-header-subtitle-content");

    expect(body).toHaveClass("flex", "flex-wrap", "items-center", "justify-between");
    expect(body.children).toHaveLength(2);
    expect(body.children[0]).toBe(leading);
    expect(body.children[1]).toBe(actions);
    expect(actions).toHaveClass("ml-auto");
    expect(screen.queryByTestId("workspace-header-top-row")).toBeNull();
    expect(screen.queryByTestId("workspace-header-navigation-row")).toBeNull();
    expect(within(titleGroup).getByRole("heading", { name: "購読一覧" })).toHaveClass("shrink-0");
    expect(subtitle).toHaveTextContent("FreshRss");
    expect(within(subtitle).getByText("FreshRss")).toHaveAttribute("title", "FreshRss");
    expect(subtitle).toHaveClass("min-w-0", "truncate");
    expect(subtitle).toHaveClass(
      "@max-[24rem]/workspace-header:whitespace-normal",
      "@max-[24rem]/workspace-header:overflow-visible",
      "@max-[24rem]/workspace-header:wrap-anywhere",
    );
    expect(
      within(actions)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label") ?? button.textContent),
    ).toEqual(["フィードを追加", "閉じる"]);
  });

  it("keeps the single-row mac title clear of the 72px traffic-light reserve and exposes the clipped account tooltip", () => {
    setTauriRuntimePresent();
    usePlatformStore.setState({
      platform: {
        kind: "macos",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });

    render(
      <WorkspaceHeader
        layout="single-row"
        title="購読一覧"
        subtitle="FreshRss"
        closeLabel="閉じる"
        onClose={() => {}}
        actions={<button type="button">フィードを追加</button>}
      />,
    );

    const dragRegion = screen.getByTestId("workspace-header-drag-region");
    const rowDragRegion = screen.getByTestId("workspace-header-top-row-drag-region");
    const headerRoot = screen.getByTestId("workspace-header-body").parentElement;
    const leading = screen.getByTestId("workspace-header-leading");
    const actions = screen.getByTestId("workspace-header-actions");
    const closeButton = screen.getByRole("button", { name: "閉じる" });
    const subtitle = screen.getByTestId("workspace-header-subtitle-content");

    expect(dragRegion).toHaveAttribute("data-tauri-drag-region");
    expect(dragRegion).toHaveStyle({ width: "72px" });
    expect(rowDragRegion).toHaveAttribute("data-tauri-drag-region");
    // px-4 + pl-14 = 16 + 56 = 72px, and sm:px-5 + sm:pl-13 = 20 + 52 = 72px.
    expect(headerRoot).toHaveClass("px-4", "sm:px-5");
    expect(leading).toHaveClass("pl-14", "sm:pl-13");
    expect(leading.style.paddingLeft).toBe("");
    expect(leading).toHaveClass(LAYER_POINTER_EVENT_CLASS_NAMES.inert);
    expect(actions).toHaveClass(WORKSPACE_HEADER_STACKING_CLASS_NAMES.interactiveControl);
    expect(rowDragRegion).not.toContainElement(closeButton);
    expect(rowDragRegion).not.toContainElement(screen.getByRole("button", { name: "フィードを追加" }));
    expect(closeButton).not.toHaveClass("pointer-events-none");
    expect(subtitle).not.toHaveClass(LAYER_POINTER_EVENT_CLASS_NAMES.interactive);
    const subtitleLabel = within(subtitle).getByText("FreshRss");
    expect(subtitleLabel).toHaveClass(LAYER_POINTER_EVENT_CLASS_NAMES.interactive);
    expect(subtitleLabel).toHaveAttribute("title", "FreshRss");
    expect(subtitleLabel).toHaveAttribute("dir", "auto");
  });

  it("adds no mac chrome to the single-row layout on windows or browser", () => {
    setTauriRuntimePresent();
    usePlatformStore.setState({
      platform: {
        kind: "windows",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
      loaded: true,
      loadError: false,
      inFlightLoad: null,
    });

    const { unmount } = render(
      <WorkspaceHeader
        layout="single-row"
        title="購読一覧"
        subtitle="FreshRss"
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();
    expect(screen.queryByTestId("workspace-header-top-row-drag-region")).toBeNull();
    expect(screen.getByTestId("workspace-header-leading")).not.toHaveClass("pl-14", "sm:pl-13");
    expect(screen.getByTestId("workspace-header-subtitle-content")).not.toHaveClass("pointer-events-auto");
    expect(screen.getByText("FreshRss")).not.toHaveClass("pointer-events-none");
    expect(screen.getByText("FreshRss")).toHaveAttribute("title", "FreshRss");

    unmount();
    resetTauriRuntimeFlags();

    render(
      <WorkspaceHeader
        layout="single-row"
        title="購読一覧"
        subtitle="FreshRss"
        closeLabel="閉じる"
        onClose={() => {}}
      />,
    );

    expect(screen.queryByTestId("workspace-header-drag-region")).toBeNull();
    expect(screen.queryByTestId("workspace-header-top-row-drag-region")).toBeNull();
    expect(screen.getByTestId("workspace-header-leading")).not.toHaveClass("pl-14", "sm:pl-13");
    expect(screen.getByTestId("workspace-header-subtitle-content")).not.toHaveClass("pointer-events-auto");
    expect(screen.getByText("FreshRss")).not.toHaveClass("pointer-events-none");
    expect(screen.getByText("FreshRss")).toHaveAttribute("title", "FreshRss");
    expect(screen.getByTestId("workspace-header-body")).toHaveClass("flex-wrap");
  });
});
