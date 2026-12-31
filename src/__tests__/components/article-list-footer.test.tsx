import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { flushTestResizeObservers, getTestResizeObservers } from "@tests/setup";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ArticleListFooter } from "@/components/reader/article-list-footer";

function mockFooterLayout(buttonWidths: number[], contentWidths: number[]) {
  return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-visible-modes")) {
      return new DOMRect(100, 200, 250, 44);
    }

    if (this.matches("button")) {
      const index = Array.from(this.parentElement?.querySelectorAll("button") ?? []).indexOf(this);
      return new DOMRect(100 + index * 100, 200, buttonWidths[index] ?? 0, 44);
    }

    if (this.matches('[data-filter-toggle-content="true"]')) {
      const button = this.closest("button");
      if (!(button instanceof HTMLButtonElement)) return new DOMRect(0, 0, 0, 0);
      const index = Array.from(button.parentElement?.querySelectorAll("button") ?? []).indexOf(button);
      return new DOMRect(100 + index * 100 + 12, 204, contentWidths[index] ?? 0, 32);
    }

    return new DOMRect(0, 0, 0, 0);
  });
}

describe("ArticleListFooter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps inset target geometry and semantic tones while placing the selected surface on the sliding indicator", async () => {
    const user = userEvent.setup();
    const onSetViewMode = vi.fn();

    const { container } = render(
      <ArticleListFooter viewMode="unread" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />,
    );

    const footer = container.firstElementChild;
    expect(footer).toHaveClass("flex", "min-h-11", "items-center", "justify-center");
    const group = screen.getByRole("group");
    expect(group).toHaveClass("flex", "items-center", "gap-1");

    const unreadButton = screen.getByRole("button", { name: /unread/i });
    const unreadContent = unreadButton.querySelector('[data-filter-toggle-content="true"]');
    const unreadIcon = unreadContent?.querySelector("span");
    const starredButton = screen.getByRole("button", { name: /starred/i });
    const starredIcon = starredButton.querySelector("svg");
    const allButton = screen.getByRole("button", { name: /all/i });
    const indicator = screen.getByTestId("sliding-selection-indicator");

    expect(unreadButton).toHaveAttribute("aria-pressed", "true");
    expect(allButton).toHaveAttribute("aria-pressed", "false");
    expect(starredButton).toHaveAttribute("aria-pressed", "false");
    expect(unreadButton).toHaveClass("text-foreground-soft");
    expect(unreadButton).toHaveClass("hover:text-[var(--semantic-tone-unread-content-foreground)]");
    expect(unreadButton).toHaveClass("data-[pressed]:text-[var(--semantic-tone-unread-content-foreground)]");
    expect(unreadButton).toHaveClass("h-11", "rounded-md", "font-medium");
    expect(unreadButton).not.toHaveClass("sm:h-7");
    expect(unreadButton).toHaveClass("focus-visible:bg-transparent", "focus-visible:outline-none");
    expect(unreadButton).toHaveClass(
      "focus-visible:[&_[data-filter-toggle-content]]:ring-2",
      "focus-visible:[&_[data-filter-toggle-content]]:ring-focus-ring",
    );
    expect(unreadContent).not.toBeNull();
    expect(unreadButton).toHaveClass(
      "[&_[data-filter-toggle-content]]:rounded-md",
      "[&_[data-filter-toggle-content]]:px-3.5",
      "[&_[data-filter-toggle-content]]:py-2",
    );
    expect(starredButton).toHaveClass("text-foreground-soft");
    expect(starredButton).toHaveClass("hover:text-[var(--semantic-tone-starred-content-foreground)]");
    expect(starredButton).toHaveClass("data-[pressed]:text-[var(--semantic-tone-starred-content-foreground)]");
    expect(starredButton).toHaveClass("h-11", "rounded-md", "font-medium");
    expect(allButton).toHaveClass("data-[pressed]:bg-transparent");
    expect(allButton).toHaveClass("bg-transparent", "shadow-none");
    expect(allButton).toHaveClass("data-[pressed]:hover:[&_[data-filter-toggle-content]]:bg-transparent");
    expect(allButton).toHaveClass("data-[pressed]:focus-visible:[&_[data-filter-toggle-content]]:bg-transparent");
    expect(allButton).not.toHaveClass("data-[pressed]:[&_[data-filter-toggle-content]]:bg-surface-2/72");
    expect(allButton).not.toHaveClass("dark:data-[pressed]:[&_[data-filter-toggle-content]]:bg-surface-3/72");
    expect(allButton).not.toHaveClass("data-[pressed]:[&_[data-filter-toggle-content]]:shadow-active-inset-highlight");
    expect(allButton).not.toHaveClass("data-[pressed]:shadow-[var(--control-chip-pressed-shadow)]");
    expect(group).toContainElement(unreadButton);
    expect(group).not.toContainElement(indicator);

    expect(indicator).toHaveAttribute("aria-hidden", "true");
    expect(indicator).toHaveAttribute("data-selected-mode", "unread");
    expect(indicator).toHaveClass(
      "pointer-events-none",
      "absolute",
      "z-0",
      "rounded-md",
      "bg-surface-2/72",
      "shadow-active-inset-highlight",
      "transition-[transform,width,height]",
      "duration-(--motion-duration-contextual)",
      "ease-standard",
      "motion-safe:-mt-px",
      "motion-reduce:transition-none",
      "dark:bg-surface-3/72",
    );

    expect(unreadIcon).not.toBeNull();
    expect(unreadIcon).toHaveClass("bg-[var(--tone-unread)]");
    expect(unreadIcon).toHaveClass("text-[var(--tone-unread)]");
    expect(unreadIcon).toHaveClass("border-[var(--tone-unread-border)]");

    expect(starredIcon).not.toBeNull();
    expect(starredIcon).not.toHaveClass("text-[var(--tone-starred)]");
    expect(starredIcon).not.toHaveClass("fill-[var(--tone-starred)]");

    await user.click(starredButton);

    expect(onSetViewMode).toHaveBeenCalledWith("starred");
  });

  it("updates indicator geometry to the latest selection and follows resize observations", () => {
    const buttonWidths = [96, 76, 112];
    const contentWidths = [72, 52, 88];
    mockFooterLayout(buttonWidths, contentWidths);
    const onSetViewMode = vi.fn();
    const { rerender, unmount } = render(
      <ArticleListFooter viewMode="unread" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />,
    );

    const indicator = () => screen.getByTestId("sliding-selection-indicator");
    expect(indicator()).toHaveStyle({
      width: "72px",
      height: "32px",
      transform: "translate3d(12px, 6px, 0)",
    });

    rerender(<ArticleListFooter viewMode="all" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />);
    expect(indicator()).toHaveAttribute("data-selected-mode", "all");
    expect(indicator()).toHaveStyle({
      width: "52px",
      height: "32px",
      transform: "translate3d(112px, 6px, 0)",
    });

    rerender(
      <ArticleListFooter viewMode="starred" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />,
    );
    expect(indicator()).toHaveStyle({
      width: "88px",
      height: "32px",
      transform: "translate3d(212px, 6px, 0)",
    });

    // Rapid selections settle on the latest requested mode.
    rerender(
      <ArticleListFooter viewMode="unread" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />,
    );
    rerender(
      <ArticleListFooter viewMode="starred" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />,
    );
    rerender(<ArticleListFooter viewMode="all" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />);
    expect(indicator()).toHaveAttribute("data-selected-mode", "all");
    expect(indicator()).toHaveStyle({
      width: "52px",
      height: "32px",
      transform: "translate3d(112px, 6px, 0)",
    });

    const observer = getTestResizeObservers().at(-1);
    expect(observer).toBeDefined();
    contentWidths[1] = 64;
    buttonWidths[1] = 88;
    act(() => flushTestResizeObservers());
    expect(indicator()).toHaveStyle({ width: "64px", transform: "translate3d(112px, 6px, 0)" });

    unmount();
    expect(observer?.isDisconnected()).toBe(true);
  });

  it("clears stale indicator geometry when the selected mode is removed from modes", () => {
    mockFooterLayout([96, 76, 112], [72, 52, 88]);
    const onSetViewMode = vi.fn();
    const { rerender } = render(
      <ArticleListFooter viewMode="unread" modes={["unread", "all", "starred"]} onSetViewMode={onSetViewMode} />,
    );

    expect(screen.getByTestId("sliding-selection-indicator")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /unread/i })).toHaveAttribute("aria-pressed", "true");

    rerender(<ArticleListFooter viewMode="unread" modes={["all", "starred"]} onSetViewMode={onSetViewMode} />);
    expect(screen.queryByTestId("sliding-selection-indicator")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /unread/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /all/i })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /starred/i })).toHaveAttribute("aria-pressed", "false");

    rerender(<ArticleListFooter viewMode="all" modes={["all", "starred"]} onSetViewMode={onSetViewMode} />);
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveAttribute("data-selected-mode", "all");
  });

  it.each(["unread", "starred"] as const)(
    "dims only the selected indicator when the selected %s mode is disabled",
    (mode) => {
      const otherMode = mode === "unread" ? "starred" : "unread";
      const onSetViewMode = vi.fn();
      const { rerender } = render(
        <ArticleListFooter
          viewMode={mode}
          disabledModes={["unread", "all", "starred"]}
          modes={["unread", "all", "starred"]}
          onSetViewMode={onSetViewMode}
        />,
      );

      const indicator = () => screen.getByTestId("sliding-selection-indicator");
      const selectedButton = screen.getByRole("button", { name: new RegExp(mode, "i") });
      expect(selectedButton).toBeDisabled();
      expect(selectedButton).toHaveAttribute("aria-pressed", "true");
      expect(indicator()).toHaveAttribute("data-selected-mode", mode);
      expect(indicator()).toHaveClass("opacity-[0.45]");

      rerender(
        <ArticleListFooter
          viewMode={mode}
          disabledModes={[]}
          modes={["unread", "all", "starred"]}
          onSetViewMode={onSetViewMode}
        />,
      );
      expect(indicator()).not.toHaveClass("opacity-[0.45]");

      rerender(
        <ArticleListFooter
          viewMode={mode}
          disabledModes={[otherMode]}
          modes={["unread", "all", "starred"]}
          onSetViewMode={onSetViewMode}
        />,
      );
      expect(screen.getByRole("button", { name: new RegExp(mode, "i") })).toBeEnabled();
      expect(screen.getByRole("button", { name: new RegExp(otherMode, "i") })).toBeDisabled();
      expect(indicator()).not.toHaveClass("opacity-[0.45]");
    },
  );

  it("supports keyboard selection and keeps the indicator out of the accessibility tree", async () => {
    const user = userEvent.setup();
    const onSetViewMode = vi.fn();
    render(<ArticleListFooter viewMode="unread" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />);

    const unreadButton = screen.getByRole("button", { name: /unread/i });
    const allButton = screen.getByRole("button", { name: /all/i });
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveAttribute("aria-hidden", "true");

    unreadButton.focus();
    await user.keyboard("{ArrowRight}");
    expect(allButton).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onSetViewMode).toHaveBeenCalledWith("all");
    expect(screen.getByRole("button", { name: /unread/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps click activation synchronous for immediate filtering", () => {
    const onSetViewMode = vi.fn();
    render(<ArticleListFooter viewMode="unread" onSetViewMode={onSetViewMode} modes={["unread", "all", "starred"]} />);

    fireEvent.click(screen.getByRole("button", { name: /all/i }));

    expect(onSetViewMode).toHaveBeenCalledTimes(1);
    expect(onSetViewMode).toHaveBeenCalledWith("all");
  });

  it("hides the footer controls when requested", () => {
    const onSetViewMode = vi.fn();

    const { container } = render(
      <ArticleListFooter
        viewMode="unread"
        hidden={true}
        onSetViewMode={onSetViewMode}
        modes={["unread", "all", "starred"]}
      />,
    );

    expect(container.firstElementChild).toBeNull();
    expect(screen.queryByRole("button", { name: /unread/i })).not.toBeInTheDocument();
  });
});
