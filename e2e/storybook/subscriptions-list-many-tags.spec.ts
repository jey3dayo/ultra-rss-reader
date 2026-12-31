import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("keeps summary filters visible while scrolling many tags inside the tag rail on a short narrow viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 420 });
  await page.goto(getStorybookIframeUrl("subscriptions-list-subscriptionslistpane--many-tags-low-viewport"));

  const headerRegion = page.getByTestId("subscriptions-list-header-scroll-region");
  await expect(headerRegion).toBeVisible();
  const rail = headerRegion.getByTestId("subscriptions-filter-rail");
  await expect(rail).toBeVisible();
  const tagRail = rail.getByTestId("subscriptions-tag-overview-rail");
  await expect(tagRail).toBeVisible();
  const tagOverview = tagRail.getByRole("navigation", { name: "By feed tag" });
  await expect(tagOverview).toBeVisible();
  await expect(tagRail.getByRole("button", { name: "All subscriptions (3)" })).toBeAttached();
  const lastTag = tagRail.getByRole("button", { name: /Tag 24/ });
  await expect(lastTag).toBeAttached();
  const summaryFilters = rail.getByRole("group", { name: "Subscription filters" });
  await expect(summaryFilters).toBeVisible();

  // The summary filters must be fully inside the visible header width before any horizontal scrolling.
  const headerBox = await headerRegion.boundingBox();
  expect(headerBox).not.toBeNull();
  if (!headerBox) throw new Error("Expected header bounding box");
  const summaryButtons = await summaryFilters.getByRole("button").evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    }),
  );
  expect(summaryButtons.length).toBe(4);
  for (const button of summaryButtons) {
    expect(button.width).toBeGreaterThan(0);
    expect(button.height).toBeGreaterThan(0);
    expect(button.left).toBeGreaterThanOrEqual(headerBox.x - 1);
    expect(button.right).toBeLessThanOrEqual(headerBox.x + headerBox.width + 1);
  }
  const summaryBox = await summaryFilters.boundingBox();
  const tagRailBox = await tagRail.boundingBox();
  expect(summaryBox).not.toBeNull();
  expect(tagRailBox).not.toBeNull();
  if (!summaryBox || !tagRailBox) throw new Error("Expected filter rail bounding boxes");
  expect(tagRailBox.y).toBeGreaterThanOrEqual(summaryBox.y + summaryBox.height - 1);
  expect(tagRailBox.height).toBeLessThan(64);

  const headerMetrics = await headerRegion.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      overflowY: style.overflowY,
      rectHeight: element.getBoundingClientRect().height,
    };
  });
  expect(headerMetrics.overflowY).toMatch(/auto|scroll/);
  expect(headerMetrics.rectHeight).toBeLessThanOrEqual(420 * 0.45 + 2);

  const railMetrics = await tagRail.evaluate((element) => {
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

  const scrollEnd = rail.getByTestId("subscriptions-tag-rail-scroll-end");
  await expect(scrollEnd).toBeVisible();
  await expect(rail.getByTestId("subscriptions-tag-rail-scroll-start")).toHaveCount(0);
  const allChip = tagRail.getByRole("button", { name: "All subscriptions (3)" });
  await allChip.focus();
  await expect(allChip).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await scrollEnd.click();
  await expect.poll(() => tagRail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(allChip).toBeFocused();
  await tagRail.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await expect(rail.getByTestId("subscriptions-tag-rail-scroll-start")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const middleTag = tagRail.getByRole("button", { name: /Tag 12/ });
  await middleTag.focus();
  await expect(middleTag).toBeFocused();
  const middleTagBox = await middleTag.boundingBox();
  const middleRailBox = await tagRail.boundingBox();
  expect(middleTagBox).not.toBeNull();
  expect(middleRailBox).not.toBeNull();
  if (!middleTagBox || !middleRailBox) throw new Error("Expected focused middle tag and rail bounding boxes");
  if ((await rail.getByTestId("subscriptions-tag-rail-scroll-end").count()) > 0) {
    expect(middleTagBox.x + middleTagBox.width).toBeLessThanOrEqual(middleRailBox.x + middleRailBox.width - 30);
  }
  if ((await rail.getByTestId("subscriptions-tag-rail-scroll-start").count()) > 0) {
    expect(middleTagBox.x).toBeGreaterThanOrEqual(middleRailBox.x + 30);
  }

  await lastTag.focus();
  await expect(lastTag).toBeFocused();
  expect(await tagRail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const focusedRailBox = await tagRail.boundingBox();
  const focusedLastTagBox = await lastTag.boundingBox();
  expect(focusedRailBox).not.toBeNull();
  expect(focusedLastTagBox).not.toBeNull();
  if (!focusedRailBox || !focusedLastTagBox) throw new Error("Expected rail and last tag bounding boxes");
  expect(focusedLastTagBox.x).toBeGreaterThanOrEqual(focusedRailBox.x - 1);
  expect(focusedLastTagBox.x + focusedLastTagBox.width).toBeLessThanOrEqual(
    focusedRailBox.x + focusedRailBox.width + 1,
  );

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
