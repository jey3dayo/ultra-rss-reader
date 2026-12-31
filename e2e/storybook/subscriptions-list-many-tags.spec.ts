import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("scrolls many tags inside the filter rail so subscription rows stay reachable on a short narrow viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 420 });
  await page.goto(getStorybookIframeUrl("subscriptions-list-subscriptionslistpane--many-tags-low-viewport"));

  const headerRegion = page.getByTestId("subscriptions-list-header-scroll-region");
  await expect(headerRegion).toBeVisible();
  const rail = headerRegion.getByTestId("subscriptions-filter-rail");
  await expect(rail).toBeVisible();
  const tagOverview = rail.getByRole("navigation", { name: "By feed tag" });
  await expect(tagOverview).toBeVisible();
  await expect(rail.getByRole("button", { name: "All subscriptions (3)" })).toBeAttached();
  const lastTag = rail.getByRole("button", { name: /Tag 24/ });
  await expect(lastTag).toBeAttached();
  const summaryFilters = rail.getByRole("group", { name: "Subscription filters" });
  await expect(summaryFilters).toBeVisible();

  const headerMetrics = await headerRegion.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      overflowY: style.overflowY,
      rectHeight: element.getBoundingClientRect().height,
    };
  });
  expect(headerMetrics.scrollHeight).toBeLessThanOrEqual(headerMetrics.clientHeight + 1);
  expect(headerMetrics.overflowY).toMatch(/auto|scroll/);
  expect(headerMetrics.rectHeight).toBeLessThanOrEqual(420 * 0.45 + 2);

  const railMetrics = await rail.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      overflowX: style.overflowX,
      rectHeight: element.getBoundingClientRect().height,
    };
  });
  expect(railMetrics.scrollWidth).toBeGreaterThan(railMetrics.clientWidth);
  expect(railMetrics.overflowX).toMatch(/auto|scroll/);
  expect(railMetrics.rectHeight).toBeLessThan(64);

  const tagBox = await tagOverview.boundingBox();
  const summaryBox = await summaryFilters.boundingBox();
  const lastTagBox = await lastTag.boundingBox();
  expect(tagBox).not.toBeNull();
  expect(summaryBox).not.toBeNull();
  expect(lastTagBox).not.toBeNull();
  if (!tagBox || !summaryBox || !lastTagBox) throw new Error("Expected rail group bounding boxes");
  expect(Math.abs(tagBox.y + tagBox.height / 2 - (summaryBox.y + summaryBox.height / 2))).toBeLessThan(4);
  expect(summaryBox.x).toBeGreaterThanOrEqual(lastTagBox.x + lastTagBox.width - 1);

  await rail.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await lastTag.focus();
  await expect(lastTag).toBeFocused();
  expect(await rail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const railBox = await rail.boundingBox();
  const focusedLastTagBox = await lastTag.boundingBox();
  expect(railBox).not.toBeNull();
  expect(focusedLastTagBox).not.toBeNull();
  if (!railBox || !focusedLastTagBox) throw new Error("Expected rail and last tag bounding boxes");
  expect(focusedLastTagBox.x).toBeGreaterThanOrEqual(railBox.x - 1);
  expect(focusedLastTagBox.x + focusedLastTagBox.width).toBeLessThanOrEqual(railBox.x + railBox.width + 1);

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
