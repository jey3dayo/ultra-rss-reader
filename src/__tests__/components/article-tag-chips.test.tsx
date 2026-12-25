import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { sampleArticles } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { describe, expect, it } from "vitest";
import { ArticleTagChips } from "@/components/reader/article-tag-chips";

type TagFixture = { id: string; name: string; color: string | null };

const later: TagFixture = { id: "tag-later", name: "Later", color: "#3b82f6" };
const save: TagFixture = { id: "tag-save", name: "Save", color: null };

function setupTagMocks(initialAssigned: TagFixture[]) {
  const tags = [later, save, { id: "tag-watch", name: "WatchIt", color: null }];
  let assigned: TagFixture[] = [...initialAssigned];
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_tags":
        return tags;
      case "get_article_tags":
        return assigned;
      case "tag_article": {
        const tag = tags.find((candidate) => candidate.id === args.tagId);
        if (tag) assigned = [...assigned, tag];
        return null;
      }
      case "untag_article":
        assigned = assigned.filter((tag) => tag.id !== args.tagId);
        return null;
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  return recorder;
}

async function openTagPicker(user: ReturnType<typeof userEvent.setup>) {
  const trigger = await screen.findByRole("button", { name: "Add tag" });
  await user.click(trigger);
  return trigger;
}

describe("ArticleTagChips", () => {
  it("assigns the first tag to an untagged article from the detail selector", async () => {
    const article = sampleArticles[0];
    const recorder = setupTagMocks([]);
    const user = userEvent.setup();
    render(<ArticleTagChips article={article} />, { wrapper: createWrapper() });

    const section = await screen.findByRole("region", { name: "Tags" });
    await openTagPicker(user);
    const laterItem = await screen.findByRole("menuitemcheckbox", { name: "Later" });
    expect(laterItem).not.toBeChecked();

    await user.click(laterItem);

    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "tag_article",
        args: { articleId: article.id, tagId: later.id },
      }),
    );
    await waitFor(() => expect(within(section).getByText("Later")).toBeInTheDocument());
  });

  it("adds another tag and removes an assigned tag from the detail selector", async () => {
    const article = sampleArticles[0];
    const recorder = setupTagMocks([later]);
    const user = userEvent.setup();
    render(<ArticleTagChips article={article} />, { wrapper: createWrapper() });

    const section = await screen.findByRole("region", { name: "Tags" });
    await openTagPicker(user);
    const laterItem = await screen.findByRole("menuitemcheckbox", { name: "Later" });
    const saveItem = await screen.findByRole("menuitemcheckbox", { name: "Save" });
    expect(laterItem).toBeChecked();
    expect(saveItem).not.toBeChecked();

    await user.click(saveItem);
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "tag_article",
        args: { articleId: article.id, tagId: save.id },
      }),
    );
    await waitFor(() =>
      expect(
        within(section)
          .getAllByRole("listitem")
          .map((tag) => tag.textContent),
      ).toEqual(["Later", "Save"]),
    );

    await user.click(laterItem);
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "untag_article",
        args: { articleId: article.id, tagId: later.id },
      }),
    );
    await waitFor(() =>
      expect(
        within(section)
          .getAllByRole("listitem")
          .map((tag) => tag.textContent),
      ).toEqual(["Save"]),
    );
  });

  it("keeps existing assignments readable without offering removal actions per chip", async () => {
    setupTagMocks([later, { ...later, name: "Duplicate" }, { id: "deleted", name: "Deleted", color: null }, save]);
    render(<ArticleTagChips article={sampleArticles[0]} />, { wrapper: createWrapper() });

    const section = await screen.findByRole("region", { name: "Tags" });
    await waitFor(() => {
      expect(
        within(section)
          .getAllByRole("listitem")
          .map((tag) => tag.textContent),
      ).toEqual(["Later", "Save"]);
    });
    expect(within(section).getByRole("button", { name: "Add tag" })).toBeInTheDocument();
    for (const item of within(section).getAllByRole("listitem")) {
      expect(within(item).queryByRole("button")).not.toBeInTheDocument();
    }
  });
});
