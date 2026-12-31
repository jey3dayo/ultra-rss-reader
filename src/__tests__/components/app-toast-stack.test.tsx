import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { TOAST_AUTO_DISMISS_TIMEOUT_MS } from "@/constants/ui-runtime";
import { AppToastStack } from "@/design-system";
import type { ToastData } from "@/lib/ui/toast.types";
import { getVisibleToastStack } from "@/lib/ui/toast-stack";
import { useUiStore } from "@/stores/ui-store";

const CLOSE_LABEL = /close|閉じる/i;

function ConnectedToastStack() {
  const toastMessage = useUiStore((state) => state.toastMessage);
  const toastStack = useUiStore((state) => state.toastStack);
  const expanded = useUiStore((state) => state.toastStackExpanded);
  const setExpanded = useUiStore((state) => state.setToastStackExpanded);
  const clearToast = useUiStore((state) => state.clearToast);
  const toasts = getVisibleToastStack({ toastMessage, toastStack });
  if (toasts.length === 0) return null;
  return (
    <AppToastStack
      toasts={toasts}
      onClose={(toast) => clearToast(toast)}
      expanded={expanded}
      onExpandedChange={setExpanded}
      testId="app-toast"
    />
  );
}

describe("AppToastStack", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("expands on keyboard focus and reaches every message, action, and dismiss control", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const openOlder = vi.fn();
    const undoLatest = vi.fn();
    const toasts: readonly ToastData[] = [
      { message: "Latest notice", actions: [{ label: "Undo latest", onClick: undoLatest }] },
      { message: "Older notice", actions: [{ label: "Open older", onClick: openOlder }] },
    ];
    render(<AppToastStack toasts={toasts} onClose={onClose} testId="app-toast" />);

    const stack = screen.getByTestId("app-toast-stack");
    const olderItem = stack.querySelector<HTMLElement>('[data-toast-stack-index="1"]');
    if (!olderItem) throw new Error("Expected a second stacked toast");
    expect(stack).toHaveAttribute("data-expanded", "false");
    expect(olderItem).toHaveAttribute("aria-hidden", "true");

    await user.tab();
    const frontClose = within(screen.getByTestId("app-toast")).getByRole("button", { name: CLOSE_LABEL });
    expect(frontClose).toHaveFocus();
    expect(stack).toHaveAttribute("data-expanded", "true");
    expect(olderItem).not.toHaveAttribute("aria-hidden");
    expect(within(stack).getByText("Latest notice")).toBeVisible();
    expect(within(stack).getByText("Older notice")).toBeVisible();

    await user.tab();
    expect(within(screen.getByTestId("app-toast")).getByRole("button", { name: "Undo latest" })).toHaveFocus();
    await user.tab();
    const olderClose = within(olderItem).getByRole("button", { name: CLOSE_LABEL });
    expect(olderClose).toHaveFocus();
    await user.tab();
    const olderAction = within(olderItem).getByRole("button", { name: "Open older" });
    expect(olderAction).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(openOlder).toHaveBeenCalledOnce();

    await user.click(olderClose);
    expect(onClose).toHaveBeenCalledWith(toasts[1]);
  });

  it("expands with pointer hover and click, and collapses on leave or a pinned click", () => {
    const toasts: readonly ToastData[] = [{ message: "Latest" }, { message: "Older" }];
    render(<AppToastStack toasts={toasts} onClose={vi.fn()} testId="app-toast" />);
    const stack = screen.getByTestId("app-toast-stack");

    fireEvent.pointerEnter(stack);
    expect(stack).toHaveAttribute("data-expanded", "true");
    fireEvent.pointerLeave(stack);
    expect(stack).toHaveAttribute("data-expanded", "false");

    fireEvent.click(screen.getByText("Latest"));
    expect(stack).toHaveAttribute("data-expanded", "true");
    fireEvent.pointerLeave(stack);
    expect(stack).toHaveAttribute("data-expanded", "true");
    fireEvent.click(screen.getByText("Latest"));
    expect(stack).toHaveAttribute("data-expanded", "false");
  });

  it("collapses with Escape and returns focus from a back card to the front card", async () => {
    const user = userEvent.setup();
    const toasts: readonly ToastData[] = [{ message: "Latest" }, { message: "Older" }];
    render(<AppToastStack toasts={toasts} onClose={vi.fn()} testId="app-toast" />);
    const stack = screen.getByTestId("app-toast-stack");
    const olderItem = stack.querySelector<HTMLElement>('[data-toast-stack-index="1"]');
    if (!olderItem) throw new Error("Expected a second stacked toast");

    await user.tab();
    await user.tab();
    const olderClose = within(olderItem).getByRole("button", { name: CLOSE_LABEL });
    expect(olderClose).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(stack).toHaveAttribute("data-expanded", "false");
    const frontClose = within(screen.getByTestId("app-toast")).getByRole("button", { name: CLOSE_LABEL });
    expect(frontClose).toHaveFocus();
  });

  it("keeps the stack pointer-interactive and supports click/focus expansion without hover when requested", () => {
    const toasts: readonly ToastData[] = [{ message: "Latest" }, { message: "Older" }];
    render(<AppToastStack toasts={toasts} onClose={vi.fn()} testId="app-toast" expandOnHover={false} />);
    const stack = screen.getByTestId("app-toast-stack");
    expect(stack).toHaveClass("pointer-events-auto");

    fireEvent.pointerEnter(stack);
    expect(stack).toHaveAttribute("data-expanded", "false");
    fireEvent.click(screen.getByText("Latest"));
    expect(stack).toHaveAttribute("data-expanded", "true");
    fireEvent.pointerLeave(stack);
    expect(stack).toHaveAttribute("data-expanded", "true");
  });

  it("restores focus to the front card when click-collapsing with focus on a back card", async () => {
    const user = userEvent.setup();
    const toasts: readonly ToastData[] = [
      { message: "Latest notice", actions: [{ label: "Undo latest", onClick: vi.fn() }] },
      { message: "Older notice", actions: [{ label: "Open older", onClick: vi.fn() }] },
    ];
    render(<AppToastStack toasts={toasts} onClose={vi.fn()} testId="app-toast" />);
    const stack = screen.getByTestId("app-toast-stack");
    const olderItem = stack.querySelector<HTMLElement>('[data-toast-stack-index="1"]');
    if (!olderItem) throw new Error("Expected a second stacked toast");

    fireEvent.click(screen.getByText("Latest notice"));
    expect(stack).toHaveAttribute("data-expanded", "true");
    const olderAction = within(olderItem).getByRole("button", { name: "Open older" });
    olderAction.focus();
    expect(olderAction).toHaveFocus();

    await user.click(screen.getByText("Latest notice"));
    expect(stack).toHaveAttribute("data-expanded", "false");
    const frontClose = within(screen.getByTestId("app-toast")).getByRole("button", { name: CLOSE_LABEL });
    expect(frontClose).toHaveFocus();
  });

  it("restores focus to a remaining card when a focused back toast is dismissed", async () => {
    const user = userEvent.setup();
    act(() => {
      useUiStore.getState().showToast("First");
    });
    act(() => {
      useUiStore.getState().showToast("Second");
    });
    render(<ConnectedToastStack />);
    const stack = screen.getByTestId("app-toast-stack");
    fireEvent.click(within(stack).getByText("Second"));
    expect(stack).toHaveAttribute("data-expanded", "true");
    const olderItem = stack.querySelector<HTMLElement>('[data-toast-stack-index="1"]');
    if (!olderItem) throw new Error("Expected a second stacked toast");
    const olderClose = within(olderItem).getByRole("button", { name: CLOSE_LABEL });
    olderClose.focus();
    expect(olderClose).toHaveFocus();

    await user.click(olderClose);
    expect(screen.queryByText("First")).not.toBeInTheDocument();
    const frontClose = within(screen.getByTestId("app-toast")).getByRole("button", { name: CLOSE_LABEL });
    expect(frontClose).toHaveFocus();
  });

  it("preserves focus when coalescing replaces the same toast with a new object", () => {
    const keepToast = (id: string): ToastData => {
      const compose = (items: { id: string; label: string }[]) => ({
        message: `Kept ${items.map((item) => item.label).join("/")}`,
        actions: [{ label: "Undo", onClick: vi.fn() }],
      });
      const items = [{ id, label: id.toUpperCase() }];
      return { ...compose(items), coalesce: { key: "keep", items, compose } };
    };
    act(() => {
      useUiStore.getState().showToast(keepToast("a"));
    });
    render(<ConnectedToastStack />);
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => {
      undo.focus();
    });
    expect(undo).toHaveFocus();

    act(() => {
      useUiStore.getState().showToast(keepToast("b"));
    });
    expect(screen.getByText("Kept A/B")).toBeVisible();
    expect(screen.getByRole("button", { name: "Undo" })).toBe(undo);
    expect(undo).toHaveFocus();
  });

  it("pauses store timers while expanded and resumes remaining time after collapse", () => {
    vi.useFakeTimers();
    act(() => {
      useUiStore.getState().showToast("First");
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      useUiStore.getState().showToast("Second");
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    render(<ConnectedToastStack />);
    const stack = screen.getByTestId("app-toast-stack");

    act(() => {
      fireEvent.pointerEnter(stack);
    });
    expect(useUiStore.getState().toastStackExpanded).toBe(true);
    act(() => {
      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS * 2);
    });
    expect(screen.getByTestId("app-toast")).toHaveTextContent("Second");
    expect(stack).toHaveTextContent("First");

    act(() => {
      fireEvent.pointerLeave(stack);
    });
    expect(useUiStore.getState().toastStackExpanded).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(stack).toHaveTextContent("First");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(stack).not.toHaveTextContent("First");
    expect(screen.getByTestId("app-toast")).toHaveTextContent("Second");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId("app-toast")).not.toBeInTheDocument();
  });

  it("keeps long messages and controls readable inside a narrow stacked layout", () => {
    const toasts: readonly ToastData[] = [
      {
        message:
          "実行中の処理が終わったら、アップデートを適用して再起動します https://example.com/averylongunbrokenpaththatmustremainreadable",
        actions: [{ label: "キャンセル", onClick: vi.fn() }],
      },
      {
        message: "「とても長い名前のテクノロジーニュースまとめフィード」を更新できませんでした",
        severity: "warning",
        actions: [{ label: "詳細を見る", onClick: vi.fn() }],
      },
    ];
    render(
      <div className="w-[min(100%,288px)]">
        <AppToastStack toasts={toasts} onClose={vi.fn()} testId="app-toast" />
      </div>,
    );
    const stack = screen.getByTestId("app-toast-stack");
    expect(stack).toHaveClass("toast-stack");
    expect(screen.getByTestId("app-toast")).toHaveClass("max-w-[min(22rem,calc(100vw-2rem))]");
    expect(screen.getByText(/averylongunbrokenpath/)).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
    fireEvent.pointerEnter(stack);
    expect(screen.getByText(/とても長い名前/)).toBeVisible();
    expect(screen.getByRole("button", { name: "詳細を見る" })).toBeVisible();
  });

  it("removes stack transition movement under reduced motion", () => {
    const motionCss = readFileSync(join(process.cwd(), "src/styles/motion.css"), "utf8");
    const reducedMotionCss = motionCss.slice(motionCss.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(motionCss).toMatch(/\.toast-stack-item\s*\{[\s\S]*?transition:\s*[\s\S]*?--motion-duration-popup/);
    expect(motionCss).toMatch(/\.toast-stack--expanded > \.toast-stack-item\s*\{[^}]*transform:\s*none;/);
    expect(motionCss).toMatch(
      /\.toast-stack--expanded\s*\{[^}]*max-height:\s*calc\(100dvh - 2rem\);[^}]*overflow-y:\s*auto;/,
    );
    expect(motionCss).toMatch(/\.toast-bottom-stack \.toast-stack--collapsed-stack\s*\{[^}]*margin-top:\s*0\.75rem;/);
    expect(motionCss).toMatch(
      /\.toast-bottom-stack \.toast-stack--expanded\s*\{[^}]*max-height:\s*none;[^}]*overflow:\s*visible;/,
    );
    expect(motionCss).toMatch(
      /\.toast-rail-layout--docked \.toast-stack--expanded\s*\{[^}]*max-height:\s*none;[^}]*overflow:\s*visible;/,
    );
    expect(reducedMotionCss).toMatch(/\.toast-stack-item\s*\{\s*transition-duration:\s*0ms;/);
  });
});
