import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { describe, expect, it } from "vite-plus/test";
import { StarIcon, UnreadIcon } from "@/design-system";

setupBrowserTestDom();

describe("UnreadIcon", () => {
  it("uses the shared unread tone instead of a hardcoded blue", () => {
    const { container } = render(<UnreadIcon unread={true} className="size-3" />);

    const icon = container.firstElementChild;
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("bg-[var(--tone-unread)]");
    expect(icon).toHaveClass("shadow-[var(--tone-unread-shadow)]");
  });

  it("can keep the unread tone visible even when the item is not unread", () => {
    const { container } = render(<UnreadIcon unread={false} forceTone className="size-3" />);

    const icon = container.firstElementChild;
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("border-2");
    expect(icon).toHaveClass("border-[var(--tone-unread-border)]");
    expect(icon).toHaveClass("text-[var(--tone-unread)]");
  });

  it("can render the unread shape without applying the unread tone", () => {
    const { container } = render(<UnreadIcon unread={true} tone="none" className="size-3" />);

    const icon = container.firstElementChild;
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("border-2");
    expect(icon).toHaveClass("border-current/85");
    expect(icon).not.toHaveClass("bg-[var(--tone-unread)]");
    expect(icon).not.toHaveClass("text-[var(--tone-unread)]");
    expect(icon).not.toHaveClass("border-[var(--tone-unread-border)]");
  });

  it("uses the shared starred tone instead of a hardcoded yellow", () => {
    const { container } = render(<StarIcon starred className="size-3" />);

    const icon = container.firstElementChild;
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("fill-current");
    expect(icon).toHaveClass("stroke-current");
    expect(icon).toHaveClass("text-[var(--tone-starred)]");
    expect(icon).toHaveAttribute("fill", "currentColor");
  });

  it("can keep the starred tone visible even when the item is not starred", () => {
    const { container } = render(<StarIcon starred={false} forceTone className="size-3" />);

    const icon = container.firstElementChild;
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("text-[var(--tone-starred)]");
    expect(icon).not.toHaveClass("fill-current");
    expect(icon).toHaveAttribute("fill", "none");
  });

  it("can render the starred shape without applying the starred tone", () => {
    const { container } = render(<StarIcon starred={true} tone="none" className="size-3" />);

    const icon = container.firstElementChild;
    expect(icon).not.toBeNull();
    expect(icon).not.toHaveClass("text-[var(--tone-starred)]");
    expect(icon).not.toHaveClass("fill-current");
    expect(icon).toHaveAttribute("fill", "none");
  });
});
