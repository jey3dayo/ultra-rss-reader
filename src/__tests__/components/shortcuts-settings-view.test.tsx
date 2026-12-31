import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { ShortcutKeyButton, ShortcutsSettingsView } from "@/components/settings/shortcuts-settings-view";

describe("ShortcutsSettingsView", () => {
  it("passes explicit ref props from ShortcutKeyButton to the underlying button", () => {
    const buttonRef = createRef<HTMLButtonElement>();

    render(<ShortcutKeyButton ref={buttonRef}>J</ShortcutKeyButton>);

    expect(buttonRef.current).toBe(screen.getByRole("button", { name: "J" }));
  });

  it("uses the shared container-driven grid and omits an empty second column", () => {
    const category = (id: string, heading: string) => ({
      id,
      heading,
      items: [{ id: `${id}_item`, label: `${heading} item`, displayKey: "K", isRecording: false }],
    });
    const renderView = (categories: ReturnType<typeof category>[]) => (
      <ShortcutsSettingsView
        title="Shortcuts"
        conflictMessage={null}
        pressAKeyLabel="Press a key"
        resetAllLabel="Reset all to defaults"
        resetDisabled={false}
        onResetAll={vi.fn()}
        categories={categories}
      />
    );

    const { rerender } = render(renderView([category("navigation", "Navigation"), category("global", "Global")]));
    const grid = screen.getByTestId("shortcuts-settings-grid");
    expect(grid).toHaveClass("grid", "items-start", "gap-4", "@min-[45rem]:grid-cols-2");
    expect(grid.parentElement).toHaveClass("@container");
    const columns = screen.getAllByTestId("shortcuts-settings-column");
    expect(columns).toHaveLength(2);
    expect(columns[0]).toContainElement(screen.getByRole("heading", { name: "Navigation" }));
    expect(columns[1]).toContainElement(screen.getByRole("heading", { name: "Global" }));

    rerender(
      renderView([category("navigation", "Navigation"), category("global", "Global"), category("reading", "Reading")]),
    );
    const threeColumnGroups = screen.getAllByTestId("shortcuts-settings-column");
    expect(threeColumnGroups).toHaveLength(2);
    expect(threeColumnGroups[0]).toContainElement(screen.getByRole("heading", { name: "Navigation" }));
    expect(threeColumnGroups[0]).toContainElement(screen.getByRole("heading", { name: "Reading" }));
    expect(threeColumnGroups[1]).toContainElement(screen.getByRole("heading", { name: "Global" }));

    rerender(renderView([category("navigation", "Navigation")]));
    expect(screen.getAllByTestId("shortcuts-settings-column")).toHaveLength(1);
    expect(screen.getByTestId("shortcuts-settings-grid")).not.toHaveClass("@min-[45rem]:grid-cols-2");
    expect(screen.getByRole("heading", { name: "Navigation" })).toBeInTheDocument();
  });

  it("renders shortcut categories, conflicts, and static bindings", async () => {
    const user = userEvent.setup();
    const onStartRecording = vi.fn();

    render(
      <ShortcutsSettingsView
        title="Shortcuts"
        conflictMessage={{ id: "next_article", message: "Shortcut j is already used by Next article" }}
        pressAKeyLabel="Press a key"
        resetAllLabel="Reset all to defaults"
        resetDisabled={true}
        onResetAll={() => {}}
        categories={[
          {
            id: "navigation",
            heading: "Navigation",
            items: [
              {
                id: "next_article",
                label: "Next article",
                displayKey: "J",
                isRecording: false,
                resetDisabled: false,
                resetAriaLabel: "Reset Next article shortcut",
                onReset: vi.fn(),
                conflictLabel: "Already used",
                onStartRecording,
                onKeyDown: () => {},
              },
            ],
          },
          {
            id: "global",
            heading: "Global",
            items: [
              {
                id: "open_settings",
                label: "Open settings",
                displayKey: "⌘ ,",
                isLocked: true,
                isRecording: false,
                resetAriaLabel: "Reset Open settings shortcut",
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Shortcuts" })).toBeInTheDocument();
    expect(screen.getByText("Shortcut j is already used by Next article")).toHaveClass(
      "border-state-danger-border",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
    );
    expect(screen.getByRole("button", { name: "Next article: J" })).toHaveAccessibleDescription(/Already used/);
    expect(screen.getByText("⌘ ,")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset Open settings shortcut" })).toBeNull();
    expect(screen.getByRole("button", { name: "Next article: J" })).toHaveClass(
      "min-h-8",
      "border-state-danger-border",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
    );
    expect(screen.getByRole("button", { name: "Reset Next article shortcut" })).toHaveClass("size-8");
    expect(screen.getByRole("button", { name: "Reset all to defaults" })).toHaveClass("h-8", "touch:h-11", "px-3");
    expect(screen.getByRole("button", { name: "Reset all to defaults" })).not.toHaveClass("w-full");
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
    expect(screen.getByRole("button", { name: "Next article: J" })).not.toHaveClass("w-full");
    expect(screen.getByText("⌘ ,")).toHaveClass("min-h-8", "text-foreground-soft");

    await user.click(screen.getByRole("button", { name: "Next article: J" }));

    expect(onStartRecording).toHaveBeenCalledTimes(1);
    const resetButton = screen.getByRole("button", {
      name: "Reset all to defaults",
    });
    expect(resetButton).toBeDisabled();
    expect(resetButton).toHaveClass("h-8", "touch:h-11", "px-3");
    expect(resetButton).not.toHaveClass("min-h-11", "min-w-11");
  });

  it("only shows row reset for custom bindings and activates focused row reset from the keyboard", async () => {
    const user = userEvent.setup();
    const onResetDefault = vi.fn();
    const onResetCustom = vi.fn();

    render(
      <ShortcutsSettingsView
        title="Shortcuts"
        conflictMessage={null}
        pressAKeyLabel="Press a key"
        resetAllLabel="Reset all to defaults"
        resetDisabled={false}
        onResetAll={vi.fn()}
        categories={[
          {
            id: "navigation",
            heading: "Navigation",
            items: [
              {
                id: "next_article",
                label: "Next article",
                displayKey: "J",
                isRecording: false,
                resetDisabled: true,
                resetAriaLabel: "Reset Next article shortcut",
                onReset: onResetDefault,
              },
              {
                id: "prev_article",
                label: "Previous article",
                displayKey: "P",
                isRecording: false,
                resetDisabled: false,
                resetAriaLabel: "Reset Previous article shortcut",
                onReset: onResetCustom,
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Reset Next article shortcut" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset Next article shortcut" })).toHaveAttribute(
      "data-shortcut-reset-slot",
      "true",
    );
    const rowReset = screen.getByRole("button", {
      name: "Reset Previous article shortcut",
    });
    expect(rowReset).toBeEnabled();

    rowReset.focus();
    await user.keyboard("{Enter}");

    expect(onResetDefault).not.toHaveBeenCalled();
    expect(onResetCustom).toHaveBeenCalledTimes(1);
  });

  it("prefers explicit row reset aria labels", () => {
    render(
      <ShortcutsSettingsView
        title="Shortcuts"
        conflictMessage={null}
        pressAKeyLabel="Press a key"
        resetAllLabel="Reset all to defaults"
        resetDisabled={false}
        onResetAll={vi.fn()}
        categories={[
          {
            id: "navigation",
            heading: "Navigation",
            items: [
              {
                id: "next_article",
                label: "Next article",
                displayKey: "J",
                isRecording: false,
                resetDisabled: false,
                resetAriaLabel: "Reset Next article shortcut",
                onReset: vi.fn(),
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Reset Next article shortcut" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset to defaults: Next article" })).toBeNull();
  });

  it("disables resets while recording without interfering with key capture", async () => {
    const user = userEvent.setup();
    const onStartRecording = vi.fn();
    const onRecordKeyDown = vi.fn();
    const onResetAll = vi.fn();
    const onResetRow = vi.fn();

    const { rerender } = render(
      <ShortcutsSettingsView
        title="Shortcuts"
        conflictMessage={null}
        pressAKeyLabel="Press a key"
        resetAllLabel="Reset all to defaults"
        resetDisabled={false}
        onResetAll={onResetAll}
        categories={[
          {
            id: "navigation",
            heading: "Navigation",
            items: [
              {
                id: "next_article",
                label: "Next article",
                displayKey: "J",
                isRecording: false,
                resetDisabled: false,
                resetAriaLabel: "Reset Next article shortcut",
                onReset: vi.fn(),
                onStartRecording,
                onKeyDown: onRecordKeyDown,
              },
            ],
          },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Next article: J" }));

    expect(onStartRecording).toHaveBeenCalledTimes(1);

    rerender(
      <ShortcutsSettingsView
        title="Shortcuts"
        conflictMessage={null}
        pressAKeyLabel="Press a key"
        resetAllLabel="Reset all to defaults"
        resetDisabled={false}
        onResetAll={onResetAll}
        categories={[
          {
            id: "navigation",
            heading: "Navigation",
            items: [
              {
                id: "next_article",
                label: "Next article",
                displayKey: "J",
                isRecording: true,
                resetDisabled: false,
                resetAriaLabel: "Reset Next article shortcut",
                onReset: onResetRow,
                onStartRecording,
                onKeyDown: onRecordKeyDown,
              },
            ],
          },
        ]}
      />,
    );

    const recordingButton = screen.getByRole("button", { name: "Next article: Press a key" });
    expect(recordingButton).not.toHaveClass("w-full");
    expect(recordingButton).toHaveClass("min-h-8");
    expect(recordingButton).toHaveClass("bg-ring/14");
    expect(recordingButton).toHaveAttribute("data-recording", "true");
    expect(recordingButton).toHaveClass("border-focus-ring");
    expect(screen.getByRole("button", { name: "Reset all to defaults" })).toBeDisabled();
    const recordingResetButton = screen.getByRole("button", { name: "Reset Next article shortcut" });
    expect(recordingResetButton).toBeDisabled();
    expect(recordingResetButton).toHaveAttribute("data-shortcut-reset-slot", "true");

    await waitFor(() => {
      expect(recordingButton).toHaveFocus();
    });

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "K",
        metaKey: true,
      }),
    );
    fireEvent.keyDown(recordingButton, {
      key: "K",
      metaKey: true,
    });
    await user.click(screen.getByRole("button", { name: "Reset all to defaults" }));
    await user.click(screen.getByRole("button", { name: "Reset Next article shortcut" }));

    expect(onRecordKeyDown).toHaveBeenCalledTimes(2);
    expect(onResetAll).not.toHaveBeenCalled();
    expect(onResetRow).not.toHaveBeenCalled();
  });
});
