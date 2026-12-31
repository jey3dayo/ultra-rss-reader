import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { describe, expect, it, vi } from "vite-plus/test";
import { CredentialStorageSectionView } from "@/components/settings/credential-storage-section-view";

type ViewProps = Parameters<typeof CredentialStorageSectionView>[0];

const baseProps: ViewProps = {
  heading: "Credentials",
  label: "Credential storage",
  description: "Where credentials are stored. Switching migrates them.",
  osKeychainLabel: "OS keychain (recommended)",
  localFileLabel: "Local file",
  devFileNotice: "API passwords use an unencrypted file. Cloudflare Access tokens use the OS keychain.",
  localFileWarning: "A local file is less secure than the OS keychain.",
  storage: "os_keychain",
  loaded: true,
  configurable: true,
  saving: false,
  onStorageChange: vi.fn(),
};

describe("CredentialStorageSectionView", () => {
  it("shows the local-file risk before switching away from the OS keychain", () => {
    render(<CredentialStorageSectionView {...baseProps} />, { wrapper: createWrapper() });

    expect(screen.getByRole("heading", { name: "Credentials" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Credential storage" })).toHaveTextContent("OS keychain (recommended)");
    expect(screen.getByText("Where credentials are stored. Switching migrates them.")).toBeInTheDocument();
    expect(screen.getByText(baseProps.localFileWarning)).toBeVisible();
  });

  it("shows the local-file warning when a local file is the storage target", () => {
    render(<CredentialStorageSectionView {...baseProps} storage="local_file" />, { wrapper: createWrapper() });

    expect(screen.getByRole("combobox", { name: "Credential storage" })).toHaveTextContent("Local file");
    expect(screen.getByText("A local file is less secure than the OS keychain.")).toBeInTheDocument();
  });

  it("renders nothing while the backend value is not loaded", () => {
    const { container } = render(<CredentialStorageSectionView {...baseProps} loaded={false} />, {
      wrapper: createWrapper(),
    });

    expect(container.firstChild).toBeNull();
  });

  it("shows the fixed development file instead of the stored preference when switching is unavailable", () => {
    render(<CredentialStorageSectionView {...baseProps} configurable={false} />, { wrapper: createWrapper() });

    expect(screen.getByText(baseProps.devFileNotice)).toBeVisible();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByText(baseProps.description)).not.toBeInTheDocument();
  });

  it("shows a switch failure as an alert inside the section", () => {
    render(<CredentialStorageSectionView {...baseProps} errorMessage="Failed to switch: keyring unavailable" />, {
      wrapper: createWrapper(),
    });

    const section = screen.getByRole("heading", { name: "Credentials" }).closest("section");
    if (!section) {
      throw new Error("expected the heading to be inside a section");
    }
    const alert = within(section).getByRole("alert");
    expect(alert).toHaveTextContent("Failed to switch: keyring unavailable");
    expect(alert).not.toHaveAttribute("aria-live");
    expect(alert).toHaveClass("border-state-danger-border", "bg-state-danger-surface");
    expect(within(alert).getByText("Failed to switch: keyring unavailable")).toHaveClass("text-sm", "leading-[1.5]");
    expect(within(section).queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows a load failure as an alert inside the section without the select", () => {
    render(
      <CredentialStorageSectionView
        {...baseProps}
        loaded={false}
        configurable={false}
        storage={null}
        loadErrorMessage="Couldn't load the credential storage setting."
      />,
      { wrapper: createWrapper() },
    );

    const section = screen.getByRole("heading", { name: "Credentials" }).closest("section");
    if (!section) {
      throw new Error("expected the heading to be inside a section");
    }
    expect(within(section).getByRole("alert")).toHaveTextContent("Couldn't load the credential storage setting.");
    expect(within(section).queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("shows an incomplete cleanup as a status, not an alert", () => {
    render(<CredentialStorageSectionView {...baseProps} cleanupNotice="Old storage could not be cleared." />, {
      wrapper: createWrapper(),
    });

    const section = screen.getByRole("heading", { name: "Credentials" }).closest("section");
    if (!section) {
      throw new Error("expected the heading to be inside a section");
    }
    expect(within(section).getByRole("status")).toHaveTextContent("Old storage could not be cleared.");
    expect(within(section).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows neither an alert nor a status when no failure or notice is given", () => {
    render(<CredentialStorageSectionView {...baseProps} />, { wrapper: createWrapper() });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("selects local_file and reports the change through onStorageChange", async () => {
    const user = userEvent.setup();
    const onStorageChange = vi.fn();

    render(<CredentialStorageSectionView {...baseProps} onStorageChange={onStorageChange} />, {
      wrapper: createWrapper(),
    });

    await user.click(screen.getByRole("combobox", { name: "Credential storage" }));
    await user.click(await screen.findByRole("option", { name: "Local file" }));

    expect(onStorageChange).toHaveBeenCalledTimes(1);
    expect(onStorageChange).toHaveBeenCalledWith("local_file");
  });
});
