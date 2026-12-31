import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import {
  SettingsContentLayout,
  SettingsContentScrollBehaviorProvider,
} from "@/components/settings/shared/settings-content-layout";

describe("SettingsContentLayout", () => {
  it("renders the unified left-aligned layout with a full-width pane and shared inset", () => {
    render(
      <SettingsContentLayout title="General">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");
    const title = screen.getByTestId("settings-content-title");
    const contentLane = screen
      .getByTestId("settings-content-scroll-area")
      .querySelector('[data-slot="scroll-area-content"]');

    expect(header).toHaveClass(
      "min-h-[4rem]",
      "py-0",
      "items-center",
      "overflow-y-auto",
      "[scrollbar-gutter:stable_both-edges]",
      "focus-visible:outline-none",
      "focus-visible:ring-2",
      "focus-visible:ring-focus-ring",
    );
    expect(header).toHaveAttribute("tabindex", "0");
    expect(header).not.toHaveClass("justify-center", "border-b", "overflow-hidden");
    expect(header.firstElementChild).toHaveClass("w-full", "my-auto", "px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass("max-w-[640px]", "sm:px-8");
    expect(title).toHaveClass(
      "text-[22px]",
      "sm:text-[24px]",
      "font-medium",
      "min-w-0",
      "wrap-anywhere",
      "text-[color:var(--settings-shell-content-title)]",
    );
    expect(screen.getByRole("region", { name: "General" })).toBeInTheDocument();
    expect(screen.getByTestId("settings-content-scroll-area")).toHaveClass(
      "[&>[data-slot='scroll-area-viewport']]:[scrollbar-gutter:stable_both-edges]",
    );
    expect(contentLane).toHaveClass("w-full", "px-5", "sm:px-6", "pt-5", "pb-12", "sm:pt-6", "sm:pb-12");
    expect(contentLane).not.toHaveClass("max-w-[640px]");
  });

  it("renders the subtitle at the start of the scrolling body instead of the header", () => {
    render(
      <SettingsContentLayout title="General" subtitle="Tune reading behavior.">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");
    const contentLane = screen
      .getByTestId("settings-content-scroll-area")
      .querySelector('[data-slot="scroll-area-content"]');
    const subtitle = screen.getByText("Tune reading behavior.");

    expect(header).not.toContainElement(subtitle);
    expect(contentLane?.firstElementChild).toBe(subtitle);
    expect(subtitle).toHaveClass(
      "mb-4",
      "max-w-[42rem]",
      "text-[color:var(--settings-shell-section-label)]",
      "text-(length:--font-size-sm)",
    );
  });

  it("caps and scrolls the header so a 100-character Japanese title stays readable above a fixed footer", () => {
    const longTitle = "長いアカウント表示名".repeat(11);
    render(
      <SettingsContentLayout
        title={longTitle}
        headerSummary={<button type="button">Reset</button>}
        footer={<button type="button">Save</button>}
      >
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");
    const title = screen.getByTestId("settings-content-title");

    expect(header).toHaveClass("max-h-[min(8rem,30dvh)]", "overflow-y-auto", "shrink-0");
    expect(header).toHaveAttribute("tabindex", "0");
    header.focus();
    expect(header).toHaveFocus();
    expect(title).toHaveTextContent(longTitle);
    expect(title).toHaveClass("wrap-anywhere");
    expect(header.firstElementChild).toHaveClass("my-auto", "flex-wrap");
    expect(screen.getByRole("button", { name: "Reset" }).parentElement).toHaveClass(
      "ms-auto",
      "flex-wrap",
      "justify-end",
    );
    expect(screen.getByTestId("settings-content-scroll-area")).toHaveClass("h-full", "min-h-0");
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("aligns the header summary to the trailing edge and lets it wrap", () => {
    render(
      <SettingsContentLayout title="General" headerSummary={<button type="button">Reset</button>}>
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const summary = screen.getByRole("button", { name: "Reset" }).parentElement;

    expect(summary).toHaveClass("ms-auto", "flex-wrap", "justify-end");
  });

  it("keeps the trailing overflow fade decorative and token-driven", () => {
    render(
      <SettingsContentLayout title="General" scrollBehavior="always">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    expect(screen.queryByTestId("settings-content-fade-top")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings-content-fade-bottom")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("settings-content-fade-bottom")).toHaveClass("pointer-events-none");
    expect(screen.getByTestId("settings-content-fade-bottom")).toHaveAttribute(
      "style",
      expect.stringContaining("background-image: var(--settings-shell-content-fade-reverse)"),
    );
  });

  it("inherits scroll behavior through the shared settings context", () => {
    render(
      <SettingsContentScrollBehaviorProvider value="always">
        <SettingsContentLayout title="General">
          <div>Body</div>
        </SettingsContentLayout>
      </SettingsContentScrollBehaviorProvider>,
    );

    expect(screen.queryByTestId("settings-content-fade-top")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings-content-fade-bottom")).toBeInTheDocument();
  });

  it("renders the footer after the scroll area, outside the scrolling content", () => {
    render(
      <SettingsContentLayout title="General" footer={<div data-testid="pane-footer">Footer</div>}>
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const footer = screen.getByTestId("pane-footer");
    const scrollArea = screen.getByTestId("settings-content-scroll-area");

    expect(scrollArea).not.toContainElement(footer);
    expect(scrollArea.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps local scroll behavior props ahead of shared settings context defaults", () => {
    render(
      <SettingsContentScrollBehaviorProvider value="always">
        <SettingsContentLayout title="General" scrollBehavior="never">
          <div>Body</div>
        </SettingsContentLayout>
      </SettingsContentScrollBehaviorProvider>,
    );

    expect(screen.queryByTestId("settings-content-fade-top")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-content-fade-bottom")).not.toBeInTheDocument();
  });
});
