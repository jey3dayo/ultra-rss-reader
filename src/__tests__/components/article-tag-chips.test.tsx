import { render, screen, waitFor, within } from "@testing-library/react";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { describe, expect, it } from "vitest";
import { ArticleTagChips } from "@/components/reader/article-tag-chips";

const later = { id: "tag-later", name: "Later", color: "#3b82f6" };
const save = { id: "tag-save", name: "Save", color: null };

describe("ArticleTagChips", () => {
  it("does not render a legacy tag section or a tag action on an untagged article", async () => {
    const recorder = createTauriMockCallRecorder((command) => (command === "list_tags" ? [later] : []));
    setupTauriMocks(recorder.handler);
    const { container } = render(<ArticleTagChips articleId="article-untagged" />, { wrapper: createWrapper() });
    await waitFor(() => expect(recorder.calls.some((call) => call.cmd === "get_article_tags")).toBe(true));

    expect(screen.queryByRole("region", { name: "Legacy article tags" })).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps existing assignments readable without offering new assignments or a removal action", async () => {
    setupTauriMocks((command) => {
      switch (command) {
        case "get_article_tags":
          return [later, { ...later, name: "Duplicate" }, { id: "deleted", name: "Deleted", color: null }, save];
        case "list_tags":
          return [later, save, { id: "tag-watch", name: "WatchIt", color: null }];
        default:
          return undefined;
      }
    });
    render(<ArticleTagChips articleId="article-with-legacy-tags" />, { wrapper: createWrapper() });

    const section = await screen.findByRole("region", { name: "Legacy article tags" });
    await waitFor(() => {
      expect(
        within(section)
          .getAllByRole("listitem")
          .map((tag) => tag.textContent),
      ).toEqual(["Later", "Save"]);
    });
    expect(within(section).queryByRole("button")).not.toBeInTheDocument();
  });
});
