import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import {
  SettingsContentLayout,
  SettingsContentScrollBehaviorProvider,
} from "@/components/settings/shared/settings-content-layout";
import {
  SETTINGS_CARD_CONTENT_INSET_CLASS,
  SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS,
} from "@/components/settings/shared/settings-surface";

describe("SettingsContentLayout", () => {
  it("matches the stacked-left header padding to the body pane edge by default", () => {
    render(
      <SettingsContentLayout title="General" titleLayout="stacked-left">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");

    expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass("sm:px-8");
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_CARD_CONTENT_INSET_CLASS);
  });

  it("keeps the sticky-centered header padding unchanged", () => {
    render(
      <SettingsContentLayout title="General">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    expect(screen.getByTestId("settings-content-header")).toHaveClass("px-5", "sm:px-8", "justify-center");
  });

  it("indents the stacked-left header to default card content when requested", () => {
    render(
      <SettingsContentLayout title="General" titleLayout="stacked-left" alignTitleToCardContent>
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");

    expect(header.firstElementChild).toHaveClass(SETTINGS_CARD_CONTENT_INSET_CLASS);
  });

  it("indents the stacked-left header to compact card content when requested", () => {
    render(
      <SettingsContentLayout title="General" titleLayout="stacked-left" alignTitleToCardContent="compact">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");

    expect(header.firstElementChild).toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_CARD_CONTENT_INSET_CLASS);
  });

  it("indents the stacked-left header to dense card content when requested", () => {
    render(
      <SettingsContentLayout title="General" titleLayout="stacked-left" alignTitleToCardContent="dense">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    const header = screen.getByTestId("settings-content-header");

    expect(header.firstElementChild).toHaveClass(SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS);
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
  });

  it("reserves symmetric scrollbar gutters on the header and viewport for a capped stacked-left column", () => {
    render(
      <SettingsContentLayout title="General" titleLayout="stacked-left" maxWidthClassName="max-w-[640px]">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    expect(screen.getByTestId("settings-content-header")).toHaveClass("[scrollbar-gutter:stable_both-edges]");
    expect(screen.getByTestId("settings-content-scroll-area")).toHaveClass(
      "[&>[data-slot='scroll-area-viewport']]:[scrollbar-gutter:stable_both-edges]",
    );
  });

  it("does not reserve scrollbar gutters without a capped stacked-left column", () => {
    render(
      <SettingsContentLayout title="General" titleLayout="stacked-left">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    expect(screen.getByTestId("settings-content-header")).not.toHaveClass("[scrollbar-gutter:stable_both-edges]");
    expect(screen.getByTestId("settings-content-scroll-area")).not.toHaveClass(
      "[&>[data-slot='scroll-area-viewport']]:[scrollbar-gutter:stable_both-edges]",
    );
  });

  it("uses shell content and field-label tones in stacked-left mode", () => {
    render(
      <SettingsContentLayout title="General" subtitle="Tune reading behavior." titleLayout="stacked-left">
        <div>Body</div>
      </SettingsContentLayout>,
    );

    expect(screen.getByRole("heading", { name: "General" })).toHaveClass(
      "text-[color:var(--settings-shell-content-title)]",
    );
    expect(screen.getByRole("region", { name: "General" })).toBeInTheDocument();
    expect(screen.getByTestId("settings-content-header")).toHaveClass("min-h-[4rem]", "py-0", "items-center");
    expect(screen.getByTestId("settings-content-header")).not.toHaveClass("border-b");
    expect(screen.getByRole("heading", { name: "General" })).toHaveClass("text-[22px]", "sm:text-[24px]");
    expect(screen.getByText("Tune reading behavior.")).toHaveClass("text-[color:var(--settings-shell-section-label)]");
    expect(screen.getByText("Tune reading behavior.")).toHaveClass("text-(length:--font-size-sm)");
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
