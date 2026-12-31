import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createDeferred } from "@tests/helpers/deferred";
import { type ComponentProps, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { TagsSettingsView } from "@/components/settings/tags-settings-view";
import i18n from "@/lib/i18n";

const labels = {
  title: "Tags",
  feedTagsHint: "Tags apply to articles. Use labels in Subscriptions to organize feeds.",
  savedHeading: "Saved tags",
  emptyState: "No tags.",
  editAriaLabel: (name: string) => `Edit ${name}`,
  deleteAriaLabel: (name: string) => `Delete ${name}`,
};

describe("TagsSettingsView", () => {
  it("uses the unified full-width settings layout with a pane-aligned header and scrollbar gutter", () => {
    render(<TagsSettingsView {...labels} tags={[]} onEdit={vi.fn()} onDelete={vi.fn()} />);

    const root = screen.getByTestId("tags-settings-root");
    const scrollArea = screen.getByTestId("settings-content-scroll-area");
    const scrollContent = root.querySelector('[data-slot="scroll-area-content"]');
    const header = screen.getByTestId("settings-content-header");
    expect(scrollContent).toHaveClass("w-full", "px-5", "sm:px-6");
    expect(scrollContent).not.toHaveClass("max-w-[640px]", "mx-auto");
    expect(header).toHaveClass("overflow-y-auto", "[scrollbar-gutter:stable_both-edges]");
    expect(header).not.toHaveClass("overflow-hidden");
    expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass("px-[calc(1.25rem+1px+1rem)]");
    expect(scrollArea).toHaveClass("[&>[data-slot='scroll-area-viewport']]:[scrollbar-gutter:stable_both-edges]");
  });

  it("explains subscription tagging without a legacy creation form", () => {
    render(<TagsSettingsView {...labels} tags={[]} onEdit={vi.fn()} onDelete={vi.fn()} />);

    expect(screen.getByText(labels.emptyState)).toHaveClass("text-foreground-soft");
    expect(screen.getByText(labels.feedTagsHint)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create" })).not.toBeInTheDocument();
  });

  it("keeps a visible status line grouped with the create form and owns row dividers on the list", () => {
    const tag = { id: "tag-later", name: "Later", color: "#cf7868" };
    render(
      <TagsSettingsView
        {...labels}
        tags={[tag]}
        createForm={<input aria-label="New tag" />}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const status = screen.getByRole("status");
    const group = status.parentElement;
    expect(status).toHaveClass("min-h-5", "text-(length:--font-size-sm)");
    expect(status).not.toHaveClass("sr-only");
    expect(group).toHaveClass("space-y-2");
    expect(within(group as HTMLElement).getByRole("textbox", { name: "New tag" })).toBeInTheDocument();
    expect(group).not.toHaveClass("space-y-5");
    expect(screen.getByRole("list")).toHaveClass("divide-y", "divide-[color:var(--settings-shell-divider-border)]");
    expect(screen.getByTestId("tags-settings-row-tag-later")).not.toHaveClass("border-b");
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

  it("keeps the same bookmark marker frame for colored, unset, and gray tags", () => {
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
      expect(marker.tagName.toLowerCase()).toBe("svg");
      expect(marker).toHaveClass("lucide-bookmark", "mt-1", "size-4", "shrink-0");
      expect(marker).toHaveAttribute("aria-hidden", "true");
      expect(marker.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(marker.nextElementSibling?.contains(name)).toBe(true);
    }

    const coloredMarker = within(screen.getByTestId("tags-settings-row-tag-later")).getByTestId(
      "tags-settings-icon-tag-later",
    );
    expect(coloredMarker).toHaveAttribute("stroke", "#cf7868");

    const grayMarker = within(screen.getByTestId("tags-settings-row-tag-gray")).getByTestId(
      "tags-settings-icon-tag-gray",
    );
    expect(grayMarker).toHaveAttribute("stroke", "#9ca3af");

    const unsetMarker = within(screen.getByTestId("tags-settings-row-tag-snap")).getByTestId(
      "tags-settings-icon-tag-snap",
    );
    expect(unsetMarker).toHaveAttribute("stroke", "currentColor");
  });

  it("keeps the marker frame stable when a tag color is set or cleared", () => {
    const base = { id: "tag-later", name: "Later" };
    const { rerender } = render(
      <TagsSettingsView {...labels} tags={[{ ...base, color: "#cf7868" }]} onEdit={vi.fn()} onDelete={vi.fn()} />,
    );
    const coloredMarker = screen.getByTestId("tags-settings-icon-tag-later");
    expect(coloredMarker).toHaveAttribute("stroke", "#cf7868");
    expect(coloredMarker).toHaveClass("lucide-bookmark", "mt-1", "size-4", "shrink-0");

    rerender(<TagsSettingsView {...labels} tags={[{ ...base, color: null }]} onEdit={vi.fn()} onDelete={vi.fn()} />);
    const unsetMarker = screen.getByTestId("tags-settings-icon-tag-later");
    expect(unsetMarker).toHaveAttribute("stroke", "currentColor");
    expect(unsetMarker).toHaveClass("lucide-bookmark", "mt-1", "size-4", "shrink-0");
    expect(unsetMarker.nextElementSibling?.contains(screen.getByText("Later"))).toBe(true);
  });
});

describe("TagsSettingsView reordering", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  const orderedTags = [
    { id: "tag-1", name: "Later", color: "#cf7868" },
    { id: "tag-2", name: "Reference", color: null },
    { id: "tag-3", name: "Tech", color: null },
  ];

  function mockRowRects() {
    for (const [index, tag] of orderedTags.entries()) {
      const row = screen.getByTestId(`tags-settings-row-${tag.id}`);
      row.getBoundingClientRect = vi.fn(() => new DOMRect(0, index * 40, 400, 40));
    }
  }

  it("moves rows with arrow keys, keeps focus, and announces the new position", async () => {
    const user = userEvent.setup();
    const onReorder = vi.fn(async () => true);
    const { rerender } = render(
      <TagsSettingsView {...labels} tags={orderedTags} onEdit={vi.fn()} onDelete={vi.fn()} onReorder={onReorder} />,
    );
    const handle = screen.getByRole("button", { name: "Drag Later" });
    handle.focus();

    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(onReorder).toHaveBeenCalledWith(["tag-2", "tag-1", "tag-3"]));
    expect(screen.getByRole("status")).toHaveTextContent("Moved “Later” to position 2 of 3");
    rerender(
      <TagsSettingsView
        {...labels}
        tags={[orderedTags[1], orderedTags[0], orderedTags[2]]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={onReorder}
      />,
    );
    expect(screen.getByRole("button", { name: "Drag Later" })).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    await waitFor(() => expect(onReorder).toHaveBeenLastCalledWith(["tag-1", "tag-2", "tag-3"]));
    expect(screen.getByRole("status")).toHaveTextContent("Moved “Later” to position 1 of 3");
  });

  it("keeps keyboard reorder and its order announcement under reduced motion", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "(prefers-reduced-motion: reduce)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    try {
      const onReorder = vi.fn(async () => true);
      render(
        <TagsSettingsView {...labels} tags={orderedTags} onEdit={vi.fn()} onDelete={vi.fn()} onReorder={onReorder} />,
      );
      const handle = screen.getByRole("button", { name: "Drag Reference" });
      handle.focus();

      await user.keyboard("{ArrowDown}");
      await waitFor(() => expect(onReorder).toHaveBeenCalledWith(["tag-1", "tag-3", "tag-2"]));
      expect(screen.getByRole("status")).toHaveTextContent("Moved “Reference” to position 3 of 3");
      expect(handle).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows an insertion line while dragging and persists only on drop", async () => {
    const onReorder = vi.fn(async () => true);
    render(
      <TagsSettingsView {...labels} tags={orderedTags} onEdit={vi.fn()} onDelete={vi.fn()} onReorder={onReorder} />,
    );
    mockRowRects();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Drag Later" }), {
      button: 0,
      clientX: 20,
      clientY: 20,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 70, pointerId: 1 });

    expect(screen.getByTestId("tags-settings-insertion-line")).toBeInTheDocument();
    expect(onReorder).not.toHaveBeenCalled();

    fireEvent.pointerUp(window, { clientX: 20, clientY: 70, pointerId: 1 });

    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith(["tag-2", "tag-1", "tag-3"]);
    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
  });

  it("cancels a pointer drag with Escape without saving or changing the order", () => {
    const onReorder = vi.fn(async () => true);
    render(
      <TagsSettingsView {...labels} tags={orderedTags} onEdit={vi.fn()} onDelete={vi.fn()} onReorder={onReorder} />,
    );
    mockRowRects();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Drag Later" }), {
      button: 0,
      clientX: 20,
      clientY: 20,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 70, pointerId: 1 });
    expect(screen.getByTestId("tags-settings-insertion-line")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
    fireEvent.pointerUp(window, { clientX: 20, clientY: 70, pointerId: 1 });
    expect(onReorder).not.toHaveBeenCalled();
    expect(screen.getByTestId("tags-settings-row-tag-1")).toBeInTheDocument();
  });

  it("shows an inline reorder failure banner near the list and retries the failed order", async () => {
    const user = userEvent.setup();
    const onRetryReorder = vi.fn();
    const failure = { message: "Tag list is out of date. Try again.", orderedIds: ["tag-2", "tag-1", "tag-3"] };
    const { rerender } = render(
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        reorderFailure={failure}
        onRetryReorder={onRetryReorder}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Failed to save the order: Tag list is out of date. Try again.");
    expect(alert.closest("section")).toContainElement(screen.getByTestId("tags-settings-row-tag-1"));
    expect(within(alert).getByRole("button", { name: "Retry" })).toHaveClass("ml-auto", "shrink-0");
    expect(alert).not.toHaveClass("justify-between");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(onRetryReorder).toHaveBeenCalledWith(failure.orderedIds);

    rerender(
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        reorderFailure={failure}
        onRetryReorder={onRetryReorder}
        reordering
      />,
    );
    expect(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" })).toBeDisabled();

    rerender(
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        reorderFailure={failure}
        onRetryReorder={onRetryReorder}
        actionsDisabled
      />,
    );
    expect(within(screen.getByRole("alert")).getByRole("button", { name: "Retry" })).toBeDisabled();
  });

  it("offers a list reload instead of retry when the failed order is stale", async () => {
    const user = userEvent.setup();
    const onRetryReorder = vi.fn();
    const retryLoad = vi.fn();
    render(
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        reorderFailure={{ message: "Tag list is out of date. Try again.", orderedIds: ["tag-2", "tag-1"] }}
        onRetryReorder={onRetryReorder}
        retryLoad={retryLoad}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Couldn't verify whether the order was saved. Reload the list and reorder again.");
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    expect(retryLoad).toHaveBeenCalledTimes(1);
    expect(onRetryReorder).not.toHaveBeenCalled();
  });

  it("does not steal focus when the user moves elsewhere during a stale reload", async () => {
    const user = userEvent.setup();
    const pending = createDeferred<boolean>();
    const retryLoad = vi.fn(() => pending.promise);
    render(
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={vi.fn(async () => true)}
        reorderFailure={{ message: "Tag list is out of date. Try again.", orderedIds: ["tag-2", "tag-1"] }}
        onRetryReorder={vi.fn()}
        retryLoad={retryLoad}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Reload" }));
    const otherHandle = screen.getByRole("button", { name: "Drag Tech" });
    otherHandle.focus();
    await act(async () => {
      pending.resolve(true);
      await pending.promise;
    });

    await waitFor(() => expect(otherHandle).toHaveFocus());
  });

  it("returns focus to the reload action after a failed reload without stealing it later", async () => {
    const user = userEvent.setup();
    const retryLoad = vi.fn(async () => false);
    const failure = { message: "Tag list is out of date. Try again.", orderedIds: ["tag-2", "tag-1"] };
    const renderView = (reorderFailure: typeof failure | null) => (
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={vi.fn(async () => true)}
        reorderFailure={reorderFailure}
        onRetryReorder={vi.fn()}
        retryLoad={retryLoad}
      />
    );
    const { rerender } = render(renderView(failure));

    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reload" })).toHaveFocus());

    rerender(renderView(null));
    expect(screen.getByRole("button", { name: "Drag Later" })).not.toHaveFocus();
  });

  it("localizes the reorder failure banner in Japanese", async () => {
    await i18n.changeLanguage("ja");
    render(
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        reorderFailure={{ message: "Tag list is out of date. Try again.", orderedIds: ["tag-2", "tag-1", "tag-3"] }}
        onRetryReorder={vi.fn()}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("並び順を保存できませんでした: Tag list is out of date. Try again.");
    expect(within(alert).getByRole("button", { name: "再試行" })).toBeInTheDocument();
  });

  it("restores focus to the moved handle after pending save so the next arrow move works", async () => {
    const user = userEvent.setup();
    const pending = createDeferred<boolean>();
    const calls: string[][] = [];
    const byId = new Map(orderedTags.map((tag) => [tag.id, tag]));
    const props: Omit<ComponentProps<typeof TagsSettingsView>, "tags" | "onReorder" | "reordering"> = {
      ...labels,
      onEdit: vi.fn(),
      onDelete: vi.fn(),
    };

    function Harness() {
      const [tags, setTags] = useState(orderedTags);
      const [reordering, setReordering] = useState(false);
      const onReorder = async (orderedIds: readonly string[]) => {
        calls.push([...orderedIds]);
        setReordering(true);
        setTags(
          orderedIds.flatMap((id) => {
            const tag = byId.get(id);
            return tag ? [tag] : [];
          }),
        );
        const saved = await pending.promise;
        setReordering(false);
        return saved;
      };
      return <TagsSettingsView {...props} tags={tags} onReorder={onReorder} reordering={reordering} />;
    }

    render(<Harness />);
    const handle = screen.getByRole("button", { name: "Drag Later" });
    handle.focus();

    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(calls).toEqual([["tag-2", "tag-1", "tag-3"]]));
    const disabledHandle = screen.getByRole("button", { name: "Drag Later" });
    expect(disabledHandle).toBeDisabled();
    if (document.activeElement === disabledHandle) disabledHandle.blur();

    await act(async () => {
      pending.resolve(true);
      await pending.promise;
    });

    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Later" })).toBeEnabled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Later" })).toHaveFocus());

    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(calls).toEqual([
        ["tag-2", "tag-1", "tag-3"],
        ["tag-1", "tag-2", "tag-3"],
      ]),
    );
  });

  it("latches drag cancellation when reordering is disabled and does not save after re-enable", () => {
    const onReorder = vi.fn(async () => true);
    const renderView = (reordering: boolean) => (
      <TagsSettingsView
        {...labels}
        tags={orderedTags}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={onReorder}
        reordering={reordering}
      />
    );
    const { rerender } = render(renderView(false));
    mockRowRects();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Drag Later" }), {
      button: 0,
      clientX: 20,
      clientY: 20,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 70, pointerId: 1 });
    expect(screen.getByTestId("tags-settings-insertion-line")).toBeInTheDocument();

    rerender(renderView(true));
    rerender(renderView(false));
    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
    expect(screen.getByTestId("tags-settings-row-tag-1")).not.toHaveClass("opacity-60");
    fireEvent.pointerUp(window, { clientX: 20, clientY: 70, pointerId: 1 });

    expect(onReorder).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
  });

  it("latches drag cancellation when the dragged row disappears and is restored", () => {
    const onReorder = vi.fn(async () => true);
    const renderView = (tags: typeof orderedTags) => (
      <TagsSettingsView {...labels} tags={tags} onEdit={vi.fn()} onDelete={vi.fn()} onReorder={onReorder} />
    );
    const { rerender } = render(renderView(orderedTags));
    mockRowRects();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Drag Later" }), {
      button: 0,
      clientX: 20,
      clientY: 20,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 70, pointerId: 1 });
    expect(screen.getByTestId("tags-settings-insertion-line")).toBeInTheDocument();

    rerender(renderView(orderedTags.slice(1)));
    rerender(renderView(orderedTags));
    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
    expect(screen.getByTestId("tags-settings-row-tag-1")).not.toHaveClass("opacity-60");
    fireEvent.pointerUp(window, { clientX: 20, clientY: 70, pointerId: 1 });

    expect(onReorder).not.toHaveBeenCalled();
    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
  });

  it("cancels a pointer drag with pointercancel without saving", () => {
    const onReorder = vi.fn(async () => true);
    render(
      <TagsSettingsView {...labels} tags={orderedTags} onEdit={vi.fn()} onDelete={vi.fn()} onReorder={onReorder} />,
    );
    mockRowRects();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Drag Later" }), {
      button: 0,
      clientX: 20,
      clientY: 20,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 20, clientY: 70, pointerId: 1 });
    expect(screen.getByTestId("tags-settings-insertion-line")).toBeInTheDocument();

    fireEvent.pointerCancel(window, { clientX: 20, clientY: 70, pointerId: 1 });

    expect(screen.queryByTestId("tags-settings-insertion-line")).not.toBeInTheDocument();
    expect(onReorder).not.toHaveBeenCalled();
  });
});
