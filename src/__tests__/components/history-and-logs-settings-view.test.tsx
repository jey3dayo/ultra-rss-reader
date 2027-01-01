import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AppConfirmDialog } from "@/components/app-confirm-dialog";
import { HistoryAndLogsSettings } from "@/components/settings/history-and-logs-settings";
import {
  type HistoryAndLogsEntryViewModel,
  HistoryAndLogsSettingsView,
} from "@/components/settings/history-and-logs-settings-view";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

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

const clearMutation = vi.hoisted(() => ({
  isPending: false,
  mutate: vi.fn(),
}));

vi.mock("@/hooks/use-notification-history", () => ({
  useNotificationHistory: () => historyQuery,
  useClearNotificationHistory: () => clearMutation,
}));

function resetHistoryQuery() {
  historyQuery.isPending = false;
  historyQuery.isError = false;
  historyQuery.data = [];
  historyQuery.isFetching = false;
  historyQuery.refetch.mockReset();
  clearMutation.isPending = false;
  clearMutation.mutate.mockReset();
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
  clearLabel: "Clear records",
  clearingLabel: "Clearing…",
  clearing: false,
  clearSuccessCount: 0,
  onClear: vi.fn(),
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
    expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass("max-w-[760px]");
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

  it("offers clearing records only when history entries are shown", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} />);

    expect(screen.getByRole("button", { name: "Clear records" })).toBeEnabled();

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} />);
    expect(screen.queryByRole("button", { name: "Clear records" })).not.toBeInTheDocument();

    rerender(<HistoryAndLogsSettingsView {...baseProps} status="loading" entries={entries} />);
    expect(screen.queryByRole("button", { name: "Clear records" })).not.toBeInTheDocument();

    rerender(<HistoryAndLogsSettingsView {...baseProps} status="error" entries={entries} />);
    expect(screen.queryByRole("button", { name: "Clear records" })).not.toBeInTheDocument();
  });

  it("disables clearing while the clear request is pending", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing clearingLabel="Clearing…" />);

    const clearButton = screen.getByRole("button", { name: "Clearing…" });
    expect(clearButton).toBeDisabled();
    expect(clearButton).toHaveAttribute("aria-busy", "true");
  });

  it("moves focus to the empty state when a successful clear removes the last record", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing />);

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} clearing={false} clearSuccessCount={1} />);

    const emptyState = screen.getByText("No failed notifications have been recorded.");
    expect(emptyState).toHaveAttribute("tabindex", "-1");
    expect(emptyState).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear records" })).not.toBeInTheDocument();
  });

  it("moves focus to the empty state when entries empty after the clear success signal arrives", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing />);

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing={false} clearSuccessCount={1} />);
    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} clearing={false} clearSuccessCount={1} />);

    expect(screen.getByText("No failed notifications have been recorded.")).toHaveFocus();
  });

  it("moves focus to the empty state when the clear success signal arrives after the empty render", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing />);

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} clearing={false} />);
    const emptyState = screen.getByText("No failed notifications have been recorded.");
    expect(emptyState).not.toHaveFocus();

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} clearing={false} clearSuccessCount={1} />);

    expect(emptyState).toHaveFocus();
  });

  it("moves focus to the empty state when the removed clear button falls back to the dialog surface", () => {
    const renderView = (props: Partial<ViewProps>) => (
      <div role="dialog" tabIndex={-1} data-testid="settings-dialog">
        <HistoryAndLogsSettingsView {...baseProps} entries={entries} {...props} />
      </div>
    );
    const { rerender } = render(renderView({ clearing: true }));
    const dialog = screen.getByTestId("settings-dialog");
    dialog.focus();
    expect(dialog).toHaveFocus();

    rerender(renderView({ clearing: false, entries: [], clearSuccessCount: 1 }));

    expect(screen.getByText("No failed notifications have been recorded.")).toHaveFocus();
  });

  it("moves focus to the empty state when focus falls back to a focusable container around the view", () => {
    const renderView = (props: Partial<ViewProps>) => (
      <div tabIndex={-1} data-testid="settings-content-wrapper">
        <HistoryAndLogsSettingsView {...baseProps} entries={entries} {...props} />
      </div>
    );
    const { rerender } = render(renderView({ clearing: true }));
    const wrapper = screen.getByTestId("settings-content-wrapper");
    wrapper.focus();
    expect(wrapper).toHaveFocus();

    rerender(renderView({ clearing: false, entries: [], clearSuccessCount: 1 }));

    expect(screen.getByText("No failed notifications have been recorded.")).toHaveFocus();
  });

  it("moves focus to the empty state when the clear succeeds while the confirm dialog is still closing", () => {
    const renderWithConfirmDialog = (props: Partial<ViewProps>, confirmDialogMounted: boolean) => (
      <div role="dialog" tabIndex={-1} data-testid="settings-dialog">
        <HistoryAndLogsSettingsView {...baseProps} entries={entries} {...props} />
        {confirmDialogMounted ? (
          <div role="dialog" tabIndex={-1} data-testid="confirm-dialog">
            <button type="button" data-testid="confirm-ok">
              OK
            </button>
          </div>
        ) : null}
      </div>
    );
    const { rerender } = render(renderWithConfirmDialog({ clearing: true }, true));
    const confirmOk = screen.getByTestId("confirm-ok");
    confirmOk.focus();
    expect(confirmOk).toHaveFocus();

    rerender(renderWithConfirmDialog({ clearing: false, entries: [], clearSuccessCount: 1 }, true));

    const emptyState = screen.getByText("No failed notifications have been recorded.");
    expect(emptyState).toHaveFocus();

    rerender(renderWithConfirmDialog({ clearing: false, entries: [], clearSuccessCount: 1 }, false));
    expect(emptyState).toHaveFocus();
  });

  it("keeps focus on another control the user moved to inside the same dialog", () => {
    const renderView = (props: Partial<ViewProps>) => (
      <div role="dialog" tabIndex={-1}>
        <button type="button">Other control</button>
        <HistoryAndLogsSettingsView {...baseProps} entries={entries} {...props} />
      </div>
    );
    const { rerender } = render(renderView({ clearing: true }));
    const otherControl = screen.getByRole("button", { name: "Other control" });
    otherControl.focus();

    rerender(renderView({ clearing: false, entries: [], clearSuccessCount: 1 }));

    expect(otherControl).toHaveFocus();
    expect(screen.getByText("No failed notifications have been recorded.")).not.toHaveFocus();
  });

  it("keeps focus unchanged while clearing fails and the records remain", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing />);
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing={false} />);
    expect(screen.getByRole("button", { name: "Clear records" })).toBeInTheDocument();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("does not move focus when the history empties without a successful clear", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} />);

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} />);

    expect(screen.getByText("No failed notifications have been recorded.")).not.toHaveFocus();
  });

  it("keeps focus on the control the user moved to before the clear succeeds", () => {
    const { rerender } = render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} clearing />);
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();

    rerender(<HistoryAndLogsSettingsView {...baseProps} entries={[]} clearing={false} clearSuccessCount={1} />);

    expect(outside).toHaveFocus();
    expect(screen.getByText("No failed notifications have been recorded.")).not.toHaveFocus();
    outside.remove();
  });

  it("does not move focus to an initially empty state", () => {
    render(<HistoryAndLogsSettingsView {...baseProps} entries={[]} />);

    expect(screen.getByText("No failed notifications have been recorded.")).not.toHaveFocus();
  });

  it("invokes onClear when the clear button is pressed", async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();

    render(<HistoryAndLogsSettingsView {...baseProps} entries={entries} onClear={onClear} />);

    await user.click(screen.getByRole("button", { name: "Clear records" }));

    expect(onClear).toHaveBeenCalledTimes(1);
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

describe("HistoryAndLogsSettings clearing", () => {
  beforeEach(() => {
    resetHistoryQuery();
  });

  afterEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    teardownTauriMocks();
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("asks for confirmation before clearing and only clears after the destructive action is confirmed", async () => {
    historyQuery.data = [
      {
        recorded_at: "2026-12-24T09:12:00+09:00",
        severity: "error",
        message: "Sync failed: Network error",
        account_name: "Demo Account",
        feed_title: null,
      },
    ];
    const user = userEvent.setup();
    setupTauriMocks();
    render(
      <>
        <HistoryAndLogsSettings />
        <AppConfirmDialog />
      </>,
      { wrapper: createWrapper() },
    );

    await user.click(await screen.findByRole("button", { name: "Clear records" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Delete all warning and error records? This cannot be undone.");
    expect(clearMutation.mutate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(clearMutation.mutate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Clear records" }));
    const confirmButton = await screen.findByRole("button", {
      name: "Clear all warning and error records. This cannot be undone.",
    });
    confirmButton.focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(clearMutation.mutate).toHaveBeenCalledTimes(1));
  });
});
