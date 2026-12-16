import "@testing-library/react/dont-cleanup-after-each";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { afterEach, expect, it, vi } from "vitest";
import { FeedTagSyncView } from "./feed-tag-sync-view";

setupBrowserTestDom();
afterEach(cleanup);

it("does not send paused edits by default and drops dependent links when a new tag is deselected", () => {
  const change = vi.fn();
  const view = render(
    <FeedTagSyncView
      change={change}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: false,
        report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        changes: [
          { id: "1", name: "Comic", action: "name", feed: null, requires: null },
          { id: "2", name: "Comic", action: "add", feed: "Example", requires: "1" },
          { id: "3", name: "Old", action: "delete", feed: null, requires: null },
        ],
      }}
    />,
  );
  const [tag, link, other] = view.getAllByRole("switch");
  const submit = view.getByRole("button");
  const reviewed = ["1", "2", "3"];
  fireEvent.click(submit);
  expect(change).toHaveBeenCalledWith({ action: "resume", reviewed, selected: [] });
  fireEvent.click(tag);
  fireEvent.click(link);
  fireEvent.click(submit);
  expect(change).toHaveBeenLastCalledWith({ action: "resume", reviewed, selected: ["1", "2"] });
  fireEvent.click(other);
  fireEvent.click(tag);
  fireEvent.click(submit);
  expect(change).toHaveBeenLastCalledWith({ action: "resume", reviewed, selected: ["3"] });
});

it("reports a device-only conflict without presenting a merge action", () => {
  const change = vi.fn();
  const view = render(
    <FeedTagSyncView
      change={change}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: true,
        report: { conflicts: [], local_conflicts: 1, unmatched: 0 },
        changes: [],
      }}
    />,
  );
  expect(view.getByRole("status")).toBeDefined();
  expect(view.getAllByRole("button")).toHaveLength(2);
});
