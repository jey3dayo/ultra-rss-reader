import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { DiscoveredFeedOptionsView } from "@/components/reader/discovered-feed-options-view";

describe("DiscoveredFeedOptionsView", () => {
  it("renders radio options from display props and reports selection changes", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(
      <DiscoveredFeedOptionsView
        summary="Found 2 feeds"
        name="discovered-feed"
        value="https://example.com/feed.xml"
        options={[
          { value: "https://example.com/feed.xml", label: "Tech Blog" },
          { value: "https://example.com/atom.xml", label: "News Feed" },
        ]}
        onValueChange={onValueChange}
      />,
    );

    expect(screen.getByText("Found 2 feeds")).toHaveClass("text-foreground-soft");
    expect(screen.getByRole("radiogroup")).toHaveClass("grid", "gap-1");
    expect(screen.getByRole("radio", { name: "Tech Blog" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "News Feed" })).toBeInTheDocument();
    expect(screen.getByText("Tech Blog").closest("label")).toHaveClass("min-h-11", "bg-surface-2");
    expect(screen.getByText("News Feed").closest("label")).toHaveClass("min-h-11", "hover:bg-surface-2");

    await user.click(screen.getByText("News Feed"));

    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBe("https://example.com/atom.xml");
  });

  it("renders duplicate feed descriptions without changing plain labels", () => {
    render(
      <DiscoveredFeedOptionsView
        summary="Found 2 feeds"
        name="discovered-feed"
        value="https://example.com/feed.xml"
        options={[
          { value: "https://example.com/feed.xml", label: "Updates", description: "example.com/feed.xml" },
          { value: "https://example.com/atom.xml", label: "Updates", description: "example.com/atom.xml" },
        ]}
        onValueChange={vi.fn()}
      />,
    );

    expect(screen.getAllByText("Updates")).toHaveLength(2);
    expect(screen.getByText("example.com/feed.xml")).toHaveClass("break-all", "text-muted-foreground");
    expect(screen.getByRole("radio", { name: "Updates example.com/feed.xml" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Updates example.com/atom.xml" })).toBeInTheDocument();
  });
});
