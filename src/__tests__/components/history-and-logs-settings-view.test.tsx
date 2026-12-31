import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { HistoryAndLogsSettings } from "@/components/settings/history-and-logs-settings";
import {
  type HistoryAndLogsEntryViewModel,
  HistoryAndLogsSettingsView,
} from "@/components/settings/history-and-logs-settings-view";
import { SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS } from "@/components/settings/shared/settings-surface";
import i18n from "@/lib/i18n";

const historyQuery = vi.hoisted(() => ({
  isPending: false,
  isError: false,
  data: [] as Array<{
    recorded_at: string;
    severity: "warning" | "error";
    message: string;
    account_name: string | null;
    feed_title: string | null;
  }>,
  isFetching: false,
  refetch: vi.fn(),
}));

vi.mock("@/hooks/use-notification-history", () => ({
  useNotificationHistory: () => historyQuery,
}));

function resetHistoryQuery() {
  historyQuery.isPending = false;
  historyQuery.isError = false;
  historyQuery.data = [];
  historyQuery.isFetching = false;
  historyQuery.refetch.mockReset();
}

function getSectionByHeading(headingName: string): HTMLElement {
  const section = screen.getByRole("heading", { name: headingName }).closest("section");
  if (section === null) {
    throw new Error(`Missing section for heading: ${headingName}`);
  }
  return section;
}

function buildEntries(count: number): HistoryAndLogsEntryViewModel[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `2026-12-24T09:12:00+09:00-${index}`,
    recordedAt: "2026-12-24T09:12:00+09:00",
    recordedAtLabel: `Dec 24, 09:${String(index % 60).padStart(2, "0")}`,
    severity: index % 2 === 0 ? "error" : "warning",
    message: `Sync failed: Network error ${index}`,
    accountName: "Demo Account",
    feedTitle: "Example Feed",
  }));
}

type ViewProps = ComponentProps<typeof HistoryAndLogsSettingsView>;

const baseProps: ViewProps = {
  title: "Diagnostics and logs",
  failuresHeading: "Warning and error records",
  description: "Warning and error notifications, newest first.",
  status: "ready",
  entries: [],
  loadingLabel: "Loading failed notifications…",
  emptyLabel: "No failed notifications have been recorded.",
  errorLabel: "Warning and error records could not be loaded.",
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

    expect(screen.getByRole("alert")).toHaveTextContent("Warning and error records could not be loaded.");

    await user.click(screen.getByRole("button", { name: "Reload" }));

    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("disables reload while refetching", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} status="error" reloading />);

    expect(screen.getByRole("button", { name: "Reload" })).toBeDisabled();
  });

  it("renders the shared log directory section alongside notification history", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} />);

    expect(screen.getByRole("heading", { name: "Warning and error records" })).toBeInTheDocument();
    expect(screen.getByTestId("log-directory-section")).toBeInTheDocument();
    const header = screen.getByTestId("settings-content-header");
    expect(header.firstElementChild).toHaveClass("max-w-[760px]");
    expect(header.firstElementChild).toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
    expect(screen.getByTestId("log-directory-section").parentElement).toHaveClass("grid", "gap-3.5");
    expect(screen.getByTestId("log-directory-section").parentElement).not.toHaveClass("max-w-[760px]");
  });

  it.each([
    ["loading", { status: "loading" as const }],
    ["empty", { status: "ready" as const, entries: [] }],
    ["100 entries", { status: "ready" as const, entries: buildEntries(100) }],
    ["error", { status: "error" as const }],
  ])("keeps the log directory section above notification history when %s", (_label, overrides) => {
    render(<HistoryAndLogsSettingsView {...baseProps} {...overrides} />);

    const logSection = screen.getByTestId("log-directory-section");
    const historyHeading = screen.getByRole("heading", { name: "Warning and error records" });
    expect(logSection.compareDocumentPosition(historyHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("wraps unbroken names inside the history row", () => {
    const unbrokenName = "accountnamewithoutanybreaks".repeat(6);

    render(
      <HistoryAndLogsSettingsView
        {...baseProps}
        entries={[
          {
            key: "unbroken-0",
            recordedAt: "2026-12-24T09:12:00+09:00",
            recordedAtLabel: "Dec 24, 09:12",
            severity: "error",
            message: unbrokenName,
            accountName: unbrokenName,
            feedTitle: unbrokenName,
          },
        ]}
      />,
    );

    const message = screen.getByText(unbrokenName);
    const context = screen.getByText(/^Account:/);
    expect(message).toHaveClass("min-w-0", "wrap-anywhere");
    expect(context).toHaveClass("min-w-0", "wrap-anywhere");
    expect(message.closest("li")).toHaveClass("min-w-0");
  });
});

describe("HistoryAndLogsSettings log directory", () => {
  beforeEach(() => {
    resetHistoryQuery();
  });

  afterEach(async () => {
    teardownTauriMocks();
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("keeps opening the log directory from Diagnostics and logs", async () => {
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder((cmd) => (cmd === "open_log_dir" ? null : undefined));
    setupTauriMocks(recorder.handler);
    render(<HistoryAndLogsSettings />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "Diagnostics and logs" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Warning and error records" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open log directory" }));
    await waitFor(() => {
      expect(recorder.calls).toContainEqual({ cmd: "open_log_dir", args: {} });
    });
  });

  it.each([
    [
      "loading",
      () => {
        historyQuery.isPending = true;
      },
    ],
    [
      "empty",
      () => {
        historyQuery.data = [];
      },
    ],
    [
      "100 entries",
      () => {
        historyQuery.data = Array.from({ length: 100 }, (_, index) => ({
          recorded_at: "2026-12-24T09:12:00+09:00",
          severity: index % 2 === 0 ? "error" : "warning",
          message: `Sync failed: Network error ${index}`,
          account_name: "Demo Account",
          feed_title: "Example Feed",
        }));
      },
    ],
    [
      "fetch failure",
      () => {
        historyQuery.isError = true;
      },
    ],
  ])("opens the log directory above the history while history is %s", async (_label, arrange) => {
    arrange();
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder((cmd) => (cmd === "open_log_dir" ? null : undefined));
    setupTauriMocks(recorder.handler);
    render(<HistoryAndLogsSettings />, { wrapper: createWrapper() });

    const logButton = await screen.findByRole("button", { name: "Open log directory" });
    const historyHeading = screen.getByRole("heading", { name: "Warning and error records" });
    expect(logButton.compareDocumentPosition(historyHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(logButton);
    await waitFor(() => {
      expect(recorder.calls).toContainEqual({ cmd: "open_log_dir", args: {} });
    });
  });

  it("shows history load and log directory failures separately and retries each", async () => {
    historyQuery.isError = true;
    let failOpenLogDir = true;
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd !== "open_log_dir") {
        return undefined;
      }
      if (failOpenLogDir) {
        throw { type: "UserVisible", message: "Synthetic log directory failure" };
      }
      return null;
    });
    setupTauriMocks(recorder.handler);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<HistoryAndLogsSettings />, { wrapper: createWrapper() });

    const logsSection = getSectionByHeading("Logs");
    const historySection = getSectionByHeading("Warning and error records");

    expect(await within(historySection).findByRole("alert")).toHaveTextContent(
      "Warning and error records could not be loaded.",
    );

    await user.click(within(logsSection).getByRole("button", { name: "Open log directory" }));
    expect(await within(logsSection).findByRole("alert")).toHaveTextContent(
      "Failed to open log directory: Synthetic log directory failure",
    );
    expect(within(historySection).getByRole("alert")).toHaveTextContent(
      "Warning and error records could not be loaded.",
    );

    await user.click(within(historySection).getByRole("button", { name: "Reload" }));
    expect(historyQuery.refetch).toHaveBeenCalledTimes(1);

    failOpenLogDir = false;
    await user.click(within(logsSection).getByRole("button", { name: "Open log directory" }));
    await waitFor(() => {
      expect(within(logsSection).queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(recorder.calls.filter((call) => call.cmd === "open_log_dir")).toHaveLength(2);
  });

  it("shows the Japanese diagnostics heading and warning and error records heading", async () => {
    await i18n.changeLanguage("ja");
    setupTauriMocks();
    render(<HistoryAndLogsSettings />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "診断とログ" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "警告とエラーの記録" })).toBeVisible();
  });
});
