import { Result } from "@praha/byethrow";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as commands from "@/api/tauri-commands";
import { ActionsSettings } from "@/components/settings/actions-settings";
import i18n from "@/lib/i18n";
import * as chrome from "@/lib/window/window-chrome";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

describe("ActionsSettings", () => {
  it("keeps the token masked, clears it after save, and confirms removal", async () => {
    const user = userEvent.setup();
    vi.spyOn(chrome, "hasTauriRuntime").mockReturnValue(true);
    vi.spyOn(commands, "hasRaindropToken").mockResolvedValue(Result.succeed(false));
    const save = vi.spyOn(commands, "setRaindropToken").mockResolvedValue(Result.succeed(null));
    const remove = vi.spyOn(commands, "removeRaindropToken").mockResolvedValue(Result.succeed(null));
    render(<ActionsSettings />);
    const input = await screen.findByLabelText("Test token");
    expect(input).toHaveAttribute("type", "password");
    await user.type(input, "dummy-token");
    await user.click(screen.getByRole("button", { name: "Save: Test token" }));
    expect(save).toHaveBeenCalledWith("dummy-token");
    expect(input).toHaveValue("");
    expect(screen.getByRole("button", { name: "Replace: Test token" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove token" }));
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      await useUiStore.getState().confirmDialog.onConfirm?.();
    });
    expect(remove).toHaveBeenCalledOnce();
    expect(screen.getByText("No token saved")).toBeVisible();
    useUiStore.getState().closeConfirm();
  });

  it("does not access the keyring in browser preview", () => {
    vi.spyOn(chrome, "hasTauriRuntime").mockReturnValue(false);
    const read = vi.spyOn(commands, "hasRaindropToken");
    render(<ActionsSettings />);
    expect(screen.getByText("Raindrop is available in the desktop app.")).toBeVisible();
    expect(read).not.toHaveBeenCalled();
  });

  beforeEach(async () => {
    await i18n.changeLanguage("en");
    usePreferencesStore.setState({ prefs: {}, loaded: true });
  });

  it("shows the toolbar label once above the switches and keeps switches named", async () => {
    const user = userEvent.setup();
    render(<ActionsSettings />);

    const copyLinkLabel = screen.getByText("Copy link");

    expect(screen.queryByText("Open Web Preview")).not.toBeInTheDocument();
    expect(copyLinkLabel).toBeInTheDocument();
    expect(copyLinkLabel).toHaveClass("text-[color:var(--form-row-label)]");
    expect(copyLinkLabel.closest(".grid")).toHaveClass("lg:grid-cols-[minmax(180px,220px)_minmax(0,1fr)]");
    expect(screen.getAllByText("Show in toolbar")).toHaveLength(1);
    const toggle = screen.getByRole("switch", { name: "Show in toolbar: Copy link" });
    expect(toggle).toBeInTheDocument();
    const external = screen.getByRole("switch", { name: "Show in toolbar: Open in external browser" });
    expect(external).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText("Share Menu")).not.toBeInTheDocument();

    await user.click(external);
    expect(external).toHaveAttribute("aria-checked", "false");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});
