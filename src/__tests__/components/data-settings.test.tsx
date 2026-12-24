import { Result } from "@praha/byethrow";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataSettings } from "@/components/settings/data-settings";
import { useUiStore } from "@/stores/ui-store";

const commands = vi.hoisted(() => ({
  getDatabaseInfo: vi.fn(),
  getCredentialStorage: vi.fn(),
  vacuumDatabase: vi.fn(),
  backupDatabase: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  getDatabaseInfo: commands.getDatabaseInfo,
  getCredentialStorage: commands.getCredentialStorage,
  setCredentialStorage: vi.fn(),
  vacuumDatabase: commands.vacuumDatabase,
  backupDatabase: commands.backupDatabase,
}));

const databaseInfo = Result.succeed({
  db_size_bytes: 2048,
  wal_size_bytes: 0,
  shm_size_bytes: 0,
  total_size_bytes: 2048,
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

async function renderDataSettings(onOpenSync = vi.fn()) {
  const { wrapper } = createQueryWrapper();
  render(<DataSettings onOpenSync={onOpenSync} />, { wrapper });
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Optimize" })).toBeEnabled();
  });
}

describe("DataSettings failures", () => {
  const showToast = vi.fn();

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({ showToast });
    commands.getDatabaseInfo.mockResolvedValue(databaseInfo);
    commands.getCredentialStorage.mockResolvedValue(Result.succeed({ storage: "local_file", configurable: false }));
    commands.vacuumDatabase.mockResolvedValue(databaseInfo);
    commands.backupDatabase.mockResolvedValue(Result.succeed(null));
  });

  it("calls the guarded sync navigation callback from the moved settings profile notice", async () => {
    const user = userEvent.setup();
    const onOpenSync = vi.fn();
    await renderDataSettings(onOpenSync);

    expect(getSection("Settings profile")).toHaveTextContent("Settings profile export and import moved to Sync.");

    await user.click(screen.getByRole("button", { name: "Open Sync" }));

    expect(onOpenSync).toHaveBeenCalledTimes(1);
  });

  it("keeps an optimize failure in the database section, not only in the toast", async () => {
    const user = userEvent.setup();
    commands.vacuumDatabase.mockResolvedValueOnce(userVisibleFailure("database is locked"));
    await renderDataSettings();

    await user.click(screen.getByRole("button", { name: "Optimize" }));

    expect(await within(getSection("Database")).findByRole("alert")).toHaveTextContent(
      "Optimization failed: database is locked",
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Optimization failed: database is locked", severity: "error" }),
    );
    expect(within(getSection("Backup and restore")).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears the optimize failure when the user optimizes again", async () => {
    const user = userEvent.setup();
    commands.vacuumDatabase.mockResolvedValueOnce(userVisibleFailure("database is locked"));
    await renderDataSettings();
    await user.click(screen.getByRole("button", { name: "Optimize" }));
    expect(await within(getSection("Database")).findByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Optimize" }));

    await waitFor(() => {
      expect(within(getSection("Database")).queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("keeps a backup failure in the backup section, not only in the toast", async () => {
    const user = userEvent.setup();
    commands.backupDatabase.mockResolvedValueOnce(userVisibleFailure("no space left on device"));
    await renderDataSettings();

    await user.click(screen.getByRole("button", { name: "Back up now" }));

    expect(await within(getSection("Backup and restore")).findByRole("alert")).toHaveTextContent(
      "Backup failed: no space left on device",
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Backup failed: no space left on device", severity: "error" }),
    );
    expect(within(getSection("Database")).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears the backup failure when the user backs up again", async () => {
    const user = userEvent.setup();
    commands.backupDatabase.mockResolvedValueOnce(userVisibleFailure("no space left on device"));
    await renderDataSettings();
    await user.click(screen.getByRole("button", { name: "Back up now" }));
    expect(await within(getSection("Backup and restore")).findByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back up now" }));

    await waitFor(() => {
      expect(within(getSection("Backup and restore")).queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("asks the user to retry a locked backup after the database is available", async () => {
    const user = userEvent.setup();
    commands.backupDatabase.mockResolvedValueOnce(
      Result.fail({
        type: "UserVisible",
        kind: "database_locked",
        message: "Failed to checkpoint WAL: database is busy",
      }),
    );
    await renderDataSettings();

    await user.click(screen.getByRole("button", { name: "Back up now" }));

    const alert = await within(getSection("Backup and restore")).findByRole("alert");
    expect(alert).toHaveTextContent("Wait for the database to become available, then try again.");
    expect(alert).not.toHaveTextContent("Failed to checkpoint WAL");
  });

  it("does not render a logs section or log directory action", async () => {
    await renderDataSettings();

    expect(screen.queryByRole("heading", { name: "Logs" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open log directory" })).not.toBeInTheDocument();
  });
});
