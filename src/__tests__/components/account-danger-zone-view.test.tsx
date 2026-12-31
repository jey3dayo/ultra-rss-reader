import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { AccountDangerZoneView } from "@/components/settings/account-detail/danger-zone-view";

describe("AccountDangerZoneView", () => {
  it("shows a single data guidance notice with an open sync button and keeps delete separate", async () => {
    const user = userEvent.setup();
    const onRequestDelete = vi.fn();
    const onOpenSync = vi.fn();

    const { container } = render(
      <AccountDangerZoneView
        dataHeading="Data"
        dangerHeading="Danger Zone"
        deleteLabel="Delete account"
        onRequestDelete={onRequestDelete}
        dataNotice="Set up sync folders and transfer your subscription list or feed tags."
        openSyncLabel="Open Sync and data"
        onOpenSync={onOpenSync}
      />,
    );

    const dataSection = screen.getByRole("heading", { level: 3, name: "Data" }).closest("section");
    if (!dataSection) throw new Error("expected the data section to be rendered");
    expect(
      within(dataSection).getByText("Set up sync folders and transfer your subscription list or feed tags."),
    ).toBeVisible();
    expect(within(dataSection).queryByRole("button", { name: /OPML/ })).not.toBeInTheDocument();
    expect(within(dataSection).queryByTestId("opml-import-input")).not.toBeInTheDocument();

    await user.click(within(dataSection).getByRole("button", { name: "Open Sync and data" }));
    expect(onOpenSync).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("heading", { level: 3, name: "Danger Zone" })).toHaveClass("text-state-danger-foreground");
    const deleteButton = screen.getByRole("button", { name: "Delete account" });
    expect(deleteButton).toHaveAttribute("data-delete-button");
    await user.click(deleteButton);
    expect(onRequestDelete).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('[data-surface-card="section"]')).toHaveLength(0);
  });

  it("keeps delete visible but disabled when fallback state cannot identify the target", async () => {
    const user = userEvent.setup();
    const onRequestDelete = vi.fn();

    render(
      <AccountDangerZoneView
        dataHeading="Data"
        dangerHeading="Danger Zone"
        deleteLabel="Delete account"
        disabled={true}
        disabledReason="Account details failed to load. Delete is disabled until the account can be identified."
        onRequestDelete={onRequestDelete}
      />,
    );

    const deleteButton = screen.getByRole("button", { name: "Delete account" });
    const disabledReason = screen.getByText(
      "Account details failed to load. Delete is disabled until the account can be identified.",
    );
    expect(deleteButton).toBeDisabled();
    expect(deleteButton).toHaveAttribute("aria-describedby", disabledReason.id);
    await user.click(deleteButton);
    expect(onRequestDelete).not.toHaveBeenCalled();
  });

  it("hides the data guidance when no notice is provided", () => {
    render(
      <AccountDangerZoneView
        dataHeading="Data"
        dangerHeading="Danger Zone"
        deleteLabel="Delete account"
        onRequestDelete={vi.fn()}
      />,
    );

    const dataSection = screen.getByRole("heading", { level: 3, name: "Data" }).closest("section");
    if (!dataSection) throw new Error("expected the data section to be rendered");
    expect(within(dataSection).queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens sync settings once when first-run OPML focus is requested", () => {
    const onOpenSync = vi.fn();
    const renderView = (nextOnOpenSync: () => void) => (
      <AccountDangerZoneView
        dataHeading="Data"
        dangerHeading="Danger Zone"
        deleteLabel="Delete account"
        onRequestDelete={vi.fn()}
        focusOpmlImport
        focusOpmlAccountId="acc-local"
        onOpenSync={nextOnOpenSync}
      />
    );
    const { rerender } = render(renderView(onOpenSync));
    expect(onOpenSync).toHaveBeenCalledTimes(1);

    rerender(renderView(() => onOpenSync()));
    expect(onOpenSync).toHaveBeenCalledTimes(1);

    rerender(renderView(onOpenSync));
    expect(onOpenSync).toHaveBeenCalledTimes(1);
  });
});
