import { screen } from "@testing-library/react";
import { renderStory } from "@tests/helpers/render-story";
import { describe, expect, it } from "vite-plus/test";
import feedTreeStories, { SelectionPriorityReview } from "@/components/reader/feed-tree-view.stories";

describe("FeedTreeView stories", () => {
  it("uses softened review captions and frame tones in the selection review story", () => {
    renderStory(feedTreeStories, SelectionPriorityReview);

    expect(screen.getByText("Selected idle")).toHaveClass("text-[var(--sidebar-foreground-muted)]");
    expect(screen.getByText("Selected hover priority")).toHaveClass("text-[var(--sidebar-foreground-muted)]");
    expect(screen.getByText("Unselected hover")).toHaveClass("text-[var(--sidebar-foreground-muted)]");
    expect(screen.getByText("Selected idle").nextElementSibling).toHaveClass(
      "border-[var(--feed-tree-review-frame-border)]",
      "bg-[var(--feed-tree-review-frame-surface)]",
    );
  });
});
