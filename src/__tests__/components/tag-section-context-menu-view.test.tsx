import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TagSectionContextMenuView } from "@/components/reader/tag-section-context-menu-view";
import { ContextMenu } from "@/design-system/context-menu";

describe("TagSectionContextMenuView", () => {
  it("opens legacy tag management without giving it a create action", async () => {
    const user = userEvent.setup();
    const onManageTags = vi.fn();

    render(
      <ContextMenu.Root open>
        <TagSectionContextMenuView manageTagsLabel="Manage legacy article tags" onManageTags={onManageTags} />
      </ContextMenu.Root>,
    );

    const menuItem = screen.getByRole("menuitem", { name: "Manage legacy article tags" });
    expect(screen.getAllByRole("menuitem")).toEqual([menuItem]);
    await user.click(menuItem);
    expect(onManageTags).toHaveBeenCalledOnce();
  });
});
