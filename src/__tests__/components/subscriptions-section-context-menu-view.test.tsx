import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { SubscriptionsSectionContextMenuView } from "@/components/reader/subscriptions-section-context-menu-view";
import { ContextMenu } from "@/design-system/context-menu";

describe("SubscriptionsSectionContextMenuView", () => {
  it("renders subscription section actions and delegates clicks", async () => {
    const user = userEvent.setup();
    const onOpenSubscriptionsIndex = vi.fn();
    const onExpandAllFolders = vi.fn();
    const onCollapseAllFolders = vi.fn();

    render(
      <ContextMenu.Root open>
        <SubscriptionsSectionContextMenuView
          openSubscriptionsIndexLabel="Open subscriptions index"
          expandAllFoldersLabel="Expand all folders"
          collapseAllFoldersLabel="Collapse all folders"
          onOpenSubscriptionsIndex={onOpenSubscriptionsIndex}
          onExpandAllFolders={onExpandAllFolders}
          onCollapseAllFolders={onCollapseAllFolders}
        />
      </ContextMenu.Root>,
    );

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Open subscriptions index",
      "Expand all folders",
      "Collapse all folders",
    ]);

    await user.click(screen.getByRole("menuitem", { name: "Open subscriptions index" }));
    await user.click(screen.getByRole("menuitem", { name: "Expand all folders" }));
    await user.click(screen.getByRole("menuitem", { name: "Collapse all folders" }));

    expect(screen.getByRole("menuitem", { name: "Open subscriptions index" })).toHaveAttribute(
      "data-action-id",
      "subscriptions-open-index",
    );
    expect(screen.getByRole("menuitem", { name: "Expand all folders" })).toHaveAttribute(
      "data-action-id",
      "subscriptions-expand-all-folders",
    );
    expect(screen.getByRole("menuitem", { name: "Collapse all folders" })).toHaveAttribute(
      "data-action-id",
      "subscriptions-collapse-all-folders",
    );
    expect(onOpenSubscriptionsIndex).toHaveBeenCalledTimes(1);
    expect(onExpandAllFolders).toHaveBeenCalledTimes(1);
    expect(onCollapseAllFolders).toHaveBeenCalledTimes(1);
  });

  it("keeps all actions available when there are no folders", async () => {
    const user = userEvent.setup();
    const onOpenSubscriptionsIndex = vi.fn();
    const onExpandAllFolders = vi.fn();
    const onCollapseAllFolders = vi.fn();

    render(
      <ContextMenu.Root open>
        <SubscriptionsSectionContextMenuView
          openSubscriptionsIndexLabel="Open subscriptions index"
          expandAllFoldersLabel="Expand all folders"
          collapseAllFoldersLabel="Collapse all folders"
          hasFolders={false}
          onOpenSubscriptionsIndex={onOpenSubscriptionsIndex}
          onExpandAllFolders={onExpandAllFolders}
          onCollapseAllFolders={onCollapseAllFolders}
        />
      </ContextMenu.Root>,
    );

    await user.click(screen.getByRole("menuitem", { name: "Open subscriptions index" }));
    await user.click(screen.getByRole("menuitem", { name: "Expand all folders" }));
    await user.click(screen.getByRole("menuitem", { name: "Collapse all folders" }));

    expect(onOpenSubscriptionsIndex).toHaveBeenCalledTimes(1);
    expect(onExpandAllFolders).toHaveBeenCalledTimes(1);
    expect(onCollapseAllFolders).toHaveBeenCalledTimes(1);
  });
});
