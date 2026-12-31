import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderStory } from "@tests/helpers/render-story";
import { describe, expect, it, vi } from "vite-plus/test";
import { BrowserSurfaceStateCard } from "@/components/reader/browser-surface-state-card";
import browserSurfaceStateCardMeta, {
  RetryableIssue,
  RuntimeUnavailableIssue,
  UnsupportedPage,
} from "@/components/reader/browser-surface-state-card.stories";

describe("BrowserSurfaceStateCard", () => {
  it("renders the retryable issue story", () => {
    renderStory(browserSurfaceStateCardMeta, RetryableIssue);

    expect(screen.getByText("Web Preview couldn't display this page.")).toBeInTheDocument();
    expect(screen.getByText("Navigation timed out while creating the embedded browser surface.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry Web Preview" })).toBeInTheDocument();
  });

  it("renders the runtime unavailable issue story without retry", () => {
    renderStory(browserSurfaceStateCardMeta, RuntimeUnavailableIssue);

    expect(screen.getByText("Web Preview isn't available in this environment.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry Web Preview" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open original page in external browser" })).toBeInTheDocument();
  });

  it("shows the original-page escape but no retry for an unsupported page", () => {
    renderStory(browserSurfaceStateCardMeta, UnsupportedPage);

    expect(screen.getByText("This page can't be shown in Web Preview.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open original page in external browser" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Retry Web Preview" })).not.toBeInTheDocument();
  });

  it("keeps the info surface contract and local sizing", () => {
    render(
      <BrowserSurfaceStateCard
        issue={{
          kind: "unsupported",
          title: "browser mode では埋め込み Webプレビューを表示できません。",
          description:
            "ネイティブの埋め込み表示はデスクトップアプリで確認し、ここでは外部ブラウザ導線を使ってください。",
          detail: null,
          canRetry: false,
        }}
        showTechnicalDetail={false}
        onRetry={vi.fn()}
        onOpenExternal={vi.fn()}
        labels={{
          technicalDetail: "Technical detail",
          retryWebPreview: "Retry Web Preview",
          openInExternalBrowser: "Open in External Browser",
        }}
      />,
    );

    const card = screen.getByTestId("browser-surface-state");
    const title = screen.getByText("browser mode では埋め込み Webプレビューを表示できません。");
    const openButton = screen.getByRole("button", {
      name: "Open in External Browser",
    });

    expect(card).toHaveAttribute("data-surface-card", "info");
    expect(card).toHaveClass("w-full");
    expect(card).toHaveClass("max-w-[min(42rem,calc(100vw-2rem))]");
    expect(title).toHaveClass("text-balance");
    expect(title).toHaveClass("leading-tight");
    expect(
      screen.getByText(
        "ネイティブの埋め込み表示はデスクトップアプリで確認し、ここでは外部ブラウザ導線を使ってください。",
      ),
    ).toHaveClass("text-foreground-soft");
    expect(screen.queryByText("Technical detail")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry Web Preview" })).not.toBeInTheDocument();
    expect(openButton).toHaveAttribute("data-reader-passive-action", "true");
    expect(openButton).toHaveClass("min-h-8", "touch:min-h-11", "min-w-11");
    expect(openButton).toBeEnabled();
  });

  it("keeps external recovery available when retry is unavailable", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onOpenExternal = vi.fn();

    render(
      <BrowserSurfaceStateCard
        issue={{
          kind: "unsupported",
          title: "Web Preview isn't available in this environment.",
          description: "Open this page externally.",
          detail: null,
          canRetry: false,
        }}
        showTechnicalDetail={false}
        onRetry={onRetry}
        onOpenExternal={onOpenExternal}
        labels={{
          technicalDetail: "Technical detail",
          retryWebPreview: "Retry Web Preview",
          openInExternalBrowser: "Open in External Browser",
        }}
      />,
    );

    expect(screen.queryByRole("button", { name: "Retry Web Preview" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open in External Browser" }));

    expect(onRetry).not.toHaveBeenCalled();
    expect(onOpenExternal).toHaveBeenCalledTimes(1);
  });

  it("uses a semantic detail surface for technical browser errors", () => {
    render(
      <BrowserSurfaceStateCard
        issue={{
          kind: "unsupported",
          title: "browser mode では埋め込み Webプレビューを表示できません。",
          description:
            "ネイティブの埋め込み表示はデスクトップアプリで確認し、ここでは外部ブラウザ導線を使ってください。",
          detail: "The embedded browser could not be created for this feed.",
          canRetry: true,
        }}
        showTechnicalDetail
        onRetry={vi.fn()}
        onOpenExternal={vi.fn()}
        labels={{
          technicalDetail: "Technical detail",
          retryWebPreview: "Retry Web Preview",
          openInExternalBrowser: "Open in External Browser",
        }}
      />,
    );

    const detail = screen.getByText("The embedded browser could not be created for this feed.");
    const retryButton = screen.getByRole("button", {
      name: "Retry Web Preview",
    });
    const externalButton = screen.getByRole("button", {
      name: "Open in External Browser",
    });

    expect(detail).toHaveClass("rounded-md");
    expect(detail).toHaveClass("min-w-0");
    expect(detail).toHaveClass("border-browser-overlay-state-detail-border");
    expect(detail).toHaveClass("bg-browser-overlay-state-detail-surface");
    expect(detail).toHaveClass("break-words");
    expect(detail).toHaveClass("[overflow-wrap:anywhere]");
    expect(retryButton).toHaveAttribute("data-reader-passive-action", "true");
    expect(externalButton).toHaveAttribute("data-reader-passive-action", "true");
    expect(retryButton).toHaveClass("min-h-8", "touch:min-h-11", "min-w-11");
    expect(externalButton).toHaveClass("min-h-8", "touch:min-h-11", "min-w-11");
    expect(retryButton).not.toHaveAccessibleName(/Technical detail/);
    expect(externalButton).not.toHaveAccessibleName(/The embedded browser/);
  });

  it("routes retry and external recovery actions from retryable issues", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onOpenExternal = vi.fn();

    render(
      <BrowserSurfaceStateCard
        issue={{
          kind: "failed",
          title: "Web Preview couldn't display this page.",
          description: "Try again or open the original page in your browser.",
          detail: "Navigation timed out.",
          canRetry: true,
        }}
        showTechnicalDetail
        onRetry={onRetry}
        onOpenExternal={onOpenExternal}
        labels={{
          technicalDetail: "Technical detail",
          retryWebPreview: "Retry Web Preview",
          openInExternalBrowser: "Open in External Browser",
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Retry Web Preview" }));
    await user.click(screen.getByRole("button", { name: "Open in External Browser" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onOpenExternal).toHaveBeenCalledTimes(1);
  });
});
