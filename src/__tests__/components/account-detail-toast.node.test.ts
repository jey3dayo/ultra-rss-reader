import type { TFunction } from "i18next";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createAccountDetailErrorToast } from "@/components/settings/account-detail/toast";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

const DATABASE_MAINTENANCE_BUSY_MESSAGE =
  "Database maintenance is unavailable while syncing. Try again after sync completes.";

describe("account-detail-toast", () => {
  afterEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("persists account detail errors through persistMessage", () => {
    const showToast = vi.fn();
    const persistMessage = vi.fn();
    const t = ((key: string, values?: Record<string, unknown>) =>
      key === "account.failed_to_rename"
        ? `Failed to rename account: ${String(values?.message)}`
        : key) as unknown as TFunction<"settings">;
    useUiStore.setState({ showToast });

    createAccountDetailErrorToast(t, "account.failed_to_rename", { persistMessage })({
      message: "boom",
      title: "Rename failed",
    });

    expect(persistMessage).toHaveBeenCalledWith("Failed to rename account: boom");
  });

  it("shows translated account detail errors as toasts", async () => {
    const showToast = vi.fn();
    const t = ((key: string, values?: Record<string, unknown>) =>
      key === "account.failed_to_rename"
        ? `Failed to rename account: ${String(values?.message)}`
        : key) as unknown as TFunction<"settings">;
    useUiStore.setState({ showToast });

    createAccountDetailErrorToast(
      t,
      "account.failed_to_rename",
    )({
      message: "boom",
      title: "Rename failed",
    });

    expect(showToast).toHaveBeenCalledWith({ message: "Failed to rename account: boom", severity: "error" });
  });

  it("marks a saved-but-unconfirmed connection as a warning, not an error", () => {
    const showToast = vi.fn();
    const t = ((key: string, values?: Record<string, unknown>) =>
      `${key}: ${String(values?.message)}`) as unknown as TFunction<"settings">;
    useUiStore.setState({ showToast });

    createAccountDetailErrorToast(
      t,
      "account.saved_connection_unconfirmed",
    )({ message: "timeout", title: "Connection failed" });

    expect(showToast).toHaveBeenCalledWith({
      message: "account.saved_connection_unconfirmed: timeout",
      severity: "warning",
    });
  });

  it("redacts provider credentials, server URL, and account identifiers before showing error toasts", async () => {
    const showToast = vi.fn();
    const t = ((key: string, values?: Record<string, unknown>) =>
      key === "account.connection_failed"
        ? `Connection failed: ${String(values?.message)}`
        : key) as unknown as TFunction<"settings">;
    useUiStore.setState({ showToast });

    createAccountDetailErrorToast(
      t,
      "account.connection_failed",
    )({
      message:
        "Auth failed for server_url=https://reader.example.com/api/greader.php username=secret-user@example.com account_id=acc-provider-secret GoogleLogin auth=provider-auth-token Cookie: provider_session=raw-cookie",
      title: "Connection failed",
    });

    const toastMessage = showToast.mock.calls[0]?.[0]?.message;
    expect(toastMessage).toEqual(expect.any(String));
    expect(toastMessage).toContain("server_url=<redacted>");
    expect(toastMessage).toContain("username=<redacted>");
    expect(toastMessage).toContain("account_id=<redacted>");
    expect(toastMessage).not.toContain("https://reader.example.com/api/greader.php");
    expect(toastMessage).not.toContain("secret-user@example.com");
    expect(toastMessage).not.toContain("acc-provider-secret");
    expect(toastMessage).not.toContain("provider-auth-token");
    expect(toastMessage).not.toContain("provider_session=raw-cookie");
  });

  it("localizes a backend database-maintenance-busy message before redaction runs", async () => {
    await i18n.changeLanguage("ja");
    try {
      const showToast = vi.fn();
      const t = ((key: string, values?: Record<string, unknown>) =>
        key === "account.sync_failed"
          ? `Sync failed: ${String(values?.message)}`
          : key) as unknown as TFunction<"settings">;
      useUiStore.setState({ showToast });

      createAccountDetailErrorToast(
        t,
        "account.sync_failed",
      )({
        message: DATABASE_MAINTENANCE_BUSY_MESSAGE,
        title: "Sync failed",
      });

      const localizedBusyMessage = i18n.t("errors.database_maintenance_busy", { ns: "common" });
      expect(showToast).toHaveBeenCalledWith({ message: `Sync failed: ${localizedBusyMessage}`, severity: "error" });
      expect(showToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: `Sync failed: ${DATABASE_MAINTENANCE_BUSY_MESSAGE}` }),
      );
    } finally {
      await i18n.changeLanguage("en");
    }
  });
});
