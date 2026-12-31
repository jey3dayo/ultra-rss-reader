import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AppConfirmDialog } from "@/components/app-confirm-dialog";
import { HistoryAndLogsSettings } from "@/components/settings/history-and-logs-settings";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

const entry = {
  recorded_at: "2026-12-24T09:12:00+09:00",
  severity: "error" as const,
  message: "Sync failed: Network error",
  account_name: "Demo Account",
  feed_title: null,
};

const confirmActionName = "Clear all warning and error records. This cannot be undone.";

function renderSettings() {
  return render(
    <>
      <HistoryAndLogsSettings />
      <AppConfirmDialog />
    </>,
    { wrapper: createWrapper() },
  );
}

describe("HistoryAndLogsSettings clear flow", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    teardownTauriMocks();
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("clears the stored history and shows the empty state after confirmation", async () => {
    let entries = [entry];
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_notification_history") {
        return entries;
      }
      if (cmd === "clear_notification_history") {
        entries = [];
        return null;
      }
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    renderSettings();

    expect(await screen.findByText("Sync failed: Network error")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear records" }));
    const confirmButton = await screen.findByRole("button", { name: confirmActionName });
    confirmButton.focus();
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(recorder.calls).toContainEqual({ cmd: "clear_notification_history", args: {} });
    });
    expect(await screen.findByText("No warning or error records have been recorded.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("No warning or error records have been recorded.")).toHaveFocus();
    });
    expect(screen.queryByRole("button", { name: "Clear records" })).not.toBeInTheDocument();
    expect(await screen.findByTestId("test-toast-host")).toHaveTextContent("Warning and error records cleared.");
  });

  it("keeps the records and reports the failure when clearing fails", async () => {
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_notification_history") {
        return [entry];
      }
      if (cmd === "clear_notification_history") {
        throw { type: "UserVisible", message: "Synthetic clear failure" };
      }
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    renderSettings();

    expect(await screen.findByText("Sync failed: Network error")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear records" }));
    const confirmButton = await screen.findByRole("button", { name: confirmActionName });
    confirmButton.focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByTestId("test-toast-host")).toHaveTextContent(
      "Failed to clear records: Synthetic clear failure",
    );
    expect(screen.getByText("Sync failed: Network error")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear records" })).toBeInTheDocument();
  });
});
