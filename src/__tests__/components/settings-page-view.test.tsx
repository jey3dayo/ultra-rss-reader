import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { SettingsPageView } from "@/components/settings/settings-page-view";
import {
  SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DETAIL_MAX_WIDTH_CLASS,
} from "@/components/settings/shared/settings-surface";

describe("SettingsPageView", () => {
  it("keeps the title fixed above the settings content scroll area", () => {
    const { container } = render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "general",
            heading: "Language",
            controls: [
              {
                id: "language",
                type: "select",
                name: "language",
                label: "Language",
                value: "system",
                options: [
                  { value: "system", label: "Follow system" },
                  { value: "en", label: "English" },
                ],
                onChange: vi.fn(),
              },
            ],
            note: "Changes apply after restart.",
          },
        ]}
      />,
    );

    expect(screen.getByTestId("settings-page-root")).toHaveClass("flex", "h-full", "min-h-0");
    expect(screen.getByTestId("settings-content-header")).toHaveClass("min-h-[4rem]", "shrink-0");
    expect(screen.getByTestId("settings-content-scroll-area")).toHaveClass("h-full", "min-h-0");
    expect(screen.getByRole("heading", { level: 2, name: "General" })).toHaveClass(
      "text-[color:var(--settings-shell-content-title)]",
    );
    expect(screen.getByTestId("settings-content-header")).toHaveAttribute(
      "style",
      expect.stringContaining("background-color: var(--settings-shell-content-header)"),
    );
    expect(container.querySelector('[data-surface-card="section"]')).toBeNull();
    expect(screen.getByRole("heading", { name: "Language" })).toHaveClass("mb-2.5");
    expect(screen.getByText("Changes apply after restart.")).toHaveClass("mt-1.5");
    expect(screen.getByRole("combobox", { name: "Language" })).toHaveClass("w-full");
  });

  it("uses the full content pane width for single-section pages", () => {
    render(
      <SettingsPageView
        title="Info"
        sections={[
          {
            id: "about",
            heading: "About",
            controls: [{ id: "version", type: "info", label: "Version", value: "0.70.5" }],
          },
        ]}
      />,
    );

    const header = screen.getByTestId("settings-content-header");

    expect(header.firstElementChild).toHaveClass("w-full", "px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_DETAIL_MAX_WIDTH_CLASS);
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS);
    expect(screen.queryByTestId("settings-section-grid")).not.toBeInTheDocument();
  });

  it("keeps the header and body alignment identical when developer mode adds sections", () => {
    const developerModeSection = {
      id: "developer-mode",
      heading: "Developer mode",
      density: "compact" as const,
      controls: [
        { id: "dev-mode", type: "switch" as const, label: "Developer mode", checked: false, onChange: vi.fn() },
      ],
    };
    const browserSection = {
      id: "browser",
      heading: "Browser",
      controls: [
        { id: "browser-hud", type: "switch" as const, label: "Show layout HUD", checked: true, onChange: vi.fn() },
      ],
    };

    const { unmount } = render(<SettingsPageView title="Development" sections={[developerModeSection]} />);
    const singleHeaderClass = screen.getByTestId("settings-content-header").firstElementChild?.className;

    expect(screen.getByTestId("settings-content-header").firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(screen.getByTestId("settings-content-header").firstElementChild).not.toHaveClass(
      SETTINGS_DETAIL_MAX_WIDTH_CLASS,
    );
    expect(screen.getByTestId("settings-content-header").firstElementChild).not.toHaveClass(
      SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS,
    );

    unmount();
    render(<SettingsPageView title="Development" sections={[developerModeSection, browserSection]} />);

    const multiHeader = screen.getByTestId("settings-content-header").firstElementChild;
    expect(multiHeader?.className).toBe(singleHeaderClass);
    expect(multiHeader).not.toHaveClass(SETTINGS_DETAIL_MAX_WIDTH_CLASS);
    expect(multiHeader).not.toHaveClass(SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS);
    expect(screen.getByTestId("settings-section-grid-container")).toHaveClass("@container");
  });

  it("keeps multi-section pages full width with pane-edge header alignment", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "app",
            heading: "App",
            controls: [{ id: "show-unread", type: "switch", label: "Show unread", checked: true, onChange: vi.fn() }],
          },
          {
            id: "sync",
            heading: "Sync",
            controls: [
              { id: "sync-on-start", type: "switch", label: "Sync on startup", checked: true, onChange: vi.fn() },
            ],
          },
        ]}
      />,
    );

    const header = screen.getByTestId("settings-content-header");

    expect(header.firstElementChild).not.toHaveClass(SETTINGS_DETAIL_MAX_WIDTH_CLASS);
    expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
    expect(screen.getByTestId("settings-section-grid")).toBeInTheDocument();
    expect(screen.getByTestId("settings-section-grid-container")).toHaveClass("@container");
  });

  it("keeps the card surface when explicitly requested", () => {
    const { container } = render(
      <SettingsPageView
        title="General"
        sectionSurface="card"
        sections={[
          {
            id: "general",
            heading: "Language",
            controls: [
              {
                id: "language",
                type: "select",
                name: "language",
                label: "Language",
                value: "system",
                options: [{ value: "system", label: "Follow system" }],
                onChange: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    expect(container.querySelector('[data-surface-card="section"]')).not.toBeNull();
  });

  it("applies compositor-only entrance motion to sections that opt in", () => {
    render(
      <SettingsPageView
        title="Development"
        sections={[
          {
            id: "browser",
            heading: "Web Preview",
            motionPhase: "entering",
            controls: [
              {
                id: "browser-hud",
                type: "switch",
                label: "Show layout HUD",
                checked: true,
                onChange: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    const section = screen.getByRole("heading", { name: "Web Preview" }).closest("section");

    expect(section).toHaveClass("motion-content-swap");
    expect(section).toHaveAttribute("data-motion-phase", "entering");
  });

  it("renders read-only info rows without interactive controls", () => {
    render(
      <SettingsPageView
        title="Debug"
        sections={[
          {
            id: "credentials",
            heading: "Credentials",
            controls: [
              {
                id: "credentials-backend",
                type: "info",
                label: "Storage backend",
                value: "OS credential store",
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText("Storage backend")).toBeInTheDocument();
    expect(screen.getByText("OS credential store")).not.toHaveClass("font-serif", "font-mono");
    expect(screen.queryByRole("textbox", { name: "Storage backend" })).toBeNull();
  });

  it("lets settings switch labels wrap instead of crowding the toggle", () => {
    render(
      <SettingsPageView
        title="Reading"
        sections={[
          {
            id: "scroll",
            heading: "Scroll",
            controls: [
              {
                id: "scroll-to-top-on-change",
                type: "switch",
                label: "フィード切り替え時にトップへスクロール",
                checked: true,
                onChange: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText("フィード切り替え時にトップへスクロール")).toHaveClass("max-w-[24rem]");
    expect(screen.getByText("フィード切り替え時にトップへスクロール")).not.toHaveClass("sm:whitespace-nowrap");
  });

  it("stacks select rows in narrow grid columns so long labels never crowd the control", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "app",
            heading: "App",
            controls: [
              {
                id: "feed-refresh-interval",
                type: "select",
                name: "feed_refresh_interval",
                label: "フィードの更新間隔を変更する設定",
                value: "30m",
                options: [{ value: "30m", label: "30分" }],
                onChange: vi.fn(),
              },
            ],
          },
          {
            id: "sidebar",
            heading: "Sidebar",
            controls: [
              {
                id: "sidebar-visibility",
                type: "select",
                name: "sidebar_visibility",
                label: "Show unread articles in the navigation sidebar",
                value: "all",
                options: [{ value: "all", label: "All" }],
                onChange: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    for (const labelText of ["フィードの更新間隔を変更する設定", "Show unread articles in the navigation sidebar"]) {
      const label = screen.getByText(labelText);
      const rowContainer = label.closest("div.\\@container");

      expect(rowContainer).not.toBeNull();
      expect(rowContainer).toHaveClass("motion-contextual-surface", "border-b", "border-border/60");
      const rowGrid = rowContainer?.firstElementChild;
      expect(rowGrid).toHaveClass(
        "grid",
        "grid-cols-1",
        "@min-[28rem]:grid-cols-[minmax(0,1fr)_auto]",
        "@min-[28rem]:items-center",
      );
      expect(rowGrid).not.toHaveClass("lg:grid-cols-[minmax(0,1fr)_auto]");
      expect(label).toHaveClass("whitespace-nowrap", "@max-[28rem]:whitespace-normal", "@max-[28rem]:wrap-anywhere");
      const control = screen.getByRole("combobox", { name: labelText });
      expect(rowGrid).toContainElement(control);
      expect(rowGrid?.children[0]).toContainElement(label);
      expect(rowGrid?.children[1]).toContainElement(control);
      expect(rowGrid?.children[1]).toHaveClass(
        "min-w-0",
        "overflow-visible",
        "@min-[28rem]:flex",
        "@min-[28rem]:items-center",
        "@min-[28rem]:justify-end",
      );
    }
  });

  it("keeps compact select labels on one line while switch labels wrap", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "app",
            heading: "App",
            controls: [
              {
                id: "unread-badge",
                type: "select",
                name: "unread_badge",
                label: "未読バッジ",
                value: "dont_display",
                options: [{ value: "dont_display", label: "表示しない" }],
                onChange: vi.fn(),
              },
            ],
          },
          {
            id: "sync",
            heading: "Sync",
            controls: [
              {
                id: "sync-on-startup",
                type: "switch",
                label: "アプリ起動時に同期",
                checked: true,
                onChange: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText("未読バッジ")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("アプリ起動時に同期")).not.toHaveClass("whitespace-nowrap");
  });

  it("stacks long read-only info values so command text is not squeezed", () => {
    render(
      <SettingsPageView
        title="Debug"
        sections={[
          {
            id: "dev-data",
            heading: "Dev data seed",
            controls: [
              {
                id: "debug-dev-data-command",
                type: "info",
                label: "Command",
                value: "mise run app:dev:seed-from-prod",
                valueTone: "code",
              },
            ],
          },
        ]}
      />,
    );

    const command = screen.getByText("mise run app:dev:seed-from-prod");
    const row = command.parentElement?.parentElement;

    expect(row).not.toBeNull();
    expect(row).toHaveClass("lg:grid-cols-1", "lg:items-start");
    expect(command).toHaveClass("max-w-full", "text-left", "font-mono");
    expect(command).not.toHaveClass("text-right");
  });

  it("packs multiple settings sections into container-driven equal columns", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "app",
            heading: "App",
            controls: [
              {
                id: "language",
                type: "select",
                name: "language",
                label: "Language",
                value: "system",
                options: [{ value: "system", label: "Follow system" }],
                onChange: vi.fn(),
              },
            ],
          },
          {
            id: "sidebar",
            heading: "Sidebar",
            controls: [
              {
                id: "show-unread",
                type: "switch",
                label: "Show unread",
                checked: true,
                onChange: vi.fn(),
              },
            ],
          },
          {
            id: "sync",
            heading: "Sync",
            controls: [
              {
                id: "sync-on-start",
                type: "switch",
                label: "Sync on startup",
                checked: true,
                onChange: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    const grid = screen.getByTestId("settings-section-grid");
    expect(grid).toHaveClass("grid", "items-start", "gap-4", "@min-[45rem]:grid-cols-2");
    expect(grid).not.toHaveClass("xl:grid-cols-2", "md:grid-cols-2");
    expect(grid.parentElement).toHaveClass("@container");
    const columns = screen.getAllByTestId("settings-section-column");
    expect(columns).toHaveLength(2);
    expect(columns[0]).toHaveClass("grid", "min-w-0", "gap-4");
    expect(columns[1]).toHaveClass("grid", "min-w-0", "gap-4");
    expect(screen.getByRole("heading", { name: "App" }).parentElement?.parentElement).toBe(
      screen.getByRole("heading", { name: "Sync" }).parentElement?.parentElement,
    );
    expect(columns[0]).toContainElement(screen.getByRole("heading", { name: "App" }));
    expect(columns[1]).toContainElement(screen.getByRole("heading", { name: "Sidebar" }));
  });

  it("uses the shared labeled input row for text controls with inline actions", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onAction = vi.fn();

    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "profile",
            heading: "Profile",
            controls: [
              {
                id: "display-name",
                type: "text",
                name: "display_name",
                label: "Display name",
                value: "Main reader",
                placeholder: "Main reader",
                onChange,
                actionLabel: "Reset",
                actionAriaLabel: "Reset display name",
                onAction,
              },
            ],
          },
        ]}
      />,
    );

    const input = screen.getByRole("textbox", { name: "Display name" });
    expect(input).toHaveValue("Main reader");
    expect(input).toHaveClass("h-8", "touch:h-11", "flex-1");
    expect(input.closest("div.flex.w-full.min-w-0.flex-col.gap-2")).toHaveClass(
      "sm:max-w-[30rem]",
      "sm:flex-row",
      "sm:justify-end",
    );
    expect(input.id).toBeTruthy();
    expect(document.querySelector(`label[for="${input.id}"]`)).toHaveTextContent("Display name");

    const action = screen.getByRole("button", { name: "Reset display name" });
    expect(action).toHaveClass("h-8", "touch:h-11", "px-3");

    await user.clear(input);
    await user.type(input, "Reader");
    await user.click(action);

    expect(onChange).toHaveBeenCalled();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith("Main reader");
  });

  it("prefers explicit inline text action aria labels", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "profile",
            heading: "Profile",
            controls: [
              {
                id: "display-name",
                type: "text",
                name: "display_name",
                label: "Display name",
                value: "Main reader",
                onChange: vi.fn(),
                actionLabel: "Reset",
                actionAriaLabel: "Reset reader display name",
                onAction: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Reset reader display name" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset: Display name" })).toBeNull();
  });

  it("requires inline text actions to provide an explicit aria label at the view contract", () => {
    type TextControl = ComponentProps<typeof SettingsPageView>["sections"][number]["controls"][number];
    type InlineTextControl = Extract<TextControl, { type: "text"; actionLabel: string }>;

    const validInlineTextControl = {
      id: "display-name",
      type: "text",
      name: "display_name",
      label: "Display name",
      value: "Main reader",
      onChange: vi.fn(),
      actionLabel: "Reset",
      actionAriaLabel: "Reset display name",
      onAction: vi.fn(),
    } satisfies InlineTextControl;

    expect(validInlineTextControl.actionAriaLabel).toBe("Reset display name");
  });

  it("prefers explicit action row aria labels", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "history",
            heading: "History",
            controls: [
              {
                id: "clear-history",
                type: "action",
                label: "Recent history",
                actionLabel: "Clear",
                actionAriaLabel: "Clear recent history",
                onAction: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    const action = screen.getByRole("button", { name: "Clear recent history" });
    expect(action).toBeInTheDocument();
    expect(action).toHaveClass("h-8", "touch:h-11", "px-3");
    expect(screen.queryByRole("button", { name: "Clear: Recent history" })).toBeNull();
  });

  it("exposes semantic busy feedback for action rows", () => {
    render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "history",
            heading: "History",
            controls: [
              {
                id: "clear-history",
                type: "action",
                label: "Recent history",
                actionLabel: "Clear",
                actionLoading: true,
                actionLoadingLabel: "Clearing",
                actionAriaLabel: "Clear recent history",
                onAction: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    const action = screen.getByRole("button", { name: "Clear recent history" });

    expect(action).toBeDisabled();
    expect(action).toHaveAttribute("aria-busy", "true");
    expect(action).toHaveTextContent("Clearing");
  });

  it("disables inline text actions when the input or action is disabled", () => {
    const onAction = vi.fn();
    const baseControl = {
      id: "display-name",
      type: "text" as const,
      name: "display_name",
      label: "Display name",
      value: "Main reader",
      onChange: vi.fn(),
      actionLabel: "Reset",
      actionAriaLabel: "Reset display name",
      onAction,
    };

    const { rerender } = render(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "profile",
            heading: "Profile",
            controls: [{ ...baseControl, disabled: true, actionDisabled: false }],
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Reset display name" })).toBeDisabled();

    rerender(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "profile",
            heading: "Profile",
            controls: [{ ...baseControl, disabled: false, actionDisabled: true }],
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Reset display name" })).toBeDisabled();

    rerender(
      <SettingsPageView
        title="General"
        sections={[
          {
            id: "profile",
            heading: "Profile",
            controls: [{ ...baseControl, disabled: false, actionDisabled: false }],
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Reset display name" })).not.toBeDisabled();
  });
});
