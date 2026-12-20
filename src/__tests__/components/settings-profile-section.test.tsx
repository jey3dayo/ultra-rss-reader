import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsProfileSection } from "@/components/settings/settings-profile-section";

const noFailures = { exportProfile: null, importProfile: null };

describe("SettingsProfileSection", () => {
  it("always shows the privacy warning and delegates export and import through accessible controls", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    const onImport = vi.fn();
    const profileFile = new File(["{}"], "profile.json", { type: "application/json" });

    render(
      <SettingsProfileSection
        exporting={false}
        importing={false}
        actionFailures={noFailures}
        onExport={onExport}
        onImport={onImport}
      />,
    );

    expect(screen.getByRole("heading", { name: "Settings profile" })).toBeInTheDocument();
    expect(screen.getByText("Contains server URLs and usernames. Keep the file private.")).toBeInTheDocument();
    expect(
      screen.queryByText(/Export preferences, account skeletons, tags, and mute keywords/),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show settings profile details" }));
    expect(screen.getByText(/Export preferences, account skeletons, tags, and mute keywords/)).toBeInTheDocument();
    expect(onExport).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.upload(screen.getByLabelText("Choose settings profile JSON"), profileFile);

    expect(onExport).toHaveBeenCalledTimes(1);
    expect(onImport).toHaveBeenCalledWith(profileFile);
  });

  it("disables settings profile actions while a profile import is pending", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    const onImport = vi.fn();

    render(
      <SettingsProfileSection
        exporting={false}
        importing={true}
        actionFailures={noFailures}
        onExport={onExport}
        onImport={onImport}
      />,
    );

    const importingButton = screen.getByRole("button", { name: "Importing…" });
    const exportButton = screen.getByRole("button", { name: "Export" });
    const fileInput = screen.getByLabelText("Choose settings profile JSON");

    expect(importingButton).toBeDisabled();
    expect(importingButton).toHaveAttribute("aria-busy", "true");
    expect(exportButton).toBeDisabled();
    expect(fileInput).toBeDisabled();

    await user.click(exportButton);
    await user.upload(fileInput, new File(["{}"], "profile.json", { type: "application/json" }));

    expect(onExport).not.toHaveBeenCalled();
    expect(onImport).not.toHaveBeenCalled();
  });

  it("shows busy feedback and blocks settings profile actions while export is pending", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    const onImport = vi.fn();

    render(
      <SettingsProfileSection
        exporting={true}
        importing={false}
        actionFailures={noFailures}
        onExport={onExport}
        onImport={onImport}
      />,
    );

    const exportingButton = screen.getByRole("button", { name: "Exporting…" });
    const importButton = screen.getByRole("button", { name: "Import" });
    const fileInput = screen.getByLabelText("Choose settings profile JSON");

    expect(exportingButton).toBeDisabled();
    expect(exportingButton).toHaveAttribute("aria-busy", "true");
    expect(importButton).toBeDisabled();
    expect(fileInput).toBeDisabled();

    await user.click(exportingButton);
    await user.click(importButton);
    await user.upload(fileInput, new File(["{}"], "profile.json", { type: "application/json" }));

    expect(onExport).not.toHaveBeenCalled();
    expect(onImport).not.toHaveBeenCalled();
  });

  it("shows inline export and import errors in their own sections", () => {
    render(
      <SettingsProfileSection
        exporting={false}
        importing={false}
        actionFailures={{
          exportProfile: "Failed to export settings profile: permission denied",
          importProfile: "Failed to import settings profile: unsupported profile version",
        }}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />,
    );

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent("Failed to export settings profile: permission denied");
    expect(alerts[1]).toHaveTextContent("Failed to import settings profile: unsupported profile version");
  });
});
