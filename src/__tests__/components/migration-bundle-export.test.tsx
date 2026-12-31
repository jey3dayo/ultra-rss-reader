import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import i18n from "@tests/helpers/i18n-setup";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { MigrationBundleExport } from "@/components/settings/migration-bundle-export";

function fixture(response: () => unknown, kinds = ["Local", "FreshRss"]) {
  const recorder = createTauriMockCallRecorder((cmd) => {
    if (cmd === "list_accounts")
      return createSampleAccounts().map((account, index) => ({ ...account, kind: kinds[index] }));
    if (cmd === "export_migration_bundle") return response();
    return undefined;
  });
  setupTauriMocks(recorder.handler);
  const { wrapper } = createQueryWrapper();
  render(<MigrationBundleExport />, { wrapper });
  const button = () => screen.findByRole("button", { name: i18n.t("settings:migrationBundle.action") });
  const exports = () => recorder.calls.filter(({ cmd }) => cmd === "export_migration_bundle");
  return { user: userEvent.setup(), button, exports };
}

describe("migration bundle export", () => {
  afterEach(() => {
    teardownTauriMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows the privacy warning before sending only the selected account and reports skipped assignments", async () => {
    const deferred = createDeferred<unknown>();
    const { user, button, exports } = fixture(() => deferred.promise);
    const action = await button();
    expect(action).toHaveAccessibleDescription(/plain text/);
    expect(exports()).toEqual([]);
    const picker = screen.getByRole("combobox");
    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "FreshRSS" }));
    await user.click(action);
    expect(action).toBeDisabled();
    expect(exports()).toEqual([{ cmd: "export_migration_bundle", args: { accountId: "acc-2" } }]);
    deferred.resolve({ folder: "URR-test", omitted: 2 });
    expect(await screen.findByText(/URR-test/)).toHaveTextContent(/Skipped 2 assignments/);
  });

  it("cancels cleanly and rejects malformed output without exposing private paths", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user, button } = fixture(
      vi.fn().mockReturnValueOnce(null).mockReturnValueOnce({ folder: "/private/path", omitted: -1 }),
      ["Local", "Quarantined"],
    );
    const action = await button();
    expect(screen.queryByRole("combobox")).toBeNull();
    await user.click(action);
    expect(await screen.findByText(i18n.t("settings:migrationBundle.cancelled"))).toBeVisible();
    await user.click(action);
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("settings:migrationBundle.failed"));
    expect(JSON.stringify(log.mock.calls)).not.toContain("/private/path");
    expect(screen.queryByText(/private\/path/)).toBeNull();
  });

  it("warns about retained private files without logging the chosen path", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user, button } = fixture(() =>
      Promise.reject({ type: "UserVisible", kind: "migration_bundle_cleanup_failed", message: "/private/path" }),
    );
    await user.click(await button());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(i18n.t("settings:migrationBundle.cleanupFailed"));
    expect(alert).not.toHaveTextContent("/private/path");
    expect(JSON.stringify(log.mock.calls)).not.toContain("/private/path");
  });

  it("does not offer incomplete FreshRSS or unsupported accounts", async () => {
    const { exports } = fixture(() => null, ["FreshRss", "Quarantined"]);
    expect(await screen.findByText(i18n.t("settings:migrationBundle.no_target"))).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(exports()).toEqual([]);
  });

  it("uses the migration bundle error copy when the export target is invalid", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user, button } = fixture(() =>
      Promise.reject({ type: "UserVisible", kind: "invalid_feed_tag_transfer_target", message: "/private/path" }),
    );
    await user.click(await button());
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("settings:migrationBundle.invalid_target"));
    expect(JSON.stringify(log.mock.calls)).not.toContain("/private/path");
  });

  it("renders the description and privacy note as separate lines", async () => {
    const { button } = fixture(() => null);
    const action = await button();
    const privacy = screen.getByText(i18n.t("settings:migrationBundle.privacy"));
    expect(privacy).toHaveClass("block");
    const descriptionId = action.getAttribute("aria-describedby");
    const description = descriptionId ? document.getElementById(descriptionId) : null;
    expect(description).toHaveTextContent(i18n.t("settings:migrationBundle.description"));
    expect(description).toHaveTextContent(i18n.t("settings:migrationBundle.privacy"));
  });

  it("keeps native exports unavailable in the browser", () => {
    setupTauriMocks();
    vi.stubGlobal("__DEV_BROWSER_MOCKS__", true);
    const { wrapper } = createQueryWrapper();
    render(<MigrationBundleExport />, { wrapper });
    expect(screen.getByText(i18n.t("settings:migrationBundle.desktop"))).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
