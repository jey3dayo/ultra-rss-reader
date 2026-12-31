import { screen } from "@testing-library/react";
import { renderStory } from "@tests/helpers/render-story";
import { describe, expect, it } from "vite-plus/test";
import historyAndLogsMeta, {
  Default,
  Empty,
  LoadFailure,
  Loading,
  LongHistory,
} from "@/components/settings/history-and-logs-settings-view.stories";

describe("HistoryAndLogsSettingsView stories", () => {
  it.each([
    ["default", Default],
    ["empty", Empty],
    ["100 entries", LongHistory],
    ["loading", Loading],
    ["load failure", LoadFailure],
  ])("keeps the log directory action above the history in the %s story", (_label, story) => {
    renderStory(historyAndLogsMeta, story);

    const logButton = screen.getByRole("button", { name: "Open log directory" });
    const historyHeading = screen.getByRole("heading", { name: "Warning and error records" });
    expect(logButton.compareDocumentPosition(historyHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders 100 history entries in the long history story", () => {
    renderStory(historyAndLogsMeta, LongHistory);

    expect(screen.getAllByRole("listitem")).toHaveLength(100);
  });
});
