import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { sampleArticles } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { ArticleContextMenu } from "@/components/reader/article-context-menu";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

type TagFixture = { id: string; name: string; color: string | null };

const later: TagFixture = { id: "tag-later", name: "Later", color: null };
const save: TagFixture = { id: "tag-save", name: "Save", color: null };

function setupTagMocks() {
  let tags: TagFixture[] = [later, save];
  let assigned: TagFixture[] = [later];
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
      case "create_tag_and_assign_article": {
        const created: TagFixture = { id: "tag-created", name: String(args.name), color: null };
        tags = [...tags, created];
        assigned = [...assigned, created];
        return created;
      }
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  return recorder;
}

async function openTagSubmenu(user: ReturnType<typeof userEvent.setup>) {
  fireEvent.contextMenu(screen.getByRole("button", { name: "Article row" }));
  const trigger = await screen.findByRole("menuitem", { name: "Tags" });
  trigger.focus();
  await user.keyboard("{ArrowRight}");
}

describe("ArticleTagMenu", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    useUiStore.setState({ ...useUiStore.getInitialState(), selectedAccountId: "acc-1" });
  });

  afterEach(() => {
    teardownTauriMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("toggles tags on the article from the context menu", async () => {
    const recorder = setupTagMocks();
    const user = userEvent.setup();
    const article = sampleArticles[0];
    render(
      <ArticleContextMenu article={article}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    await openTagSubmenu(user);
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
    await waitFor(() => expect(saveItem).toBeChecked());

    await user.click(laterItem);
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "untag_article",
        args: { articleId: article.id, tagId: later.id },
      }),
    );
    await waitFor(() => expect(laterItem).not.toBeChecked());
  });

  it("creates a new tag from the submenu and assigns it to the article", async () => {
    const recorder = setupTagMocks();
    const user = userEvent.setup();
    const article = sampleArticles[0];
    render(
      <ArticleContextMenu article={article}>
        <button type="button">Article row</button>
      </ArticleContextMenu>,
      { wrapper: createWrapper() },
    );

    await openTagSubmenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Create new tag…" }));

    const dialog = await screen.findByRole("dialog");
    await user.type(dialog.querySelector("input") as HTMLInputElement, "Read later");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "create_tag_and_assign_article",
        args: { articleId: article.id, name: "Read later", color: undefined },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
