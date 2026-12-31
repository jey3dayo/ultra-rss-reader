import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { SmartViewsView } from "@/components/reader/smart-views-view";

describe("SmartViewsView", () => {
  it("renders unread and starred actions with counts", async () => {
    const user = userEvent.setup();
    const onSelectSmartView = vi.fn();

    render(
      <SmartViewsView
        title="Smart views"
        views={[
          { kind: "unread", label: "Unread", count: 12, showCount: true, isSelected: true },
          { kind: "starred", label: "Starred", count: 3, showCount: true, isSelected: false },
        ]}
        onSelectSmartView={onSelectSmartView}
      />,
    );

    expect(screen.getByText("Smart views")).toBeInTheDocument();
    expect(screen.getByText("Smart views")).toHaveClass(
      "select-none",
      "px-1.5",
      "system-micro",
      "text-[var(--sidebar-foreground-tertiary)]",
    );

    const unreadButton = screen.getByRole("button", { name: /Unread/ });
    const starredButton = screen.getByRole("button", { name: /Starred/ });

    expect(unreadButton).toHaveAttribute("aria-pressed", "true");
    expect(starredButton).toHaveAttribute("aria-pressed", "false");
    expect(unreadButton).toHaveClass("w-full");
    expect(unreadButton).toHaveClass("rounded-lg");
    expect(starredButton).toHaveClass("w-full");
    expect(starredButton).toHaveClass("rounded-lg");
    expect(unreadButton).toHaveClass("bg-[var(--semantic-tone-unread-nav-selected-surface)]");
    expect(unreadButton).toHaveClass("text-[var(--semantic-tone-unread-sidebar-foreground)]");
    expect(unreadButton).not.toHaveClass("before:bg-primary/85");
    expect(unreadButton).not.toHaveClass("before:absolute");
    const unreadIndicator = unreadButton.querySelector<HTMLElement>('[data-sidebar-selection-indicator="true"]');
    expect(unreadIndicator).toHaveClass("left-0", "inset-y-1.5", "w-0.5", "rounded-full", "bg-primary/85");
    expect(starredButton.querySelector('[data-sidebar-selection-indicator="true"]')).toBeNull();
    expect(screen.getByText("Unread")).toHaveClass("font-semibold");
    expect(unreadButton).not.toHaveAttribute("style");
    expect(starredButton).toHaveClass("hover:text-[var(--semantic-tone-starred-sidebar-foreground)]");
    expect(starredButton).not.toHaveAttribute("style");
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("12")).toHaveClass("text-[var(--semantic-tone-unread-sidebar-foreground)]", "opacity-80");
    expect(screen.getByText("3")).toHaveClass("text-[var(--sidebar-foreground-muted-strong)]");

    await user.click(starredButton);
    expect(onSelectSmartView).toHaveBeenCalledWith("starred");
  });

  it("reserves the sidebar scrollbar lane so smart view counts share the row rail", () => {
    render(
      <SmartViewsView
        title="Smart views"
        views={[{ kind: "unread", label: "Unread", count: 112, showCount: true, isSelected: false }]}
        onSelectSmartView={vi.fn()}
      />,
    );

    const container = screen.getByText("Smart views").parentElement;

    expect(container).toHaveClass("py-2", "pl-3", "pr-[calc(0.75rem+6px)]");
    expect(container).not.toHaveClass("px-3");
    expect(screen.getByText("Unread")).toHaveClass("min-w-0", "truncate");
    expect(screen.getByText("112")).toHaveClass("min-w-8", "shrink-0", "justify-end", "text-right");
  });
});
