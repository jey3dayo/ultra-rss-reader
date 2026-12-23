import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SidebarSectionToggle } from "@/design-system";

describe("SidebarSectionToggle", () => {
  it("uses the softened sidebar hover surface and toggles on click", () => {
    const onToggle = vi.fn();

    render(<SidebarSectionToggle label="Feeds" isOpen={true} onToggle={onToggle} />);

    const button = screen.getByRole("button", { name: "Feeds" });

    expect(button).toHaveClass("motion-disclosure-trigger", "rounded-lg", "select-none", "hover:bg-surface-1/72");
    expect(button).toHaveClass("focus-visible:bg-[var(--sidebar-hover-surface)]", "focus-visible:ring-0");
    expect(button).not.toHaveClass("focus-visible:ring-focus-ring");
    expect(button.querySelector("svg")?.parentElement).toHaveClass("min-w-8", "justify-end", "text-right");
    expect(button.querySelector("svg")).toHaveClass("size-3.5");
    expect(button.querySelector("svg")).toHaveClass("translate-x-[3px]");
    expect(button.querySelector("svg")).toHaveClass("text-sidebar-foreground/54");
    expect(button.querySelector("svg")).toHaveClass("motion-disclosure-icon");
    expect(screen.getByText("Feeds")).toHaveClass("system-micro", "text-[var(--sidebar-foreground-tertiary)]");

    fireEvent.click(button);

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("renders a header action in the shared right rail without toggling", () => {
    const onToggle = vi.fn();
    const onAction = vi.fn();

    render(
      <SidebarSectionToggle
        label="Feed tags"
        isOpen={true}
        onToggle={onToggle}
        headerAction={
          <button type="button" onClick={onAction}>
            Manage
          </button>
        }
      />,
    );

    const action = screen.getByRole("button", { name: "Manage" });
    const rail = action.parentElement;

    expect(rail).toHaveClass("min-w-8", "justify-end", "text-right");
    expect(rail?.querySelector("svg")).toBeNull();
    expect(screen.getByRole("button", { name: "Feed tags" }).querySelector("svg")).toHaveClass(
      "size-3.5",
      "translate-x-[3px]",
    );

    fireEvent.click(action);

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Feed tags" }));

    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
