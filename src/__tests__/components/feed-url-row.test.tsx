import { cleanup, render, screen } from "@testing-library/react";
import { Rss } from "lucide-react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { FeedUrlRow } from "@/design-system";

afterEach(() => {
  cleanup();
});

describe("FeedUrlRow", () => {
  it("shows the URL as plain text with the label kept for screen readers when href is absent", () => {
    render(<FeedUrlRow label="フィードURL" value="https://example.com/feed.xml" icon={Rss} />);

    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("https://example.com/feed.xml")).toBeVisible();
    expect(screen.getByText("フィードURL:", { exact: false })).toHaveClass("sr-only");
  });

  it("links the URL text itself and names the link with its label when href is present", () => {
    render(<FeedUrlRow label="サイトURL" value="https://example.com/" icon={Rss} href="https://example.com/" />);

    const link = screen.getByRole("link", { name: "サイトURL: https://example.com/" });
    expect(link).toHaveAttribute("href", "https://example.com/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toContainElement(screen.getByText("https://example.com/"));
  });

  it("falls back to the visible label when the value is blank", () => {
    render(<FeedUrlRow label="サイトURL" value="  " icon={Rss} href="https://example.com/" />);

    expect(screen.getByRole("link", { name: "サイトURL" })).toHaveTextContent(/^サイトURL$/);
  });
});
