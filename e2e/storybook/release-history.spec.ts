import { expect, test } from "@playwright/test";
import { expectMeasurableBox } from "../helpers/measurable-box";

test.use({ locale: "en-US", reducedMotion: "reduce" });

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 360, height: 320 },
]) {
  test(`release history keeps its controls in place on the last page at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/iframe.html?id=settings-shell-releasenotesdialog--direct&viewMode=story");

    const dialog = page.getByRole("dialog");
    const list = dialog.locator('[data-slot="scroll-area-viewport"]');
    const older = dialog.getByRole("button", { name: "Older releases" });
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    const positions = () =>
      Promise.all([dialog, list, older, close].map((target) => expectMeasurableBox(target, target.toString())));

    await expect(dialog.getByRole("button", { name: "Release notes for v0.65.4" })).toBeVisible({
      timeout: 30000,
    });
    await expect(older).toBeEnabled();
    await expect(older).toBeInViewport({ ratio: 1 });
    await expect(close).toBeInViewport({ ratio: 1 });
    const firstPage = await positions();

    await older.click();
    await expect(dialog.getByRole("button", { name: "v0.65.0" })).toBeVisible();
    await expect(older).toBeDisabled();
    expect(await positions()).toEqual(firstPage);
  });
}
