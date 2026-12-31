import { screen, within } from "@testing-library/react";
import { renderStory } from "@tests/helpers/render-story";
import { describe, expect, it } from "vite-plus/test";
import browserOverlayStageMeta, {
  Loaded,
  Loading,
  RetryableIssue,
  RuntimeUnavailableIssue,
  SwitchingLoading,
} from "@/components/reader/browser-overlay-stage.stories";

describe("BrowserOverlayStage stories", () => {
  it("renders the loading story with the main chrome action and loading state", () => {
    renderStory(browserOverlayStageMeta, Loading);

    expect(screen.getByRole("button", { name: "Close WebView" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeInTheDocument();
    const loadingState = screen.getByTestId("browser-loading-state");
    expect(loadingState).toHaveAttribute("aria-label", "Loading Web Preview");
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
  });

  it("renders the switching loading story with toolbar progress and status", () => {
    renderStory(browserOverlayStageMeta, SwitchingLoading);

    const status = screen.getByTestId("browser-webview-loading-status");
    expect(status).toHaveAttribute("aria-label", "Loading Web Preview");
    expect(status).toHaveTextContent("Loading Winter greenhouse");
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
  });

  it("renders the loaded story without loading or issue state", () => {
    renderStory(browserOverlayStageMeta, Loaded);

    expect(screen.getByRole("button", { name: "Close WebView" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeInTheDocument();
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
  });

  it("renders the retryable issue story with recovery actions and technical detail", () => {
    renderStory(browserOverlayStageMeta, RetryableIssue);

    const stateCard = within(screen.getByTestId("browser-surface-state"));

    expect(screen.getByText("Web Preview couldn't display this page.")).toBeInTheDocument();
    expect(screen.getByText("Technical detail")).toBeInTheDocument();
    expect(stateCard.getByRole("button", { name: "Retry Web Preview" })).toBeInTheDocument();
    expect(stateCard.getByRole("button", { name: "Open original page in external browser" })).toBeInTheDocument();
  });

  it("renders the runtime unavailable issue story with external action only", () => {
    renderStory(browserOverlayStageMeta, RuntimeUnavailableIssue);

    const stateCard = within(screen.getByTestId("browser-surface-state"));

    expect(screen.getByText("Web Preview isn't available in this environment.")).toBeInTheDocument();
    expect(screen.queryByText("Technical detail")).not.toBeInTheDocument();
    expect(stateCard.queryByRole("button", { name: "Retry Web Preview" })).not.toBeInTheDocument();
    expect(stateCard.getByRole("button", { name: "Open original page in external browser" })).toBeInTheDocument();
  });
});
