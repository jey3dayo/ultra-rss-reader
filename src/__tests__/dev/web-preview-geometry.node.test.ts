import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createDevWebPreviewGeometryFixture, resolveDevWebPreviewGeometryUrl } from "@/dev/web-preview-geometry";

setupBrowserTestDom();

describe("dev-web-preview-geometry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves the preview page against the current browser origin", () => {
    expect(resolveDevWebPreviewGeometryUrl()).toBe(
      new URL(createDevWebPreviewGeometryFixture().path, window.location.origin).toString(),
    );
  });

  it("resolves the preview page from nested app routes without inheriting their path", () => {
    window.history.replaceState(null, "", "/reader/account-1/feed-1");

    expect(resolveDevWebPreviewGeometryUrl()).toBe(`${window.location.origin}/dev-web-preview-geometry.html`);
  });

  it("returns the preview path when window is unavailable", () => {
    vi.stubGlobal("window", undefined);

    expect(resolveDevWebPreviewGeometryUrl()).toBe("/dev-web-preview-geometry.html");
  });
});
