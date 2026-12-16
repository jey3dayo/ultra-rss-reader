import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TagsSettingsView } from "@/components/settings/tags-settings-view";

const labels = {
  title: "Legacy article tags",
  feedTagsHint: "Use stars for articles. Add subscription tags from Manage subscriptions.",
  savedHeading: "Saved tags",
  emptyState: "No legacy article tags.",
  editAriaLabel: (name: string) => `Edit ${name}`,
  deleteAriaLabel: (name: string) => `Delete ${name}`,
};

describe("TagsSettingsView", () => {
  it("explains subscription tagging without a legacy creation form", () => {
    render(<TagsSettingsView {...labels} tags={[]} onEdit={vi.fn()} onDelete={vi.fn()} />);

    expect(screen.getByText(labels.emptyState)).toHaveClass("text-foreground-soft");
    expect(screen.getByText(labels.feedTagsHint)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create" })).not.toBeInTheDocument();
  });

  it("lets users edit or delete an existing legacy tag", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const tag = { id: "tag-later", name: "Later", color: "#cf7868" };
    render(<TagsSettingsView {...labels} tags={[tag]} onEdit={onEdit} onDelete={onDelete} />);
    const row = screen.getByTestId("tags-settings-row-tag-later");

    expect(within(row).getByTestId("tags-settings-color-dot-tag-later")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Edit Later" }));
    await user.click(within(row).getByRole("button", { name: "Delete Later" }));

    expect(onEdit).toHaveBeenCalledWith(tag.id);
    expect(onDelete).toHaveBeenCalledWith(tag.id);
  });
});
