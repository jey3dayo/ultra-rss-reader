import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SidebarSectionToggle } from "@/design-system";
import { ContextMenu } from "@/design-system/context-menu";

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

  it("toggles with click, Enter, and Space and rotates the chevron by open state", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();

    const { rerender } = render(<SidebarSectionToggle label="Tags" isOpen={true} onToggle={onToggle} />);
    const button = screen.getByRole("button", { name: "Tags" });
    const chevron = button.querySelector("svg");

    expect(chevron).not.toHaveClass("-rotate-90");

    fireEvent.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onToggle).toHaveBeenCalledTimes(3);

    rerender(<SidebarSectionToggle label="Tags" isOpen={false} onToggle={onToggle} />);
    expect(button.querySelector("svg")).toHaveClass("-rotate-90");
  });

  it("opens the context menu from right-click, Shift+F10, and the menu key without toggling", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const onManage = vi.fn();

    render(
      <SidebarSectionToggle
        label="Feed tags"
        isOpen={false}
        onToggle={onToggle}
        contextMenu={
          <ContextMenu.Portal>
            <ContextMenu.Positioner>
              <ContextMenu.Popup>
                <ContextMenu.Item onClick={onManage}>Manage feed tags</ContextMenu.Item>
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        }
      />,
    );

    const button = screen.getByRole("button", { name: "Feed tags" });

    fireEvent.contextMenu(button);
    expect(await screen.findByRole("menuitem", { name: "Manage feed tags" })).toBeVisible();
    await user.keyboard("{Escape}");

    button.focus();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    expect(await screen.findByRole("menuitem", { name: "Manage feed tags" })).toBeVisible();
    await user.keyboard("{Escape}");

    fireEvent.keyDown(button, { key: "ContextMenu" });
    await user.click(await screen.findByRole("menuitem", { name: "Manage feed tags" }));

    expect(onManage).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });
});
