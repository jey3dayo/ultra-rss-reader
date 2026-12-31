import { expect, type Page, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

const STORY_IDS = {
  noConditions: "subscriptions-summary-subscriptionsfilterbar--search-header-no-conditions",
  multipleConditions: "subscriptions-summary-subscriptionsfilterbar--search-header-multiple-conditions",
  longCandidatesManyTags: "subscriptions-summary-subscriptionsfilterbar--search-header-long-candidates-many-tags",
  manyTagsTwoPaneWidth: "subscriptions-summary-subscriptionsfilterbar--search-header-many-tags-two-pane-width",
  narrow: "subscriptions-summary-subscriptionsfilterbar--search-header-narrow",
  dialogManyTags: "subscriptions-summary-subscriptionsfilterbar--filter-dialog-many-tags",
} as const;

async function expectSummaryFiltersWithinHeader(page: Page) {
  const headerBox = await page.getByTestId("subscriptions-list-pane-header").boundingBox();
  expect(headerBox).not.toBeNull();
  if (!headerBox) throw new Error("Expected header bounding box");
  const buttons = await page
    .getByRole("group", { name: "Subscription filters" })
    .getByRole("button")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }),
    );
  expect(buttons.length).toBeGreaterThanOrEqual(3);
  for (const button of buttons) {
    expect(button.width).toBeGreaterThan(0);
    expect(button.height).toBeGreaterThan(0);
    expect(button.left).toBeGreaterThanOrEqual(headerBox.x - 1);
    expect(button.right).toBeLessThanOrEqual(headerBox.x + headerBox.width + 1);
  }
}

async function expectNoHorizontalScroll(page: Page) {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    return {
      rootScrollWidth: root.scrollWidth,
      rootClientWidth: root.clientWidth,
      bodyScrollWidth: body.scrollWidth,
      bodyClientWidth: body.clientWidth,
    };
  });
  expect(metrics.rootScrollWidth, "document root must not scroll horizontally").toBeLessThanOrEqual(
    metrics.rootClientWidth + 1,
  );
  expect(metrics.bodyScrollWidth, "document body must not scroll horizontally").toBeLessThanOrEqual(
    metrics.bodyClientWidth + 1,
  );
}

test("stacks search, summary filters, the tag overview rail and active conditions in order", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await page.goto(getStorybookIframeUrl(STORY_IDS.multipleConditions));

  const search = page.getByRole("searchbox", { name: "Search subscriptions" });
  const trigger = page.getByRole("button", { name: "Filter 3" });
  const conditions = page.getByRole("group", { name: "Active conditions" });
  const rail = page.getByTestId("subscriptions-filter-rail");
  const summaryFilters = page.getByRole("group", { name: "Subscription filters" });
  const tagRail = page.getByTestId("subscriptions-tag-overview-rail");
  const tagOverview = page.getByRole("navigation", { name: "By feed tag" });

  await expect(search).toBeVisible();
  await expect(trigger).toBeVisible();
  await expect(conditions).toBeVisible();
  await expect(rail).toBeVisible();
  await expect(summaryFilters).toBeVisible();
  await expect(tagRail).toBeVisible();
  await expect(tagOverview).toBeVisible();
  await expect(conditions.getByText("Work")).toBeVisible();
  await expect(conditions.getByText("site.example")).toBeVisible();
  await expect(conditions.getByText("Web")).toBeVisible();
  await expect(conditions.getByRole("button", { name: "Clear conditions" })).toBeVisible();

  const searchBox = await search.boundingBox();
  const triggerBox = await trigger.boundingBox();
  const railBox = await rail.boundingBox();
  const conditionsBox = await conditions.boundingBox();
  const tagBox = await tagOverview.boundingBox();
  const tagRailBox = await tagRail.boundingBox();
  const summaryBox = await summaryFilters.boundingBox();
  expect(searchBox).not.toBeNull();
  expect(triggerBox).not.toBeNull();
  expect(railBox).not.toBeNull();
  expect(conditionsBox).not.toBeNull();
  expect(tagBox).not.toBeNull();
  expect(tagRailBox).not.toBeNull();
  expect(summaryBox).not.toBeNull();
  if (!searchBox || !triggerBox || !railBox || !conditionsBox || !tagBox || !tagRailBox || !summaryBox) {
    throw new Error("Expected header bounding boxes");
  }

  expect(Math.abs(searchBox.y + searchBox.height / 2 - (triggerBox.y + triggerBox.height / 2))).toBeLessThan(12);
  expect(searchBox.width).toBeGreaterThan(triggerBox.width);
  expect(railBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height - 1);
  expect(summaryBox.y).toBeGreaterThanOrEqual(railBox.y - 1);
  expect(tagRailBox.y).toBeGreaterThanOrEqual(summaryBox.y + summaryBox.height - 1);
  expect(conditionsBox.y).toBeGreaterThanOrEqual(tagRailBox.y + tagRailBox.height - 1);
  expect(
    await rail.evaluate((element) =>
      element.contains(element.querySelector('[data-testid="subscriptions-tag-overview-rail"]')),
    ),
  ).toBe(true);
  await expectSummaryFiltersWithinHeader(page);
  await expectNoHorizontalScroll(page);
});

test("shows the full summary filters in a two-pane width with many tags", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await page.goto(getStorybookIframeUrl(STORY_IDS.manyTagsTwoPaneWidth));

  const summaryFilters = page.getByRole("group", { name: "Subscription filters" });
  await expect(summaryFilters).toBeVisible();
  await expect(summaryFilters.getByRole("button", { name: /^90\+ days without updates/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectSummaryFiltersWithinHeader(page);

  const tagRail = page.getByTestId("subscriptions-tag-overview-rail");
  await expect(tagRail).toBeVisible();
  const scrollEnd = page.getByTestId("subscriptions-tag-rail-scroll-end");
  await expect(scrollEnd).toBeVisible();
  expect(await tagRail.evaluate((element) => element.scrollLeft)).toBe(0);
  await scrollEnd.click();
  await expect.poll(() => tagRail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expectNoHorizontalScroll(page);
});

test("hides the active conditions row when no detail conditions are applied", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await page.goto(getStorybookIframeUrl(STORY_IDS.noConditions));

  await expect(page.getByRole("searchbox", { name: "Search subscriptions" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Filter" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Active conditions" })).toHaveCount(0);
  await expect(page.getByTestId("subscriptions-filter-rail")).toBeVisible();
  await expect(page.getByRole("group", { name: "Subscription filters" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "By feed tag" })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("wraps summary filters and long conditions while scrolling many tags inside the tag rail without horizontal page scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 720 });
  for (const storyId of [STORY_IDS.longCandidatesManyTags, STORY_IDS.narrow]) {
    await page.goto(getStorybookIframeUrl(storyId));

    const conditions = page.getByRole("group", { name: "Active conditions" });
    const rail = page.getByTestId("subscriptions-filter-rail");
    const tagRail = page.getByTestId("subscriptions-tag-overview-rail");
    const tagOverview = page.getByRole("navigation", { name: "By feed tag" });
    const summaryFilters = page.getByRole("group", { name: "Subscription filters" });
    await expect(conditions).toBeVisible();
    await expect(conditions.getByRole("button", { name: "Clear conditions" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Filter 4" })).toBeVisible();
    await expect(rail).toBeVisible();
    await expect(tagRail).toBeVisible();
    await expect(tagOverview).toBeVisible();
    await expect(summaryFilters).toBeVisible();
    await expectSummaryFiltersWithinHeader(page);
    await expectNoHorizontalScroll(page);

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

    const scrollEnd = page.getByTestId("subscriptions-tag-rail-scroll-end");
    await expect(scrollEnd).toBeVisible();
    await scrollEnd.click();
    await expect.poll(() => tagRail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);

    const container = await page.getByTestId("subscriptions-list-pane-header").boundingBox();
    expect(container).not.toBeNull();
    if (!container) throw new Error("Expected header bounding box");
    const chipBoxes = await conditions.getByTestId("subscriptions-active-condition").evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      }),
    );
    expect(chipBoxes.length).toBeGreaterThan(0);
    for (const box of chipBoxes) {
      expect(box.left).toBeGreaterThanOrEqual(container.x - 1);
      expect(box.right).toBeLessThanOrEqual(container.x + container.width + 1);
    }
  }
});

test("keeps dialog actions pinned while long candidates scroll, and stacks fields on narrow width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 480 });
  await page.goto(getStorybookIframeUrl(STORY_IDS.dialogManyTags));

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const body = dialog.locator("form > div").first();
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  const apply = dialog.getByRole("button", { name: "Apply filters" });
  await expect(cancel).toBeVisible();
  await expect(apply).toBeVisible();

  const wideMetrics = await body.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(wideMetrics.scrollHeight).toBeGreaterThan(wideMetrics.clientHeight);
  expect(wideMetrics.overflowY).toMatch(/auto|scroll/);

  const wideFolder = await dialog.getByRole("combobox", { name: "Folder" }).boundingBox();
  const wideHost = await dialog.getByRole("combobox", { name: "Hostname" }).boundingBox();
  expect(wideFolder).not.toBeNull();
  expect(wideHost).not.toBeNull();
  if (!wideFolder || !wideHost) throw new Error("Expected folder and host bounding boxes");
  expect(Math.abs(wideFolder.y - wideHost.y)).toBeLessThan(4);
  expect(wideHost.x).toBeGreaterThan(wideFolder.x);

  await page.setViewportSize({ width: 380, height: 640 });
  await page.reload();
  await expect(dialog).toBeVisible();
  await expect(cancel).toBeVisible();
  await expect(apply).toBeVisible();

  const narrowFolder = await dialog.getByRole("combobox", { name: "Folder" }).boundingBox();
  const narrowHost = await dialog.getByRole("combobox", { name: "Hostname" }).boundingBox();
  const dialogBox = await dialog.boundingBox();
  expect(narrowFolder).not.toBeNull();
  expect(narrowHost).not.toBeNull();
  expect(dialogBox).not.toBeNull();
  if (!narrowFolder || !narrowHost || !dialogBox) throw new Error("Expected narrow dialog bounding boxes");
  expect(narrowHost.y).toBeGreaterThanOrEqual(narrowFolder.y + narrowFolder.height);
  expect(dialogBox.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(380);

  const narrowMetrics = await body.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(narrowMetrics.scrollHeight).toBeGreaterThan(narrowMetrics.clientHeight);
  for (const button of [cancel, apply]) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    if (!box) throw new Error("Expected dialog action bounding box");
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(640);
  }
  await expectNoHorizontalScroll(page);
});
