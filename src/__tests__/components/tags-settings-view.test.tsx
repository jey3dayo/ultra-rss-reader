import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TagsSettingsView } from "@/components/settings/tags-settings-view";

const labels = {
  title: "Tags",
  feedTagsHint: "Tags apply to articles. Use labels in Subscriptions to organize feeds.",
  savedHeading: "Saved tags",
  emptyState: "No tags.",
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

    expect(within(row).getByTestId("tags-settings-icon-tag-later")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Edit Later" }));
    await user.click(within(row).getByRole("button", { name: "Delete Later" }));

    expect(onEdit).toHaveBeenCalledWith(tag.id);
    expect(onDelete).toHaveBeenCalledWith(tag.id);
  });

  it("keeps the same fixed marker frame for colored, unset, and gray tags", () => {
    const tags = [
      { id: "tag-later", name: "Later", color: "#cf7868" },
      { id: "tag-snap", name: "Snap", color: null },
      { id: "tag-gray", name: "Gray", color: "#9ca3af" },
    ];
    render(<TagsSettingsView {...labels} tags={tags} onEdit={vi.fn()} onDelete={vi.fn()} />);

    for (const tag of tags) {
      const row = screen.getByTestId(`tags-settings-row-${tag.id}`);
      const marker = within(row).getByTestId(`tags-settings-icon-${tag.id}`);
      const name = within(row).getByText(tag.name);
      expect(marker).toHaveClass("mt-1", "size-4", "shrink-0", "rounded-full");
      expect(marker.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(marker.nextElementSibling?.contains(name)).toBe(true);
    }

    const coloredMarker = within(screen.getByTestId("tags-settings-row-tag-later")).getByTestId(
      "tags-settings-icon-tag-later",
    );
    expect(coloredMarker.style.backgroundColor).toBe("rgb(207, 120, 104)");
    expect(coloredMarker).not.toHaveClass("border");

    const grayMarker = within(screen.getByTestId("tags-settings-row-tag-gray")).getByTestId(
      "tags-settings-icon-tag-gray",
    );
    expect(grayMarker.style.backgroundColor).toBe("rgb(156, 163, 175)");
    expect(grayMarker).not.toHaveClass("border");

    const unsetMarker = within(screen.getByTestId("tags-settings-row-tag-snap")).getByTestId(
      "tags-settings-icon-tag-snap",
    );
    expect(unsetMarker.style.backgroundColor).toBe("");
    expect(unsetMarker).toHaveClass("border", "border-foreground-muted", "bg-transparent");
  });

  it("keeps the marker frame stable when a tag color is set or cleared", () => {
    const base = { id: "tag-later", name: "Later" };
    const { rerender } = render(
      <TagsSettingsView {...labels} tags={[{ ...base, color: "#cf7868" }]} onEdit={vi.fn()} onDelete={vi.fn()} />,
    );
    const coloredMarker = screen.getByTestId("tags-settings-icon-tag-later");
    expect(coloredMarker.style.backgroundColor).toBe("rgb(207, 120, 104)");
    expect(coloredMarker).toHaveClass("mt-1", "size-4", "shrink-0", "rounded-full");
    expect(coloredMarker).not.toHaveClass("border");

    rerender(<TagsSettingsView {...labels} tags={[{ ...base, color: null }]} onEdit={vi.fn()} onDelete={vi.fn()} />);
    const unsetMarker = screen.getByTestId("tags-settings-icon-tag-later");
    expect(unsetMarker.style.backgroundColor).toBe("");
    expect(unsetMarker).toHaveClass("mt-1", "size-4", "shrink-0", "rounded-full");
    expect(unsetMarker).toHaveClass("border", "border-foreground-muted", "bg-transparent");
    expect(unsetMarker.nextElementSibling?.contains(screen.getByText("Later"))).toBe(true);
  });
});
