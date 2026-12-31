import { createDeferred } from "@tests/helpers/deferred";
import { expect, it, vi } from "vite-plus/test";
import { enqueueBrowserWebviewOperation } from "@/lib/browser/browser-webview-operation-queue";

it("serializes preview creation, replacement, closure and reopening", async () => {
  const first = createDeferred<null>();
  const second = createDeferred<null>();
  const close = createDeferred<null>();
  const runFirst = enqueueBrowserWebviewOperation(() => first.promise);
  const createSecond = vi.fn(() => second.promise);
  const runSecond = enqueueBrowserWebviewOperation(createSecond);
  const requestClose = vi.fn(() => close.promise);
  const runClose = enqueueBrowserWebviewOperation(requestClose);
  const startThird = vi.fn(async () => null);
  const runThird = enqueueBrowserWebviewOperation(startThird);

  try {
    expect(createSecond).not.toHaveBeenCalled();
    first.resolve(null);
    await runFirst;
    await vi.waitFor(() => expect(createSecond).toHaveBeenCalledOnce());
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

it("reports failed operations to their callers without blocking the next preview", async () => {
  const first = createDeferred<null>();
  const create = enqueueBrowserWebviewOperation(() => first.promise);
  const close = enqueueBrowserWebviewOperation(() => Promise.reject(new Error("close failed")));
  const createNext = vi.fn(async () => "ready");
  const next = enqueueBrowserWebviewOperation(createNext);

  expect(createNext).not.toHaveBeenCalled();
  first.reject(new Error("create failed"));
  await expect(create).rejects.toThrow("create failed");
  await expect(close).rejects.toThrow("close failed");
  await expect(next).resolves.toBe("ready");
});
