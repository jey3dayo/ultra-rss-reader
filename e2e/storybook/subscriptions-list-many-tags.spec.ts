import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("keeps subscription rows reachable when many tags fill the header on a short narrow viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 420 });
  await page.goto(getStorybookIframeUrl("subscriptions-list-subscriptionslistpane--many-tags-low-viewport"));

  const headerRegion = page.getByTestId("subscriptions-list-header-scroll-region");
  await expect(headerRegion).toBeVisible();
  await expect(headerRegion.getByRole("navigation", { name: "By feed tag" })).toBeVisible();
  await expect(headerRegion.getByRole("button", { name: "All subscriptions (3)" })).toBeAttached();
  const lastTag = headerRegion.getByRole("button", { name: /Tag 24/ });
  await expect(lastTag).toBeAttached();
  await expect(headerRegion.getByRole("group", { name: "Subscription filters" })).toBeVisible();

  const headerMetrics = await headerRegion.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      overflowY: style.overflowY,
      rectHeight: element.getBoundingClientRect().height,
    };
  });
  expect(headerMetrics.scrollHeight).toBeGreaterThan(headerMetrics.clientHeight);
  expect(headerMetrics.overflowY).toMatch(/auto|scroll/);
  expect(headerMetrics.rectHeight).toBeLessThanOrEqual(420 * 0.45 + 2);
  await lastTag.scrollIntoViewIfNeeded();
  expect(await headerRegion.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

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
