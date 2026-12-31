import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { TagsSettings } from "@/components/settings/tags-settings";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

const tagHooks = vi.hoisted(() => ({
  tagsData: [] as Array<{ id: string; name: string; color: string | null }>,
  tagsIsError: false,
  tagsRefetch: vi.fn<() => Promise<{ isError: boolean }>>(),
  createTagMutateAsync: vi.fn<(input: { name: string; color?: string | null }) => Promise<unknown>>(),
  renameTagMutateAsync: vi.fn<(input: { tagId: string; name: string; color?: string | null }) => Promise<unknown>>(),
  deleteTagMutateAsync: vi.fn<(input: { tagId: string }) => Promise<unknown>>(),
  reorderTagMutateAsync: vi.fn<(input: { orderedIds: string[] }) => Promise<unknown>>(),
  reorderMutate: vi.fn<(input: { orderedIds: string[] }) => void>(),
  reorderClearFailure: vi.fn(),
  reorderIsPending: false,
  reorderFailure: null as { message: string; orderedIds: string[]; version: number } | null,
  useRegisterSettingsDirtyState: vi.fn(),
}));

vi.mock("@/hooks/use-tags", () => ({
  useTags: () => ({ data: tagHooks.tagsData, isError: tagHooks.tagsIsError, refetch: tagHooks.tagsRefetch }),
  useCreateTag: () => ({ isPending: false, mutateAsync: tagHooks.createTagMutateAsync }),
  useRenameTag: () => ({
    isPending: false,
    mutateAsync: tagHooks.renameTagMutateAsync,
  }),
  useDeleteTag: () => ({
    isPending: false,
    mutateAsync: tagHooks.deleteTagMutateAsync,
  }),
  useReorderTags: () => ({
    isPending: tagHooks.reorderIsPending,
    mutateAsync: tagHooks.reorderTagMutateAsync,
    mutate: tagHooks.reorderMutate,
    clearFailure: tagHooks.reorderClearFailure,
    failure: tagHooks.reorderFailure,
  }),
}));

vi.mock("@/components/settings/hooks/use-settings-dirty-state-registry", () => ({
  useRegisterSettingsDirtyState: tagHooks.useRegisterSettingsDirtyState,
}));

describe("TagsSettings", () => {
  beforeEach(() => {
    tagHooks.tagsData = [];
    tagHooks.tagsIsError = false;
    tagHooks.tagsRefetch.mockReset();
    tagHooks.tagsRefetch.mockResolvedValue({ isError: false });
    tagHooks.createTagMutateAsync.mockReset();
    tagHooks.renameTagMutateAsync.mockReset();
    tagHooks.deleteTagMutateAsync.mockReset();
    tagHooks.reorderTagMutateAsync.mockReset();
    tagHooks.reorderMutate.mockReset();
    tagHooks.reorderClearFailure.mockReset();
    tagHooks.reorderIsPending = false;
    tagHooks.reorderFailure = null;
    tagHooks.useRegisterSettingsDirtyState.mockReset();
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("shows the article tags heading in English and Japanese", async () => {
    render(<TagsSettings />);

    expect(screen.getByRole("heading", { name: "Article tags" })).toBeInTheDocument();

    await i18n.changeLanguage("ja");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "記事タグ" })).toBeInTheDocument();
    });
  });

  it("creates new article tags and rejects blank or duplicate names", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.createTagMutateAsync.mockResolvedValueOnce(undefined);
    render(<TagsSettings />);

    const input = screen.getByRole("textbox", { name: "New tag" });
    const add = screen.getByRole("button", { name: "Add" });
    expect(input).toHaveClass("h-8");
    expect(add).toHaveClass("h-8");
    await user.click(add);
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
    await user.type(input, " review ");
    await user.click(add);
    expect(screen.getByRole("alert")).toHaveTextContent("A tag with this name already exists.");
    expect(tagHooks.createTagMutateAsync).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, " Reading ");
    await user.click(add);
    expect(tagHooks.createTagMutateAsync).toHaveBeenCalledWith({ name: "Reading" });
    expect(input).toHaveValue("");
  });

  it("disables create and row actions while a tag order save is pending", () => {
    tagHooks.tagsData = [
      { id: "tag-1", name: "Review", color: null },
      { id: "tag-2", name: "Reading", color: null },
    ];
    tagHooks.reorderIsPending = true;

    render(<TagsSettings />);

    expect(screen.getByRole("textbox", { name: "New tag" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Review" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Review" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Drag Review" })).toBeDisabled();
  });

  it("shows a reorder failure banner and retries the failed order", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [
      { id: "tag-1", name: "Review", color: null },
      { id: "tag-2", name: "Reading", color: null },
    ];
    tagHooks.reorderFailure = {
      message: "Tag list is out of date. Try again.",
      orderedIds: ["tag-2", "tag-1"],
      version: 1,
    };
    const { rerender } = render(<TagsSettings />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Failed to save the order: Tag list is out of date. Try again.");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(tagHooks.reorderMutate).toHaveBeenCalledWith({ orderedIds: ["tag-2", "tag-1"] });

    tagHooks.reorderFailure = null;
    rerender(<TagsSettings />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps a stale reorder failure visible and offers a list reload instead of retry", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [
      { id: "tag-1", name: "Review", color: null },
      { id: "tag-2", name: "Reading", color: null },
    ];
    tagHooks.reorderFailure = {
      message: "Tag list is out of date. Try again.",
      orderedIds: ["tag-2", "tag-1"],
      version: 1,
    };
    const { rerender } = render(<TagsSettings />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Failed to save the order: Tag list is out of date. Try again.",
    );

    tagHooks.tagsData = [...tagHooks.tagsData, { id: "tag-3", name: "New", color: null }];
    rerender(<TagsSettings />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Couldn't verify whether the order was saved. Reload the list and reorder again.");
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    expect(tagHooks.tagsRefetch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(tagHooks.reorderClearFailure).toHaveBeenCalledWith(1));
  });

  it("does not mark settings dirty when the article tag page opens", () => {
    render(<TagsSettings />);

    expect(tagHooks.useRegisterSettingsDirtyState).toHaveBeenLastCalledWith({
      owner: "tag",
      dirty: false,
      pending: false,
      blockingReason: null,
    });
  });

  it("shows tag load failure separately from the true empty state", () => {
    tagHooks.tagsIsError = true;

    render(<TagsSettings />);

    expect(screen.getByRole("alert")).toHaveTextContent("Tags unavailable.");
    expect(screen.queryByText("No tags.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("restores focus to the next row even before an article tag list refresh", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [
      { id: "tag-1", name: "Review", color: null },
      { id: "tag-2", name: "Reading", color: null },
    ];
    tagHooks.deleteTagMutateAsync.mockResolvedValueOnce(undefined);
    render(<TagsSettings />);

    const trigger = screen.getByRole("button", { name: "Delete Review" });
    trigger.focus();
    await user.keyboard("{Enter}");
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: /Delete/i }));

    expect(tagHooks.deleteTagMutateAsync).toHaveBeenCalledWith({ tagId: "tag-1" });
    expect(trigger).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Reading" })).toHaveFocus());
  });

  it("does not close or toast from a stale tag rename after the edit draft changes", async () => {
    const user = userEvent.setup();
    const showToast = vi.fn();
    const pendingRename = createDeferred<unknown>();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.renameTagMutateAsync.mockReturnValueOnce(pendingRename.promise);
    useUiStore.setState({ showToast });

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByRole("textbox");
    await user.clear(nameInput);
    await user.type(nameInput, "Reading");
    await user.click(within(dialog).getByRole("button", { name: /^(Save|common\.save)$/ }));

    await user.clear(nameInput);
    await user.type(nameInput, "Current Draft");

    await act(async () => {
      pendingRename.resolve({});
      await pendingRename.promise;
    });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(nameInput).toHaveValue("Current Draft");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("trims tag rename drafts before saving", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.renameTagMutateAsync.mockResolvedValueOnce({});

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByRole("textbox");
    await user.clear(nameInput);
    await user.type(nameInput, "  Reading  ");
    await user.click(within(dialog).getByRole("button", { name: /^(Save|common\.save)$/ }));

    await waitFor(() => {
      expect(tagHooks.renameTagMutateAsync).toHaveBeenCalledWith({
        tagId: "tag-1",
        name: "Reading",
        color: "#cf7868",
      });
    });
  });

  it("saves the visible default color when editing an existing tag without a color", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.renameTagMutateAsync.mockResolvedValueOnce({});

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByRole("textbox");
    expect(within(dialog).getByRole("radio", { name: "Color #cf7868" })).toBeChecked();

    await user.clear(nameInput);
    await user.type(nameInput, "Reading");
    await user.click(within(dialog).getByRole("button", { name: /^(Save|common\.save)$/ }));

    await waitFor(() => {
      expect(tagHooks.renameTagMutateAsync).toHaveBeenCalledWith({
        tagId: "tag-1",
        name: "Reading",
        color: "#cf7868",
      });
    });
  });

  it("saves tag color changes from the edit dialog", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: "#cf7868" }];
    tagHooks.renameTagMutateAsync.mockResolvedValueOnce({});

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: "Color #6f8eb8" }));
    await user.click(within(dialog).getByRole("button", { name: /^(Save|common\.save)$/ }));

    await waitFor(() => {
      expect(tagHooks.renameTagMutateAsync).toHaveBeenCalledWith({
        tagId: "tag-1",
        name: "Review",
        color: "#6f8eb8",
      });
    });
  });

  it("does not show a no-color option in the edit dialog", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: "#cf7868" }];

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).queryByRole("radio", { name: /No color|reader\.no_color/ })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "Color #cf7868" })).toBeChecked();
  });

  it("closes edit dialog without renaming when the target tag disappears", async () => {
    const user = userEvent.setup();
    const showToast = vi.fn();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    useUiStore.setState({ showToast });

    const { rerender } = render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByRole("textbox");
    await user.clear(nameInput);
    await user.type(nameInput, "Reading");

    tagHooks.tagsData = [];
    rerender(<TagsSettings />);

    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /^(Save|common\.save)$/,
      }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(tagHooks.renameTagMutateAsync).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed to update tag: This tag was already removed.", severity: "error" }),
    );
  });

  it("keeps delete dialog visible but disabled when the target tag disappears", async () => {
    const user = userEvent.setup();
    const showToast = vi.fn();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    useUiStore.setState({ showToast });

    const { rerender } = render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Delete/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    tagHooks.tagsData = [];
    rerender(<TagsSettings />);

    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: 'Delete "Review". This cannot be undone.',
      }),
    );

    const deleteButton = within(screen.getByRole("dialog")).getByRole("button", {
      name: 'Delete "Review". This cannot be undone.',
    });
    expect(deleteButton).toBeDisabled();
    expect(deleteButton).toHaveAccessibleDescription(
      "The tag could not be reloaded. Deleting is disabled until the target is known.",
    );
    expect(tagHooks.deleteTagMutateAsync).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("keeps a tag rename failure visible in the edit dialog, not only in the toast", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.renameTagMutateAsync.mockRejectedValueOnce(new Error("database is locked"));

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByRole("textbox");
    await user.clear(nameInput);
    await user.type(nameInput, "Reading");
    await user.click(within(dialog).getByRole("button", { name: /^(Save|common\.save)$/ }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Failed to update tag: database is locked");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("clears the rename failure when the user edits the tag name in the dialog", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.renameTagMutateAsync.mockRejectedValueOnce(new Error("database is locked"));

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Edit/ }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByRole("textbox");
    await user.clear(nameInput);
    await user.type(nameInput, "Reading");
    await user.click(within(dialog).getByRole("button", { name: /^(Save|common\.save)$/ }));
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();

    await user.type(nameInput, "!");

    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps a tag delete failure visible in the delete dialog, not only in the toast", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.deleteTagMutateAsync.mockRejectedValueOnce(new Error("database is locked"));

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Delete/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: 'Delete "Review". This cannot be undone.' }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Failed to delete tag: database is locked");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("does not show a stale delete failure after the dialog is closed and reopened", async () => {
    const user = userEvent.setup();
    tagHooks.tagsData = [{ id: "tag-1", name: "Review", color: null }];
    tagHooks.deleteTagMutateAsync.mockRejectedValueOnce(new Error("database is locked"));

    render(<TagsSettings />);

    await user.click(screen.getByRole("button", { name: /Delete/ }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: 'Delete "Review". This cannot be undone.' }),
    );
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^(Cancel|common\.cancel)$/ }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /Delete/ }));

    expect(within(screen.getByRole("dialog")).queryByRole("alert")).not.toBeInTheDocument();
  });
});
