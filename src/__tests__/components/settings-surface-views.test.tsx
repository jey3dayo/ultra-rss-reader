import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Copy } from "lucide-react";
import { describe, expect, it, vi } from "vite-plus/test";
import { ActionsSettingsView } from "@/components/settings/actions-settings-view";
import { AppearanceSettingsView } from "@/components/settings/appearance-settings-view";
import { GeneralSettingsView } from "@/components/settings/general-settings-view";
import { ReadingSettingsView } from "@/components/settings/reading-settings-view";
import {
  SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DETAIL_MAX_WIDTH_CLASS,
} from "@/components/settings/shared/settings-surface";

describe("Settings surface views", () => {
  it("renders general settings sections and delegates changes", async () => {
    const user = userEvent.setup();
    const onLanguageChange = vi.fn();
    const onOpenInBackgroundChange = vi.fn();

    render(
      <GeneralSettingsView
        title="General"
        sections={[
          {
            id: "language",
            heading: "Language",
            controls: [
              {
                id: "language",
                type: "select",
                name: "language",
                label: "Language",
                value: "system",
                options: [
                  { value: "system", label: "System default" },
                  { value: "en", label: "English" },
                ],
                onChange: onLanguageChange,
              },
            ],
          },
          {
            id: "browser",
            heading: "Browser",
            note: "Open links in the background when possible.",
            controls: [
              {
                id: "open-links-background",
                type: "switch",
                label: "Open links in background",
                checked: true,
                onChange: onOpenInBackgroundChange,
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "General" })).toBeInTheDocument();
    expect(screen.getByTestId("settings-content-header")).toHaveClass("min-h-[4rem]");
    expect(screen.getByTestId("settings-content-header")).toHaveClass("flex");
    expect(screen.getByTestId("settings-content-header")).toHaveClass("items-center");
    expect(screen.getByRole("heading", { level: 2, name: "General" })).toHaveClass(
      "text-[color:var(--settings-shell-content-title)]",
    );
    expect(screen.getByTestId("settings-content-header")).toHaveAttribute(
      "style",
      expect.stringContaining("background-color: var(--settings-shell-content-header)"),
    );
    expect(screen.getByTestId("settings-page-root")).toHaveClass("flex");
    expect(screen.getByTestId("settings-content-scroll-area")).toHaveClass("h-full");
    expect(screen.getByRole("combobox", { name: "Language" })).toHaveTextContent("System default");
    expect(screen.getByRole("combobox", { name: "Language" })).toHaveClass("w-full");
    expect(screen.getByText("Open links in the background when possible.")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Language" }));
    await user.click(await screen.findByRole("option", { name: "English" }));
    await user.click(screen.getByRole("switch", { name: "Open links in background" }));

    expect(onLanguageChange).toHaveBeenCalledWith("en");
    expect(onOpenInBackgroundChange).toHaveBeenCalledOnce();
    expect(onOpenInBackgroundChange.mock.calls[0]?.[0]).toBe(false);
  });

  it("renders appearance and reading settings as props-only sections", async () => {
    const user = userEvent.setup();
    const onThemeChange = vi.fn();
    const onDensityChange = vi.fn();
    const onDisplayPresetChange = vi.fn();

    const { rerender } = render(
      <AppearanceSettingsView
        title="Appearance"
        sections={[
          {
            id: "appearance-general",
            heading: "General",
            controls: [
              {
                id: "list-density",
                type: "select",
                name: "sidebar_density",
                label: "List density",
                value: "normal",
                options: [
                  { value: "compact", label: "Compact" },
                  { value: "normal", label: "Standard" },
                  { value: "spacious", label: "Spacious" },
                ],
                onChange: onDensityChange,
              },
              {
                id: "theme",
                type: "select",
                name: "theme",
                label: "Theme",
                value: "dark",
                options: [
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ],
                onChange: onThemeChange,
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Appearance" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "List density" })).toHaveTextContent("Standard");
    expect(screen.getByRole("combobox", { name: "Theme" })).toHaveTextContent("Dark");
    expect(screen.getByRole("combobox", { name: "Theme" })).toHaveClass("w-full");

    await user.click(screen.getByRole("combobox", { name: "List density" }));
    await user.click(await screen.findByRole("option", { name: "Spacious" }));
    await user.click(screen.getByRole("combobox", { name: "Theme" }));
    await user.click(await screen.findByRole("option", { name: "Light" }));

    expect(onDensityChange).toHaveBeenCalledWith("spacious");
    expect(onThemeChange).toHaveBeenCalledWith("light");

    rerender(
      <ReadingSettingsView
        title="Reading"
        sections={[
          {
            id: "reading-general",
            heading: "General",
            controls: [
              {
                id: "display-preset",
                type: "select",
                name: "display_preset",
                label: "Default display mode",
                value: "standard",
                options: [
                  { value: "standard", label: "Standard" },
                  { value: "preview", label: "Preview" },
                ],
                onChange: onDisplayPresetChange,
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Reading" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Default display mode" })).toHaveTextContent("Standard");
    expect(screen.getByRole("combobox", { name: "Default display mode" })).toHaveClass("w-full");
  });

  it("renders action service rows and delegates switch changes", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();

    render(
      <ActionsSettingsView
        title="Actions"
        heading="Services"
        toggleLabel="Show in toolbar"
        services={[
          {
            id: "copy-link",
            label: "Copy link",
            toggleAriaLabel: "Show Copy link in toolbar",
            icon: <Copy className="size-5" />,
            checked: true,
            onCheckedChange,
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Actions" })).toBeInTheDocument();
    const header = screen.getByTestId("settings-content-header");
    expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_DETAIL_MAX_WIDTH_CLASS);
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
    expect(screen.getByText("Copy link")).toBeInTheDocument();
    expect(screen.getByText("Copy link").closest(".motion-content-swap")).toHaveClass(
      "motion-content-swap",
      "motion-contextual-surface",
    );
    expect(screen.getByText("Show in toolbar")).toHaveClass("text-foreground-soft");
    const actionRow = screen.getByText("Copy link").closest(".motion-content-swap");
    const iconSurface = actionRow?.querySelector(".bg-surface-1\\/72");
    expect(iconSurface).toHaveClass("bg-surface-1/72", "text-foreground-soft");

    await user.click(screen.getByRole("switch", { name: "Show Copy link in toolbar" }));

    expect(onCheckedChange).toHaveBeenCalledWith(false);
  });
});
