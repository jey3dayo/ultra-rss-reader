import { screen } from "@testing-library/react";
import { renderStory } from "@tests/helpers/render-story";
import { describe, expect, it } from "vite-plus/test";
import sidebarSelectionReviewMeta, { Default } from "@/components/reader/sidebar-selection-review.stories";

describe("SidebarSelectionReviewCanvas", () => {
  it("renders the cross-component selection review scenarios", () => {
    renderStory(sidebarSelectionReviewMeta, Default);

    expect(screen.getByText("Smart View / Unread Selected")).toHaveClass("text-[var(--sidebar-foreground-muted)]");
    expect(screen.getByText("Smart View / Starred Selected")).toBeInTheDocument();
    expect(screen.getByText("Folder Selected")).toBeInTheDocument();
    expect(screen.getByText("Feed Selected / Idle")).toBeInTheDocument();
    expect(screen.getByText("Feed Selected / Hover Priority")).toBeInTheDocument();
    expect(screen.getByText("Tag Selected")).toBeInTheDocument();
    expect(screen.getByText("Smart View / Unread Selected").nextElementSibling).toHaveClass(
      "border-[var(--feed-tree-review-frame-border)]",
      "bg-[var(--feed-tree-review-frame-surface)]",
    );

    expect(
      screen.getAllByRole("button", { name: /未読|スター|タグ|Comic|紛争でしたら八田まで|Red/ }).length,
    ).toBeGreaterThan(0);
  });
});
