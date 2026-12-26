import { Result } from "@praha/byethrow";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_PROFILE_IMPORT_MAX_BYTES } from "@/api/schemas/commands/settings-profile";
import { AppConfirmDialog } from "@/components/app-confirm-dialog";
import { SyncSettings } from "@/components/settings/sync-settings";
import { useUiStore } from "@/stores/ui-store";

const commands = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  exportSettingsProfileToFile: vi.fn(),
  importSettingsProfile: vi.fn(),
  previewSettingsProfileImport: vi.fn(),
  exportFeedTags: vi.fn(),
  importFeedTags: vi.fn(),
  previewFeedTagImport: vi.fn(),
  getLocalAccountSyncSettings: vi.fn(),
  setLocalAccountSyncSettings: vi.fn(),
  exportLocalAccountSyncOperations: vi.fn(),
  importLocalAccountSyncOperations: vi.fn(),
  getDatabaseInfo: vi.fn(),
  getCredentialStorage: vi.fn(),
  vacuumDatabase: vi.fn(),
  backupDatabase: vi.fn(),
  openLogDir: vi.fn(),
  showSaveDialog: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  listAccounts: commands.listAccounts,
  exportSettingsProfileToFile: commands.exportSettingsProfileToFile,
  importSettingsProfile: commands.importSettingsProfile,
  previewSettingsProfileImport: commands.previewSettingsProfileImport,
  exportFeedTags: commands.exportFeedTags,
  importFeedTags: commands.importFeedTags,
  previewFeedTagImport: commands.previewFeedTagImport,
  getLocalAccountSyncSettings: commands.getLocalAccountSyncSettings,
  setLocalAccountSyncSettings: commands.setLocalAccountSyncSettings,
  exportLocalAccountSyncOperations: commands.exportLocalAccountSyncOperations,
  importLocalAccountSyncOperations: commands.importLocalAccountSyncOperations,
  getDatabaseInfo: commands.getDatabaseInfo,
  getCredentialStorage: commands.getCredentialStorage,
  vacuumDatabase: commands.vacuumDatabase,
  backupDatabase: commands.backupDatabase,
  openLogDir: commands.openLogDir,
}));

vi.mock("@/lib/platform/save-dialog", () => ({
  showSaveDialog: commands.showSaveDialog,
}));

const profileImportResult = Result.succeed({
  accounts_created: 1,
  accounts_updated: 2,
  preferences_imported: 3,
  preferences_skipped: 0,
  tags_created: 0,
  tags_updated: 0,
  mute_keywords_created: 0,
  mute_keywords_skipped: 0,
});

function userVisibleFailure(message: string) {
  return Result.fail({ type: "UserVisible" as const, message });
}

function getSection(heading: string): HTMLElement {
  const section = screen.getByRole("heading", { name: heading }).closest("section");
  if (!section) {
    throw new Error(`expected heading "${heading}" to be inside a section`);
  }

  return section;
}

async function renderSyncSettings() {
  const localAccount = {
    ...createSampleAccounts()[0],
    id: "local",
    name: "Local fixture",
    kind: "Local",
    server_url: null,
  };
  commands.listAccounts.mockResolvedValue(Result.succeed([localAccount]));
  const { wrapper } = createQueryWrapper();
  render(
    <>
      <SyncSettings />
      <AppConfirmDialog />
    </>,
    { wrapper },
  );
  await screen.findAllByText("Local fixture");
}

describe("SyncSettings settings profile transfer", () => {
  const showToast = vi.fn();

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.clearAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({ showToast });
    commands.exportSettingsProfileToFile.mockResolvedValue(Result.succeed(null));
    commands.importSettingsProfile.mockResolvedValue(profileImportResult);
    commands.previewSettingsProfileImport.mockResolvedValue(profileImportResult);
    commands.getLocalAccountSyncSettings.mockResolvedValue(Result.succeed(null));
    commands.setLocalAccountSyncSettings.mockResolvedValue(Result.succeed(null));
    commands.exportLocalAccountSyncOperations.mockResolvedValue(Result.succeed({ operations_written: 0 }));
    commands.importLocalAccountSyncOperations.mockResolvedValue(Result.succeed(null));
    commands.showSaveDialog.mockResolvedValue("/tmp/profile.json");
    commands.getDatabaseInfo.mockResolvedValue(
      Result.succeed({ db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 }),
    );
    commands.getCredentialStorage.mockResolvedValue(Result.succeed({ storage: "os_keychain", configurable: true }));
    commands.vacuumDatabase.mockResolvedValue(
      Result.succeed({ db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 }),
    );
    commands.backupDatabase.mockResolvedValue(Result.succeed(null));
  });

  it("keeps a settings profile export failure in the settings profile section, not only in the toast", async () => {
    const user = userEvent.setup();
    commands.exportSettingsProfileToFile.mockResolvedValueOnce(userVisibleFailure("permission denied"));
    await renderSyncSettings();

    await user.click(screen.getByRole("button", { name: "Export" }));

    expect(await within(getSection("Backup and transfer")).findByRole("alert")).toHaveTextContent(
      "Failed to export settings profile: permission denied",
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed to export settings profile: permission denied", severity: "error" }),
    );
  });

  it("clears the export failure when the user exports again", async () => {
    const user = userEvent.setup();
    commands.exportSettingsProfileToFile.mockResolvedValueOnce(userVisibleFailure("permission denied"));
    await renderSyncSettings();
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(await within(getSection("Backup and transfer")).findByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => {
      expect(within(getSection("Backup and transfer")).queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("shows an info toast when the user cancels the export location picker", async () => {
    const user = userEvent.setup();
    commands.showSaveDialog.mockResolvedValueOnce(null);
    await renderSyncSettings();

    await user.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Export" })).toBeEnabled();
    });
    expect(commands.exportSettingsProfileToFile).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Settings profile export canceled", severity: "info" }),
    );
  });

  it("keeps a settings profile import failure in the settings profile section, not only in the toast", async () => {
    const user = userEvent.setup();
    commands.previewSettingsProfileImport.mockResolvedValueOnce(userVisibleFailure("unsupported profile version"));
    await renderSyncSettings();

    await user.upload(
      screen.getByLabelText("Choose settings profile JSON"),
      new File(['{"version":99}'], "profile.json", { type: "application/json" }),
    );

    expect(await within(getSection("Backup and transfer")).findByRole("alert")).toHaveTextContent(
      "Failed to import settings profile: unsupported profile version",
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Failed to import settings profile: unsupported profile version",
        severity: "error",
      }),
    );
  });

  it("clears the import failure on retry and waits for confirmation before applying", async () => {
    const user = userEvent.setup();
    commands.previewSettingsProfileImport.mockResolvedValueOnce(userVisibleFailure("unsupported profile version"));
    await renderSyncSettings();
    const profile = new File(['{"version":99}'], "profile.json", { type: "application/json" });
    await user.upload(screen.getByLabelText("Choose settings profile JSON"), profile);
    expect(await within(getSection("Backup and transfer")).findByRole("alert")).toBeInTheDocument();

    await user.upload(screen.getByLabelText("Choose settings profile JSON"), profile);

    const dialog = await screen.findByRole("dialog", { name: "Import" });
    expect(dialog).toHaveTextContent("Accounts: 1 added, 2 updated. Preferences applied: 3.");
    expect(commands.importSettingsProfile).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(commands.importSettingsProfile).not.toHaveBeenCalled();

    await user.upload(screen.getByLabelText("Choose settings profile JSON"), profile);
    await user.click(
      within(await screen.findByRole("dialog", { name: "Import" })).getByRole("button", { name: "Import" }),
    );

    await waitFor(() => {
      expect(within(getSection("Backup and transfer")).queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(commands.importSettingsProfile).toHaveBeenCalledWith('{"version":99}');
  });

  it("tells the user in plain words that an oversized settings file is too large to import", async () => {
    const user = userEvent.setup();
    await renderSyncSettings();

    await user.upload(
      screen.getByLabelText("Choose settings profile JSON"),
      new File(["a".repeat(SETTINGS_PROFILE_IMPORT_MAX_BYTES + 1)], "profile.json", { type: "application/json" }),
    );

    const alert = await within(getSection("Backup and transfer")).findByRole("alert");
    expect(alert).toHaveTextContent(
      "Failed to import settings profile: The file is too large. Choose a settings file of 1.0 MiB or less.",
    );
    expect(alert).not.toHaveTextContent("UTF-8");
    expect(commands.importSettingsProfile).not.toHaveBeenCalled();
  });
});
