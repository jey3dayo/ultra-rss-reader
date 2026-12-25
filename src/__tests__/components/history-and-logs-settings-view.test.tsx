import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryAndLogsSettings } from "@/components/settings/history-and-logs-settings";
import {
  type HistoryAndLogsEntryViewModel,
  HistoryAndLogsSettingsView,
} from "@/components/settings/history-and-logs-settings-view";

vi.mock("@/hooks/use-notification-history", () => ({
  useNotificationHistory: () => ({
    isPending: false,
    isError: false,
    data: [],
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

type ViewProps = ComponentProps<typeof HistoryAndLogsSettingsView>;

const baseProps: ViewProps = {
  title: "History and logs",
  failuresHeading: "Failed notifications",
  description: "Warning and error notifications, newest first.",
  status: "ready",
  entries: [],
  loadingLabel: "Loading failed notifications…",
  emptyLabel: "No failed notifications have been recorded.",
  errorLabel: "Failed notifications could not be loaded.",
  reloadLabel: "Reload",
  reloading: false,
  warningLabel: "Warning",
  errorSeverityLabel: "Error",
  accountLabel: "Account",
  feedLabel: "Feed",
  onReload: vi.fn(),
  logDirectorySection: <p data-testid="log-directory-section">Log directory</p>,
};

const entries: HistoryAndLogsEntryViewModel[] = [
  {
    key: "2026-12-24T09:12:00+09:00-0",
    recordedAt: "2026-12-24T09:12:00+09:00",
    recordedAtLabel: "Dec 24, 09:12",
    severity: "error",
    message: "Sync failed: Network error",
    accountName: "Demo Account",
    feedTitle: null,
  },
  {
    key: "2026-12-24T08:03:00+09:00-1",
    recordedAt: "2026-12-24T08:03:00+09:00",
    recordedAtLabel: "Dec 24, 08:03",
    severity: "warning",
    message: "Sync completed with warnings",
    accountName: "Demo Account",
    feedTitle: "Example Feed",
  },
];

describe("HistoryAndLogsSettingsView", () => {
  it("shows a polite loading status", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} status="loading" />);

    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("status")).toHaveTextContent("Loading failed notifications…");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows the empty state when no failures were recorded", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} />);

    expect(screen.getByText("No failed notifications have been recorded.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("renders severity, raw timestamp attribute, message, and context", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} />);

    expect(screen.getByText("Sync failed: Network error")).toBeInTheDocument();
    expect(screen.getByText("Error")).toBeInTheDocument();
    expect(screen.getByText("Warning")).toBeInTheDocument();
    expect(screen.getByText("Account: Demo Account")).toBeInTheDocument();
    expect(screen.getByText("Account: Demo Account · Feed: Example Feed")).toBeInTheDocument();

    const time = screen.getByText("Dec 24, 09:12");
    expect(time.tagName).toBe("TIME");
    expect(time).toHaveAttribute("dateTime", "2026-12-24T09:12:00+09:00");
  });

  it("shows an alert and retries from the error state", async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();

    render(<HistoryAndLogsSettingsView {...baseProps} status="error" onReload={onReload} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Failed notifications could not be loaded.");

    await user.click(screen.getByRole("button", { name: "Reload" }));

    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("disables reload while refetching", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} status="error" reloading />);

    expect(screen.getByRole("button", { name: "Reload" })).toBeDisabled();
  });

  it("renders the shared log directory section alongside notification history", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} />);

    expect(screen.getByRole("heading", { name: "Failed notifications" })).toBeInTheDocument();
    expect(screen.getByTestId("log-directory-section")).toBeInTheDocument();
  });
});

describe("HistoryAndLogsSettings log directory", () => {
  afterEach(() => {
    teardownTauriMocks();
    vi.restoreAllMocks();
  });

  it("keeps opening the log directory from History and logs", async () => {
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder((cmd) => (cmd === "open_log_dir" ? null : undefined));
    setupTauriMocks(recorder.handler);
    render(<HistoryAndLogsSettings />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "History and logs" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Failed notifications" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open log directory" }));
    await waitFor(() => {
      expect(recorder.calls).toContainEqual({ cmd: "open_log_dir", args: {} });
    });
  });
});
