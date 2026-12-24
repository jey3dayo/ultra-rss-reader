import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  type HistoryAndLogsEntryViewModel,
  HistoryAndLogsSettingsView,
} from "@/components/settings/history-and-logs-settings-view";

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
  logsHeading: "Logs",
  openLogDirDescription: "View application log files for troubleshooting.",
  openLogDirLabel: "Open log directory",
  openingLogDir: false,
  openLogDirError: null,
  onOpenLogDir: vi.fn(),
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

  it.each(["loading", "ready", "error"] as const)(
    "keeps the log directory action available while history is %s",
    async (status) => {
      const user = userEvent.setup();
      const onOpenLogDir = vi.fn();

      render(<HistoryAndLogsSettingsView {...baseProps} status={status} onOpenLogDir={onOpenLogDir} />);

      const button = screen.getByRole("button", { name: "Open log directory" });
      expect(button).toBeEnabled();

      await user.click(button);

      expect(onOpenLogDir).toHaveBeenCalledTimes(1);
    },
  );

  it("shows a pending state and disables the log directory action while opening", async () => {
    const user = userEvent.setup();
    const onOpenLogDir = vi.fn();

    render(
      <HistoryAndLogsSettingsView
        {...baseProps}
        openLogDirLabel="Opening…"
        openLogDirActionLabel="Opening…"
        openingLogDir
        onOpenLogDir={onOpenLogDir}
      />,
    );

    const button = screen.getByRole("button", { name: "Opening…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");

    await user.click(button);

    expect(onOpenLogDir).not.toHaveBeenCalled();
  });

  it("shows an inline alert when opening the log directory fails", () => {
    render(
      <HistoryAndLogsSettingsView
        {...baseProps}
        openLogDirError="Failed to open log directory: Check OS permissions and try again."
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Failed to open log directory: Check OS permissions and try again.",
    );
  });
});
