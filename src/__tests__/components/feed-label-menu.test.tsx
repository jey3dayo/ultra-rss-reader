import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { requireSampleFeed } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { addFeedTagLinksArgs } from "@/api/schemas";
import type { FeedTagDto } from "@/api/tauri-commands";
import { FeedLabelMenu } from "@/components/reader/feed-label-menu";
import { ContextMenu } from "@/design-system/context-menu";
import i18n from "@/lib/i18n";
import { parseWithSchema } from "@/schemas/parse";
import { useUiStore } from "@/stores/ui-store";

const feed = requireSampleFeed("feed-1");
const accountId = feed.account_id;

function tag(id: string, name: string, attached = false): FeedTagDto {
  return { id, account_id: accountId, name, feed_ids: attached ? [feed.id] : [] };
}

function setup(tags: FeedTagDto[], onManage = vi.fn()) {
  let currentTags = tags;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_feed_tags":
        return currentTags;
      case "add_feed_tag_links":
      case "remove_feed_tag_links": {
        const { tagIds, feedIds } = parseWithSchema(addFeedTagLinksArgs, args);
        const add = cmd === "add_feed_tag_links";
        currentTags = currentTags.map((entry) =>
          tagIds.includes(entry.id)
            ? {
                ...entry,
                feed_ids: add
                  ? [...new Set([...entry.feed_ids, ...feedIds])]
                  : entry.feed_ids.filter((id) => !feedIds.includes(id)),
              }
            : entry,
        );
        return null;
      }
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  const { wrapper } = createQueryWrapper();
  render(
    <ContextMenu.Root open>
      <ContextMenu.Trigger>Open menu</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner>
          <ContextMenu.Popup>
            <FeedLabelMenu feed={feed} onManage={onManage} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>,
    { wrapper },
  );
  return { calls: recorder.calls, onManage };
}

async function openFeedTagsSubmenu(user: ReturnType<typeof userEvent.setup>) {
  const trigger = await screen.findByRole("menuitem", { name: "Feed tags" });
  trigger.focus();
  await user.keyboard("{ArrowRight}");
  const editItem = await screen.findByRole("menuitem", { name: "Edit feed tags…" });
  const submenu = editItem.closest('[role="menu"]');
  if (!(submenu instanceof HTMLElement)) throw new Error("Expected feed tags submenu");
  return submenu;
}

describe("FeedLabelMenu", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("keeps tags without a colon or with an empty side as normal rows", async () => {
    const user = userEvent.setup();
    setup([tag("web", "Web"), tag("leading", ":leading"), tag("trailing", "trailing:"), tag("colon", ":")]);

    const submenu = within(await openFeedTagsSubmenu(user));

    const rows = submenu.getAllByRole("menuitemcheckbox");
    expect(rows.map((row) => row.textContent)).toEqual(["Web", ":leading", "trailing:", ":"]);
    expect(submenu.queryByRole("group")).not.toBeInTheDocument();
    expect(submenu.getAllByRole("separator")).toHaveLength(1);
    for (const name of ["Web", ":leading", "trailing:", ":"]) {
      expect(submenu.getByRole("menuitemcheckbox", { name })).toBeInTheDocument();
    }
  });

  it("groups tags by the part before the first colon at the first occurrence", async () => {
    const user = userEvent.setup();
    setup([
      tag("web", "Web"),
      tag("shelf-primary", "@Shelf:Primary", true),
      tag("other", "Other"),
      tag("shelf-secondary", "@Shelf:Secondary"),
      tag("site-comic", "site:comic-walker"),
      tag("shelf-deep", "@Shelf:a:b"),
      tag("leading", ":leading"),
      tag("trailing", "trailing:"),
    ]);

    const submenu = within(await openFeedTagsSubmenu(user));

    const rows = submenu.getAllByRole("menuitemcheckbox");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Web",
      "Other",
      ":leading",
      "trailing:",
      "Primary",
      "Secondary",
      "a:b",
      "comic-walker",
    ]);

    expect(submenu.getByRole("menuitemcheckbox", { name: "@Shelf:Primary" })).toBeChecked();
    expect(submenu.getByRole("menuitemcheckbox", { name: "@Shelf:Secondary" })).not.toBeChecked();
    expect(submenu.getByRole("menuitemcheckbox", { name: "@Shelf:a:b" })).not.toBeChecked();
    expect(submenu.getByRole("menuitemcheckbox", { name: "site:comic-walker" })).not.toBeChecked();
    expect(submenu.getByRole("menuitemcheckbox", { name: "Web" })).not.toBeChecked();

    const groups = submenu.getAllByRole("group");
    expect(
      groups.map((group) => document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.textContent),
    ).toEqual(["@Shelf", "site"]);

    expect(submenu.getByText("@Shelf")).not.toHaveAttribute("tabindex");
    expect(submenu.getByText("@Shelf")).toHaveAttribute("dir", "auto");
    expect(submenu.queryByRole("menuitem", { name: "@Shelf" })).not.toBeInTheDocument();
    expect(submenu.getByText("site")).not.toHaveAttribute("tabindex");
    expect(submenu.getAllByRole("separator")).toHaveLength(2);
  });

  it("orders standalone tags first and puts a single separator before categories without mutating saved order", async () => {
    const user = userEvent.setup();
    const savedNames = [
      "@Shelf:Primary",
      "@Must Read",
      "site:comic-walker",
      "@Matter Read",
      "@Shelf:Secondary",
      "@huge",
      "site:gaugau.futaban-very-long-category-label",
      "@Shelf:Tertiary",
      "site:manga-feeds",
    ];
    const tags = [
      tag("shelf-primary", "@Shelf:Primary"),
      tag("must-read", "@Must Read", true),
      tag("site-comic", "site:comic-walker"),
      tag("matter-read", "@Matter Read"),
      tag("shelf-secondary", "@Shelf:Secondary"),
      tag("huge", "@huge"),
      tag("site-gaugau", "site:gaugau.futaban-very-long-category-label"),
      tag("shelf-tertiary", "@Shelf:Tertiary"),
      tag("site-manga", "site:manga-feeds", true),
    ];
    setup(tags);

    const menu = await openFeedTagsSubmenu(user);
    const submenu = within(menu);

    expect(submenu.getAllByRole("menuitemcheckbox").map((row) => row.textContent)).toEqual([
      "@Must Read",
      "@Matter Read",
      "@huge",
      "Primary",
      "Secondary",
      "Tertiary",
      "comic-walker",
      "gaugau.futaban-very-long-category-label",
      "manga-feeds",
    ]);
    expect(tags.map((entry) => entry.name)).toEqual(savedNames);
    expect(submenu.getAllByRole("group")).toHaveLength(2);
    expect(submenu.getByRole("menuitemcheckbox", { name: "@Must Read" })).toBeChecked();
    expect(submenu.getByRole("menuitemcheckbox", { name: "@huge" })).not.toBeChecked();
    expect(submenu.getByRole("menuitemcheckbox", { name: "site:manga-feeds" })).toBeChecked();

    const children = Array.from(menu.children);
    const separatorIndexes = children.flatMap((child, index) =>
      child.getAttribute("role") === "separator" ? [index] : [],
    );
    expect(separatorIndexes).toHaveLength(2);
    const boundarySeparator = children[separatorIndexes[0]];
    expect(boundarySeparator.previousElementSibling).toHaveAttribute("aria-label", "@huge");
    expect(boundarySeparator.nextElementSibling).toHaveAttribute("role", "group");
  });

  it("aligns standalone rows and group headings while indenting only category children with a right-edge check", async () => {
    const user = userEvent.setup();
    setup([
      tag("must-read", "@Must Read", true),
      tag("shelf-primary", "@Shelf:Primary", true),
      tag("site-comic", "site:comic-walker"),
    ]);

    const submenu = within(await openFeedTagsSubmenu(user));
    const standalone = submenu.getByRole("menuitemcheckbox", { name: "@Must Read" });
    const heading = submenu.getByText("@Shelf");
    const child = submenu.getByRole("menuitemcheckbox", { name: "@Shelf:Primary" });

    expect(standalone).toHaveClass("px-3");
    expect(standalone).not.toHaveClass("pl-6");
    expect(heading).toHaveClass("px-3");
    expect(child).toHaveClass("pl-6");
    expect(child).toHaveClass("pr-3");

    for (const row of submenu.getAllByRole("menuitemcheckbox")) {
      const label = row.children[0];
      const indicator = row.children[row.children.length - 1];
      expect(label).toHaveClass("min-w-0", "flex-1", "truncate");
      expect(label).toHaveAttribute("title");
      expect(indicator).toHaveClass("size-4", "shrink-0");
      expect(indicator).not.toBe(label);
    }
  });

  it("omits the boundary separator when only categories exist", async () => {
    const user = userEvent.setup();
    setup([tag("shelf-primary", "@Shelf:Primary"), tag("site-comic", "site:comic-walker")]);

    const submenu = within(await openFeedTagsSubmenu(user));

    expect(submenu.getAllByRole("group")).toHaveLength(2);
    expect(submenu.getAllByRole("separator")).toHaveLength(1);
    expect(submenu.queryByRole("menuitemcheckbox", { name: "@Shelf" })).not.toBeInTheDocument();
  });

  it("matches grouped tags by their visible option label in typeahead", async () => {
    const user = userEvent.setup();
    setup([tag("shelf-primary", "@Shelf:Primary"), tag("site-secondary", "site:Secondary")]);

    const submenu = await openFeedTagsSubmenu(user);
    const shelf = within(submenu).getByRole("menuitemcheckbox", { name: "@Shelf:Primary" });
    const site = within(submenu).getByRole("menuitemcheckbox", { name: "site:Secondary" });

    await waitFor(() => expect(shelf).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(site).toHaveFocus());

    await user.keyboard("Pri");

    await waitFor(() => expect(shelf).toHaveFocus());
  });

  it("toggles a grouped tag by keyboard using the full tag ID", async () => {
    const user = userEvent.setup();
    const { calls } = setup([tag("shelf-primary", "@Shelf:Primary"), tag("site-comic", "site:comic-walker")]);

    const submenu = await openFeedTagsSubmenu(user);
    await waitFor(() =>
      expect(within(submenu).getByRole("menuitemcheckbox", { name: "@Shelf:Primary" })).toHaveFocus(),
    );
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "add_feed_tag_links",
        args: { accountId, tagIds: ["site-comic"], feedIds: [feed.id] },
      });
    });
    await waitFor(() => expect(screen.getByRole("menuitemcheckbox", { name: "site:comic-walker" })).toBeChecked());

    await user.keyboard("{ArrowUp}");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "add_feed_tag_links",
        args: { accountId, tagIds: ["shelf-primary"], feedIds: [feed.id] },
      });
    });
    await waitFor(() => expect(screen.getByRole("menuitemcheckbox", { name: "@Shelf:Primary" })).toBeChecked());
  });

  it("keeps the edit feed tags action", async () => {
    const user = userEvent.setup();
    const { onManage } = setup([tag("shelf-primary", "@Shelf:Primary")]);

    await openFeedTagsSubmenu(user);
    await user.click(screen.getByRole("menuitem", { name: "Edit feed tags…" }));

    expect(onManage).toHaveBeenCalledOnce();
  });
});
