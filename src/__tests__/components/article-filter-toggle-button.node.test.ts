import { describe, expect, it } from "vite-plus/test";
import { articleFilterToggleButtonClassName } from "@/design-system";

describe("ArticleFilterToggleButton class contracts", () => {
  it("keeps the all-mode pressed contract neutral and shared with control chips", () => {
    const className = articleFilterToggleButtonClassName({
      mode: "all",
      size: "filter",
    });

    expect(className).toContain("motion-filter-toggle");
    expect(className).toContain("rounded-md");
    expect(className).toContain("min-h-11");
    expect(className).toContain("text-(length:--font-size-sm)");
    expect(className).toContain("data-[pressed]:bg-transparent");
    expect(className).toContain("data-[pressed]:text-foreground");
    expect(className).toContain("border-0");
    expect(className).toContain("bg-transparent");
    expect(className).toContain("shadow-none");
    expect(className).not.toContain("data-[pressed]:shadow-[var(--control-chip-pressed-shadow)]");
    expect(className).not.toContain("semantic-tone-unread");
    expect(className).not.toContain("semantic-tone-starred");
  });

  it("maps unread and starred modes to semantic pressed tone tokens", () => {
    const unreadClassName = articleFilterToggleButtonClassName({
      mode: "unread",
      size: "filter",
    });
    const starredClassName = articleFilterToggleButtonClassName({
      mode: "starred",
      size: "filter",
    });

    expect(unreadClassName).toContain("data-[pressed]:bg-transparent");
    expect(unreadClassName).toContain("data-[pressed]:text-[var(--semantic-tone-unread-content-foreground)]");
    expect(unreadClassName).not.toContain("semantic-tone-unread-surface");
    expect(unreadClassName).not.toContain("semantic-tone-starred");

    expect(starredClassName).toContain("data-[pressed]:bg-transparent");
    expect(starredClassName).toContain("data-[pressed]:text-[var(--semantic-tone-starred-content-foreground)]");
    expect(starredClassName).not.toContain("semantic-tone-starred-surface");
    expect(starredClassName).not.toContain("semantic-tone-unread");
  });

  it("keeps the article filter size contract on supported shared chip sizes", () => {
    expect(articleFilterToggleButtonClassName({ mode: "all", size: "compact" })).toContain("text-xs");
    expect(articleFilterToggleButtonClassName({ mode: "all", size: "filter" })).toContain(
      "text-(length:--font-size-sm)",
    );
    expect(articleFilterToggleButtonClassName({ mode: "all", size: "comfortable" })).toContain("text-sm");
  });

  it("prevents disabled footer filter buttons from changing tone on hover", () => {
    const unreadClassName = articleFilterToggleButtonClassName({
      mode: "unread",
      size: "filter",
      className: "disabled:hover:[&_[data-filter-toggle-content]]:bg-transparent",
    });

    expect(unreadClassName).toContain("disabled:hover:text-muted-foreground");
    expect(unreadClassName).toContain("disabled:opacity-[0.45]");
    expect(unreadClassName).toContain("disabled:cursor-default");
    expect(unreadClassName).toContain("disabled:hover:[&_[data-filter-toggle-content]]:bg-transparent");
  });
});
