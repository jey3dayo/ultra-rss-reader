import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("keeps subscription rows reachable when many tags fill the header on a short narrow viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 420 });
  await page.goto(getStorybookIframeUrl("subscriptions-list-subscriptionslistpane--many-tags-low-viewport"));

  const scrollRegion = page.getByTestId("subscriptions-list-scroll-region");
  await expect(scrollRegion).toBeVisible();
  const regionBox = await scrollRegion.boundingBox();
  expect(regionBox).not.toBeNull();
  if (!regionBox) throw new Error("Expected list scroll region bounding box");
  expect(regionBox.height).toBeGreaterThanOrEqual(96);

  const lastRow = scrollRegion.getByRole("button", { name: /Long Research Newsletter/ });
  await expect(lastRow).toBeAttached();
  await lastRow.scrollIntoViewIfNeeded();
  const rowBox = await lastRow.boundingBox();
  expect(rowBox).not.toBeNull();
  if (!rowBox) throw new Error("Expected last row bounding box");
  expect(rowBox.y).toBeGreaterThanOrEqual(regionBox.y - 1);
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(regionBox.y + regionBox.height + 1);
  expect(await scrollRegion.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});
