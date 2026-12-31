import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";

describe("SettingsLoadingActionButton", () => {
  it("marks the action busy and disables it while loading by default", () => {
    render(
      <SettingsLoadingActionButton loading={true} loadingLabel="Saving">
        Save
      </SettingsLoadingActionButton>,
    );

    const button = screen.getByRole("button", { name: "Saving" });

    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
  });

  it("renders the default spinner slot and loading label while loading", () => {
    render(
      <SettingsLoadingActionButton loading={true} loadingLabel="Checking">
        Check
      </SettingsLoadingActionButton>,
    );

    const button = screen.getByRole("button", { name: "Checking" });
    const spinner = button.querySelector("[data-slot='loading-spinner']");

    expect(spinner).not.toBeNull();
    expect(spinner).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByText("Check")).not.toBeInTheDocument();
  });

  it("delays only the visual feedback and restarts the delay for each action", () => {
    vi.useFakeTimers();
    try {
      const action = (loading: boolean) => (
        <SettingsLoadingActionButton loading={loading} loadingDelayMs={200} loadingLabel="Backing up">
          Back up now
        </SettingsLoadingActionButton>
      );
      const { rerender, unmount } = render(action(false));
      const button = screen.getByRole("button", { name: "Back up now" });

      rerender(action(true));
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("aria-busy", "true");
      expect(button).toHaveAccessibleName("Back up now");
      act(() => vi.advanceTimersByTime(100));
      rerender(action(false));
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute("aria-busy");

      rerender(action(true));
      act(() => vi.advanceTimersByTime(199));
      expect(button).toHaveAccessibleName("Back up now");
      act(() => vi.advanceTimersByTime(1));
      expect(button).toHaveAccessibleName("Backing up");
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("aria-busy", "true");

      rerender(action(false));
      expect(button).toHaveAccessibleName("Back up now");
      rerender(action(true));
      expect(button).toHaveAccessibleName("Back up now");
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the default label when no loading label is provided", () => {
    const { rerender } = render(<SettingsLoadingActionButton loading={false}>Save</SettingsLoadingActionButton>);

    const idleButton = screen.getByRole("button", { name: "Save" });
    expect(idleButton).not.toHaveAttribute("aria-busy");
    expect(idleButton).not.toBeDisabled();

    rerender(<SettingsLoadingActionButton loading={true}>Save</SettingsLoadingActionButton>);

    const loadingButton = screen.getByRole("button", { name: "Save" });
    expect(loadingButton).toHaveAttribute("aria-busy", "true");
    expect(loadingButton).toBeDisabled();
    expect(loadingButton.querySelector("[data-slot='loading-spinner']")).not.toBeNull();
  });

  it("keeps the loading action enabled when disabledWhenLoading is false", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <SettingsLoadingActionButton
        loading={true}
        loadingLabel="Refreshing"
        disabledWhenLoading={false}
        onClick={onClick}
      >
        Refresh
      </SettingsLoadingActionButton>,
    );

    const button = screen.getByRole("button", { name: "Refreshing" });

    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).not.toBeDisabled();

    await user.click(button);

    expect(onClick).toHaveBeenCalledOnce();
  });

  it("uses a custom loading spinner when provided", () => {
    render(
      <SettingsLoadingActionButton
        loading={true}
        loadingLabel="Publishing"
        spinner={<span data-testid="custom-spinner" aria-hidden="true" />}
      >
        Publish
      </SettingsLoadingActionButton>,
    );

    const button = screen.getByRole("button", { name: "Publishing" });

    expect(button.querySelector("[data-slot='loading-spinner']")).not.toBeInTheDocument();
    expect(screen.getByTestId("custom-spinner")).toBeInTheDocument();
  });

  it("updates a persistent success announcement without duplicating the button name", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    const { container, rerender } = render(
      <SettingsLoadingActionButton success={false} successLabel="Connection verified" onClick={onClick}>
        Check Connection
      </SettingsLoadingActionButton>,
    );

    const successAnnouncement = container.querySelector("[aria-live='polite']");
    expect(successAnnouncement).not.toBeNull();
    expect(successAnnouncement?.closest("button")).toBeNull();
    expect(successAnnouncement).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Check Connection" })).toHaveAccessibleName("Check Connection");

    rerender(
      <SettingsLoadingActionButton success={true} successLabel="Connection verified" onClick={onClick}>
        Check Connection
      </SettingsLoadingActionButton>,
    );

    const button = screen.getByRole("button", { name: "Connection verified" });

    expect(button).toHaveAccessibleName("Connection verified");
    expect(screen.getAllByRole("button", { name: "Connection verified" })).toHaveLength(1);
    expect(successAnnouncement).toHaveTextContent("Connection verified");
    expect(button).not.toBeDisabled();
    expect(button).toHaveClass(
      "border-state-success-border",
      "bg-state-success-surface",
      "text-state-success-foreground",
    );
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    await user.click(button);

    expect(onClick).toHaveBeenCalledOnce();
  });

  it("keeps loading feedback dominant when success is also requested", () => {
    render(
      <SettingsLoadingActionButton loading={true} loadingLabel="Checking" success={true} successLabel="Verified">
        Check Connection
      </SettingsLoadingActionButton>,
    );

    const button = screen.getByRole("button", { name: "Checking" });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector("[data-slot='loading-spinner']")).not.toBeNull();
    expect(button).not.toHaveClass("border-state-success-border");
  });
});
