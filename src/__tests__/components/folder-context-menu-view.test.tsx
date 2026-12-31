import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { FolderContextMenuView } from "@/components/reader/folder-context-menu-view";
import { ContextMenu } from "@/design-system/context-menu";
import type { FolderOrderMode } from "@/lib/sidebar/folder-order";

function renderMenu(folderOrderMode: FolderOrderMode, boundary: "top" | "bottom") {
  const onMove = vi.fn();
  render(
    <ContextMenu.Root open>
      <FolderContextMenuView
        markAllReadLabel="Mark all as read"
        markOldUnreadReadLabel="Mark old unread as read"
        oldUnreadDayLabel={(days) => `${days} days`}
        editLabel="Edit…"
        onRename={vi.fn()}
        resetOrderLabel="Reset folder order"
        folderOrderMode={folderOrderMode}
        movement={{
          upDisabled: boundary === "top",
          downDisabled: boundary === "bottom",
          upLabel: "Move up one",
          downLabel: "Move down one",
          onMove,
        }}
        onMarkAllRead={vi.fn()}
        onMarkOldUnreadRead={vi.fn()}
        onResetOrder={vi.fn()}
      />
    </ContextMenu.Root>,
  );
  return onMove;
}

describe("FolderContextMenuView", () => {
  it("shows moves at the start of named order and leaves the upper boundary disabled", () => {
    const onMove = renderMenu("name", "top");

    expect(screen.queryByRole("menuitem", { name: "Reset folder order" })).not.toBeInTheDocument();
    const up = screen.getByRole("menuitem", { name: "Move up one" });
    expect(up).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(up);
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down one" }));
    expect(onMove).toHaveBeenCalledWith("down");
  });

  it("keeps manual-order reset and disables moving past the bottom", () => {
    const onMove = renderMenu("manual", "bottom");

    expect(screen.getByRole("menuitem", { name: "Reset folder order" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Move down one" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up one" }));
    expect(onMove).toHaveBeenCalledWith("up");
  });
});
