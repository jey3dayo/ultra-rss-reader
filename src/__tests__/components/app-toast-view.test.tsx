import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { APP_TOAST_PLACEMENTS, AppToastView } from "@/design-system";
import { createSyncFeedbackToastActions } from "@/lib/actions";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

describe("AppToastView", () => {
  it.each([
    { progress: 0, scale: "scaleX(0)" },
    { progress: 43, scale: "scaleX(0.43)" },
    { progress: 100, scale: "scaleX(1)" },
  ])("renders $progress% progress", ({ progress, scale }) => {
    render(<AppToastView toastMessage={{ message: "Downloading", progress }} onClose={vi.fn()} />);

    expect(screen.getByTestId("app-toast").querySelector(".bg-primary")).toHaveStyle({ transform: scale });
    expect(screen.getByRole("button", { name: "Close" }).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("clamps numeric progress scale and keeps null progress indeterminate", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <AppToastView toastMessage={{ message: "Downloading", progress: -10 }} onClose={onClose} />,
    );

    const progressBar = screen.getByTestId("app-toast").querySelector(".bg-primary");
    expect(progressBar).toHaveStyle({ transform: "scaleX(0)" });
    expect(progressBar).not.toHaveClass("rounded-full");
    expect(progressBar?.parentElement).toHaveClass("rounded-full", "overflow-hidden");

    rerender(<AppToastView toastMessage={{ message: "Downloading", progress: 120 }} onClose={onClose} />);

    expect(screen.getByTestId("app-toast").querySelector(".bg-primary")).toHaveStyle({ transform: "scaleX(1)" });

    rerender(<AppToastView toastMessage={{ message: "Downloading", progress: null }} onClose={onClose} />);

    expect(screen.getByTestId("app-toast").querySelector(".bg-primary")).toHaveClass("w-1/3", "animate-indeterminate");
  });

  it("keeps fixed toast above modal and browser overlay layers", () => {
    render(<AppToastView toastMessage={{ message: "Saved" }} onClose={vi.fn()} />);

    expect(screen.getByTestId("app-toast")).toHaveClass("fixed", "z-[100]");
  });

  it("uses compact bottom-right density for transient toasts", () => {
    render(<AppToastView toastMessage={{ message: "Saved" }} onClose={vi.fn()} />);

    expect(screen.getByTestId("app-toast")).toHaveClass(
      "max-w-[min(22rem,calc(100vw-2rem))]",
      "rounded-md",
      "px-3",
      "py-2",
    );
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("size-8", "focus-visible:border-transparent");
    expect(screen.getByRole("button", { name: "Close" })).not.toHaveClass("justify-end");
    expect(screen.getByRole("button", { name: "Close" })).not.toHaveClass("border-0");
    const icon = screen.getByRole("button", { name: "Close" }).querySelector("svg");
    expect(icon).toHaveAttribute("viewBox", "2 2 20 20");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveAttribute("stroke-width", "1.5");
  });

  it("renders two-action decision toasts as a right-aligned action pair without a corner dismiss", () => {
    render(
      <AppToastView
        toastMessage={{
          message: "Update ready",
          variant: "update",
          actions: [
            { label: "Restart now", onClick: vi.fn() },
            { label: "Later", onClick: vi.fn() },
          ],
        }}
        onClose={vi.fn()}
      />,
    );

    const pair = screen.getByTestId("app-toast-action-pair");
    const buttons = Array.from(pair.querySelectorAll("button"));

    expect(screen.getByTestId("app-toast")).toHaveClass("gap-3", "px-4", "py-3");
    expect(pair).toHaveClass("justify-end");
    expect(buttons.map((button) => button.textContent)).toEqual(["Later", "Restart now"]);
    expect(buttons[0]).toHaveAttribute("data-action-role", "secondary");
    expect(buttons[1]).toHaveAttribute("data-action-role", "primary");
    expect(buttons[1]).toHaveClass("text-primary-foreground", "rounded-md");
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("keeps the corner dismiss and leading text action for single-action toasts", () => {
    render(
      <AppToastView
        toastMessage={{ message: "Sync failed", actions: [{ label: "Retry", onClick: vi.fn() }] }}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.queryByTestId("app-toast-action-pair")).toBeNull();
  });

  it("keeps long toast messages from pushing dismiss and actions out of the row", () => {
    render(
      <AppToastView
        toastMessage={{
          message: "https://example.com/really/long/path/that/should/wrap/instead/of/pushing/the/dismiss/button",
          actions: [{ label: "Retry", onClick: vi.fn() }],
        }}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/really\/long\/path/)).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("shrink-0");
    expect(screen.getByRole("button", { name: "Retry" })).toHaveClass("min-h-8", "focus-visible:border-transparent");
  });

  it("keeps dismiss and indeterminate progress available with a long update message", () => {
    render(
      <AppToastView
        toastMessage={{
          message: "Downloading a very long update package while keeping the progress status readable",
          variant: "update",
          progress: null,
        }}
        onClose={vi.fn()}
        position="static"
      />,
    );

    const toast = screen.getByTestId("app-toast");
    const closeButton = screen.getByRole("button", { name: "Close" });
    const progressTrack = toast.querySelector(".animate-indeterminate")?.parentElement;

    expect(toast).toHaveClass("w-[min(320px,calc(100vw-2rem))]");
    expect(screen.getByText(/very long update package/)).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
    expect(closeButton).toHaveClass("size-8", "shrink-0");
    expect(progressTrack).toHaveClass("h-1.5", "w-full");
  });

  it("adds Japanese phrase break opportunities while keeping the original accessible message text", () => {
    const message = "利用可能なアップデートを適用して再起動しています…";
    render(<AppToastView toastMessage={{ message, variant: "update" }} onClose={vi.fn()} position="static" />);

    const messageElement = screen.getByText(message);
    const segmentsAfterBreaks = Array.from(
      messageElement.querySelectorAll("wbr"),
      (wbr) => wbr.nextSibling?.textContent,
    );

    expect(messageElement.textContent).toBe(message);
    expect(segmentsAfterBreaks.length).toBeGreaterThan(0);
    expect(segmentsAfterBreaks.some((segment) => /^[\p{Script=Hiragana}…]/u.test(segment ?? ""))).toBe(false);
    expect(messageElement).toHaveClass("min-w-0", "break-keep", "[overflow-wrap:anywhere]");
  });

  it("wraps each sentence of a multi-sentence message so a line breaks after 。 first", () => {
    const message = "同期が完了しました。一部のフィードを更新できませんでした";
    render(<AppToastView toastMessage={{ message }} onClose={vi.fn()} position="static" />);

    const toast = screen.getByTestId("app-toast");
    const sentences = Array.from(toast.querySelectorAll("span.inline-block"), (span) => span.textContent);

    expect(sentences).toEqual(["同期が完了しました。", "一部のフィードを更新できませんでした"]);
    expect(toast).toHaveTextContent(message);
  });

  it("keeps a browser rail toast to one row with its actions beside the truncated message", () => {
    const message = "「とても長い名前のテクノロジーニュースまとめフィード」を更新できませんでした";
    const viewDetails = vi.fn();
    render(
      <AppToastView
        toastMessage={{
          message,
          severity: "warning",
          variant: "sync-recovery",
          persistent: true,
          progress: 40,
          actions: [{ label: "詳細を見る", onClick: viewDetails }],
        }}
        onClose={vi.fn()}
        position="fixed"
        placement={APP_TOAST_PLACEMENTS.browserRail}
      />,
    );

    const toast = screen.getByTestId("app-toast");
    const messageElement = screen.getByText(message);
    const action = screen.getByRole("button", { name: "詳細を見る" });
    const close = screen.getByRole("button", { name: "Close" });

    expect(toast).toHaveClass("fixed", "top-1", "right-32", "items-center");
    expect(toast).not.toHaveClass("flex-col");
    expect(messageElement).toHaveClass("truncate");
    expect(messageElement).toHaveAttribute("title", message);
    expect(messageElement.parentElement).toBe(toast);
    expect(action.parentElement?.parentElement).toBe(toast);
    expect(close.parentElement).toBe(toast);
    expect(toast.querySelector(".absolute.bottom-0.h-0\\.5")).toBeInTheDocument();
  });

  it("shows a completed import inside the actionable recovery toast without removing its action", async () => {
    const user = userEvent.setup();
    const recover = vi.fn();
    const completionMessage = `OPML imported: 1 added, 2 duplicates skipped. Account: ${"Long account name ".repeat(12).trim()}.`;
    const message = "Some feeds need attention";
    const toastMessage = {
      message,
      completionMessage,
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Fix sync", onClick: recover }],
    };
    const onClose = vi.fn();
    const { rerender } = render(<AppToastView toastMessage={toastMessage} onClose={onClose} position="static" />);

    expect(screen.getByText(completionMessage)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Fix sync" }));
    expect(recover).toHaveBeenCalledOnce();

    rerender(
      <AppToastView toastMessage={toastMessage} onClose={onClose} placement={APP_TOAST_PLACEMENTS.browserRail} />,
    );
    expect(screen.getByTitle(`${message} ${completionMessage}`)).toHaveClass("truncate");
    expect(screen.getByRole("button", { name: "Fix sync" })).toBeVisible();
  });

  it("focuses the progress dismiss button with Tab and dismisses with Enter, Space, or pointer without canceling", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const cancelDownload = vi.fn();

    render(
      <AppToastView
        toastMessage={{
          message: "Downloading",
          progress: 43,
          actions: [{ label: "Cancel download", onClick: cancelDownload }],
        }}
        onClose={onClose}
      />,
    );

    const closeButton = screen.getByRole("button", { name: "Close" });
    expect(closeButton).toHaveClass("size-8", "focus-visible:ring-2", "focus-visible:ring-focus-ring");

    await user.tab();
    expect(closeButton).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(cancelDownload).not.toHaveBeenCalled();

    await user.keyboard(" ");
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(cancelDownload).not.toHaveBeenCalled();

    await user.click(closeButton);

    expect(onClose).toHaveBeenCalledTimes(3);
    expect(cancelDownload).not.toHaveBeenCalled();
  });

  it("keeps recovery toast actions and dismiss reachable from the keyboard", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onAccountSettings = vi.fn();
    const onClose = vi.fn();

    render(
      <AppToastView
        toastMessage={{
          message: "Sync failed",
          persistent: true,
          variant: "sync-recovery",
          actions: [
            { label: "Account settings", onClick: onAccountSettings },
            { label: "Feed errors", onClick: onRetry },
          ],
        }}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("size-8");
    expect(screen.getByRole("button", { name: "Feed errors" })).toHaveClass("min-h-8");
    expect(screen.queryByTestId("app-toast-action-pair")).toBeNull();

    await user.tab();
    await user.keyboard("{Enter}");
    await user.tab();
    await user.keyboard("{Enter}");
    await user.tab();
    await user.keyboard("{Enter}");

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onAccountSettings).toHaveBeenCalledTimes(1);
  });

  it("activates the sync warning Diagnostics and logs action from the keyboard", async () => {
    await i18n.changeLanguage("en");
    useUiStore.setState({ settingsOpen: false, settingsCategory: "general" });
    const user = userEvent.setup();

    render(
      <AppToastView
        toastMessage={{
          message: "Sync completed with warnings for FreshRSS.",
          persistent: true,
          variant: "sync-recovery",
          actions: createSyncFeedbackToastActions(
            { kind: "warnings", accounts: "FreshRSS", detail: null, remainingWarningCount: 0 },
            { accountSettings: "Account settings", localFeedErrors: "View details" },
          ),
        }}
        onClose={vi.fn()}
      />,
    );

    const button = screen.getByRole("button", { name: "Diagnostics and logs" });
    button.focus();
    expect(button).toHaveFocus();

    await user.keyboard("{Enter}");

    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsCategory).toBe("history_and_logs");
    useUiStore.setState({ settingsOpen: false, settingsCategory: "general" });
  });

  it.each([APP_TOAST_PLACEMENTS.bottomRight, APP_TOAST_PLACEMENTS.browserRail])(
    "keeps an opted-in disabled action focused without activating it in %s",
    async (placement) => {
      const user = userEvent.setup();
      const onOpen = vi.fn();
      const onClose = vi.fn();
      const action = { label: "Open save location", onClick: onOpen };
      const toastMessage = { message: "Export complete", actions: [action] };
      const { rerender } = render(<AppToastView toastMessage={toastMessage} onClose={onClose} placement={placement} />);

      const button = screen.getByRole("button", { name: action.label });
      button.focus();
      rerender(
        <AppToastView
          toastMessage={{
            ...toastMessage,
            message: "Opening save location…",
            actions: [{ ...action, disabled: true, focusableWhenDisabled: true }],
          }}
          onClose={onClose}
          placement={placement}
        />,
      );

      expect(screen.getByRole("button", { name: action.label })).toBe(button);
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).not.toBeDisabled();
      expect(screen.getByText("Opening save location…")).toBeVisible();
      await user.keyboard("{Enter} ");
      await user.click(button);
      expect(onOpen).not.toHaveBeenCalled();

      rerender(<AppToastView toastMessage={toastMessage} onClose={onClose} placement={placement} />);
      expect(button).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(onOpen).toHaveBeenCalledTimes(1);
    },
  );

  it.each([APP_TOAST_PLACEMENTS.bottomRight, APP_TOAST_PLACEMENTS.browserRail])(
    "renders disabled actions without focus retention by default in %s",
    async (placement) => {
      const user = userEvent.setup();
      const onUpdate = vi.fn();

      render(
        <AppToastView
          toastMessage={{
            message: "Update available",
            actions: [{ label: "Update now", onClick: onUpdate, disabled: true }],
          }}
          onClose={vi.fn()}
          placement={placement}
        />,
      );

      const button = screen.getByRole("button", { name: "Update now" });
      await user.click(button);
      expect(button).toBeDisabled();
      expect(button).not.toHaveFocus();
      expect(onUpdate).not.toHaveBeenCalled();
    },
  );

  it.each([
    { severity: "error" as const, border: "border-state-danger-border", icon: "text-state-danger-foreground" },
    { severity: "warning" as const, border: "border-state-warning-border", icon: "text-state-warning-foreground" },
  ])("marks $severity toasts with a state border and a decorative icon", ({ severity, border, icon }) => {
    render(<AppToastView toastMessage={{ message: "Sync failed", severity }} onClose={vi.fn()} />);

    const toast = screen.getByTestId("app-toast");
    const severityIcon = screen.getByTestId("app-toast-severity-icon");
    expect(toast).toHaveClass(border);
    expect(toast).not.toHaveClass("border-border");
    expect(severityIcon).toHaveClass(icon, "shrink-0");
    expect(severityIcon).toHaveAttribute("aria-hidden", "true");
    expect(toast).not.toHaveAttribute("role");
  });

  it.each([undefined, "info" as const, "success" as const])(
    "keeps the neutral border and no icon for severity %s",
    (severity) => {
      render(<AppToastView toastMessage={{ message: "Saved", severity }} onClose={vi.fn()} />);

      const toast = screen.getByTestId("app-toast");
      expect(screen.queryByTestId("app-toast-severity-icon")).toBeNull();
      expect(toast).toHaveClass("border-border");
      expect(toast.className).not.toMatch(/state-(danger|warning)/);
    },
  );
});
