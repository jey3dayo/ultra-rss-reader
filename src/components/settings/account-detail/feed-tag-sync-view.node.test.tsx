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
  const [submit] = view.getAllByRole("button");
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
  const buttons = view.getAllByRole("button");
  expect(buttons).toHaveLength(4);
  fireEvent.click(buttons[2]);
  expect(change).toHaveBeenLastCalledWith({ action: "change_folder" });
  fireEvent.click(buttons[3]);
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getAllByRole("button")[3]);
  expect(change).toHaveBeenLastCalledWith({ action: "disconnect" });
});

it("keeps only reviewed IDs still present after paused edits refresh", () => {
  const change = vi.fn();
  const retry = vi.fn();
  const page = (ids: string[]) => (
    <FeedTagSyncView
      change={change}
      retry={retry}
      pending={false}
      failed={false}
      status={{
        configured: true,
        enabled: false,
        report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        changes: ids.map((id) => ({ id, name: id, action: "name", feed: null, requires: null })),
      }}
    />
  );
  const view = render(page(["1", "2"]));
  for (const item of view.getAllByRole("switch")) fireEvent.click(item);
  view.rerender(page(["2", "3"]));
  fireEvent.click(view.getAllByRole("button")[0]);
  expect(change).toHaveBeenCalledWith({ action: "resume", reviewed: ["2", "3"], selected: ["2"] });
});
