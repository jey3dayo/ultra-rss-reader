import { expect, type Page, test } from "@playwright/test";
import {
  expectNoRuntimeErrors,
  expectNoStorybookRuntimeErrorDom,
  installRuntimeErrorGuard,
} from "../helpers/runtime-error-guard";
import { getStorybookIframeUrl } from "./storybook-index-payload";

const storyId = "reader-article-articlecontentview--article-body-image-preview";

async function waitForPreviewImages(page: Page) {
  await page.waitForFunction(() => {
    const images = Array.from(document.querySelectorAll<HTMLImageElement>("[data-reader-image-preview-trigger]"));
    return images.length >= 3 && images.every((image) => image.complete && image.naturalWidth > 0);
  });
}

async function readMediaTransformAnimations(page: Page) {
  return page.evaluate(() =>
    Array.from(document.getAnimations()).flatMap((animation) => {
      if (!(animation instanceof CSSTransition) || animation.transitionProperty !== "transform") {
        return [];
      }
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      return target instanceof Element && target.classList.contains("article-image-preview-media") ? ["transform"] : [];
    }),
  );
}

test.describe("Storybook article body image preview", () => {
  test("opens from the source rectangle, fits the viewport, returns on close, and keeps the original link action", async ({
    page,
  }) => {
    const runtimeErrors = installRuntimeErrorGuard(page);

    try {
      await page.goto(getStorybookIframeUrl(storyId), { waitUntil: "domcontentloaded" });
      const scroll = page.getByTestId("article-image-preview-story-scroll");
      await expect(scroll).toBeVisible();
      await waitForPreviewImages(page);
      const viewport = scroll.locator('[data-slot="scroll-area-viewport"]');
      await viewport.evaluate((element) => {
        element.scrollTop = 0;
      });
      await page.addStyleTag({
        content: ":root { --motion-duration-popup-enter: 400ms; --motion-duration-popup-exit: 400ms; }",
      });

      const source = page.getByRole("img", { name: "First inline image" });
      const sourceBox = await source.boundingBox();
      if (!sourceBox) throw new Error("Expected the first article image to have a bounding box");
      const viewportSize = page.viewportSize();
      if (!viewportSize) throw new Error("Expected a Playwright viewport size");
      const scrollTopBefore = await viewport.evaluate((element) => element.scrollTop);

      await source.click();
      const dialog = page.getByRole("dialog", { name: "First inline image" });
      await expect(dialog).toBeVisible();
      const media = dialog.locator(".article-image-preview-media");
      await expect(media).toBeVisible();

      const openTransformAnimations = await readMediaTransformAnimations(page);
      expect(openTransformAnimations.length).toBeGreaterThan(0);

      const origin = await media.evaluate((element) => ({
        dx: element.style.getPropertyValue("--article-image-preview-dx"),
        dy: element.style.getPropertyValue("--article-image-preview-dy"),
        scale: element.style.getPropertyValue("--article-image-preview-scale"),
        rotate: element.style.getPropertyValue("--article-image-preview-rotate"),
        transitionProperty: getComputedStyle(element).transitionProperty,
      }));
      expect(origin.transitionProperty).toContain("transform");
      expect(origin.rotate).not.toBe("0deg");
      expect(Math.abs(Number.parseFloat(origin.scale))).toBeLessThan(1);

      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      const finalRect = await media.boundingBox();
      if (!finalRect) throw new Error("Expected the preview image to have a bounding box");
      expect(finalRect.x).toBeGreaterThanOrEqual(0);
      expect(finalRect.y).toBeGreaterThanOrEqual(0);
      expect(finalRect.x + finalRect.width).toBeLessThanOrEqual(viewportSize.width + 1);
      expect(finalRect.y + finalRect.height).toBeLessThanOrEqual(viewportSize.height + 1);
      expect(Math.abs(finalRect.width / finalRect.height - sourceBox.width / sourceBox.height)).toBeLessThan(0.02);

      const expectedDx = sourceBox.x + sourceBox.width / 2 - viewportSize.width / 2;
      const expectedDy = sourceBox.y + sourceBox.height / 2 - viewportSize.height / 2;
      expect(Math.abs(Number.parseFloat(origin.dx) - expectedDx)).toBeLessThan(1);
      expect(Math.abs(Number.parseFloat(origin.dy) - expectedDy)).toBeLessThan(1);
      expect(Math.abs(Number.parseFloat(origin.scale) - sourceBox.width / finalRect.width)).toBeLessThan(0.01);

      await dialog.getByRole("button", { name: "Close image preview" }).click();
      const closeTransformAnimations = await readMediaTransformAnimations(page);
      expect(closeTransformAnimations.length).toBeGreaterThan(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(source).toBeFocused();
      expect(await viewport.evaluate((element) => element.scrollTop)).toBe(scrollTopBefore);

      await source.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name: "First inline image" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(source).toBeFocused();

      const linkedSource = page.getByRole("link", { name: "Linked inline image" });
      await linkedSource.click();
      const linkedDialog = page.getByRole("dialog", { name: "Linked inline image" });
      await expect(linkedDialog).toBeVisible();
      await linkedDialog.getByRole("button", { name: "Open original link" }).click();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset.articleImagePreviewOpenedLink))
        .toBe("https://example.com/original-article");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(linkedSource).toBeFocused();

      await expectNoStorybookRuntimeErrorDom(page);
      expectNoRuntimeErrors(page);
    } finally {
      runtimeErrors.dispose();
    }
  });

  test("removes spatial movement and tilt under reduced motion while keeping the opacity cross-fade", async ({
    page,
  }) => {
    const runtimeErrors = installRuntimeErrorGuard(page);

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(getStorybookIframeUrl(storyId), { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("article-image-preview-story-scroll")).toBeVisible();
      await waitForPreviewImages(page);
      await page.addStyleTag({
        content: ":root { --motion-duration-popup-exit: 400ms; }",
      });

      const source = page.getByRole("img", { name: "First inline image" });
      await source.click();
      const dialog = page.getByRole("dialog", { name: "First inline image" });
      await expect(dialog).toBeVisible();
      const media = dialog.locator(".article-image-preview-media");
      await expect(media).toBeVisible();

      const reducedState = await media.evaluate((element) => ({
        transform: getComputedStyle(element).transform,
        transitionProperty: getComputedStyle(element).transitionProperty,
        mediaAnimations: element.getAnimations().length,
      }));
      expect(reducedState.transform).toBe("none");
      expect(reducedState.transitionProperty).toBe("none");
      expect(reducedState.mediaAnimations).toBe(0);
      expect(await readMediaTransformAnimations(page)).toHaveLength(0);

      const opacityAnimations = await page.evaluate(
        () =>
          Array.from(document.getAnimations()).filter(
            (animation) => animation instanceof CSSTransition && animation.transitionProperty === "opacity",
          ).length,
      );
      expect(opacityAnimations).toBeGreaterThan(0);

      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      const viewportSize = page.viewportSize();
      if (!viewportSize) throw new Error("Expected a Playwright viewport size");
      const finalRect = await media.boundingBox();
      if (!finalRect) throw new Error("Expected the preview image to have a bounding box");
      expect(finalRect.x).toBeGreaterThanOrEqual(0);
      expect(finalRect.y).toBeGreaterThanOrEqual(0);
      expect(finalRect.x + finalRect.width).toBeLessThanOrEqual(viewportSize.width + 1);
      expect(finalRect.y + finalRect.height).toBeLessThanOrEqual(viewportSize.height + 1);

      await page.keyboard.press("Escape");
      expect(await readMediaTransformAnimations(page)).toHaveLength(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await expectNoStorybookRuntimeErrorDom(page);
      expectNoRuntimeErrors(page);
    } finally {
      runtimeErrors.dispose();
    }
  });
});
