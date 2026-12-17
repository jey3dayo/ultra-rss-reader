import { createDeferred } from "@tests/helpers/deferred";
import { expect, it, vi } from "vitest";
import { runBrowserWebviewClosure, runBrowserWebviewCreation } from "@/lib/browser/browser-webview-operation-queue";

it("waits for all earlier creations before closing, then admits the next creation", async () => {
  const first = createDeferred<null>();
  const second = createDeferred<null>();
  const close = createDeferred<null>();
  const runFirst = runBrowserWebviewCreation(() => first.promise);
  const createSecond = vi.fn(() => second.promise);
  const runSecond = runBrowserWebviewCreation(createSecond);
  const requestClose = vi.fn(() => close.promise);
  const runClose = runBrowserWebviewClosure(requestClose);
  const startThird = vi.fn(async () => null);
  const runThird = runBrowserWebviewCreation(startThird);

  try {
    expect(createSecond).toHaveBeenCalledOnce();
    first.resolve(null);
    await runFirst;
    expect(requestClose).not.toHaveBeenCalled();
    expect(startThird).not.toHaveBeenCalled();

    second.resolve(null);
    await vi.waitFor(() => expect(requestClose).toHaveBeenCalledOnce());
    expect(startThird).not.toHaveBeenCalled();
    close.resolve(null);
    await runThird;
    expect(startThird).toHaveBeenCalledOnce();
  } finally {
    if (first.isPending()) first.resolve(null);
    if (second.isPending()) second.resolve(null);
    if (close.isPending()) close.resolve(null);
    await Promise.allSettled([runFirst, runSecond, runClose, runThird]);
  }
});
