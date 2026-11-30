import { cleanup, render, screen } from "@testing-library/react";
import { Rss } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";
import { FeedUrlRow } from "@/design-system";

afterEach(() => {
  cleanup();
});

describe("FeedUrlRow", () => {
  it("renders the label as plain text and the value below when href is absent", () => {
    render(<FeedUrlRow label="フィードURL" value="https://example.com/feed.xml" icon={Rss} />);

    expect(screen.queryByRole("link", { name: /フィードURL/ })).toBeNull();
    expect(screen.getByText("フィードURL")).toBeTruthy();
    expect(screen.getByText("https://example.com/feed.xml")).toBeTruthy();
  });

  it("renders the label as an external link when href is present", () => {
    render(<FeedUrlRow label="サイトURL" value="https://example.com/" icon={Rss} href="https://example.com/" />);

    const link = screen.getByRole("link", { name: /サイトURL/ });
    expect(link.getAttribute("href")).toBe("https://example.com/");
    expect(link.getAttribute("target")).toBe("_blank");
  });
});
