import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("stack pointer interactions work under the production pointer-events-none parent", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 500 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-interaction"));

  const stack = page.getByTestId("app-toast-stack");
  await expect(stack).toBeVisible();
  await expect(stack).toHaveAttribute("data-expanded", "false");

  const front = page.getByTestId("pointer-stack-toast");
  await front.hover();
  await expect(stack).toHaveAttribute("data-expanded", "true");
  await page.mouse.move(10, 10);
  await expect(stack).toHaveAttribute("data-expanded", "false");

  await page.getByText("Latest action", { exact: true }).click();
  await expect(stack).toHaveAttribute("data-expanded", "true");
  await page.getByRole("button", { name: "Act older" }).click();
  await expect(page.getByTestId("pointer-log")).toContainText("older");

  await page.getByText("Latest action", { exact: true }).click();
  await expect(stack).toHaveAttribute("data-expanded", "false");
  await expect(front.getByRole("button", { name: "Close" })).toBeFocused();

  await front.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("pointer-log")).toContainText("closed:1");
  await expect(page.getByTestId("pointer-stack-toast").getByRole("button", { name: "Close" })).toBeFocused();
});

test("docked browser rail stack uses click expansion and stays stable on hover", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 360 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-docked-rail"));

  const stack = page.getByTestId("app-toast-stack");
  const group = page.getByTestId("browser-rail-toasts");
  await expect(stack).toBeVisible();
  await expect(group).not.toHaveAttribute("data-docked");

  await stack.hover();
  await page.waitForTimeout(150);
  await expect(stack).toHaveAttribute("data-expanded", "false");
  await expect(group).not.toHaveAttribute("data-docked");

  await page.getByText("Rail latest", { exact: true }).click();
  await expect(stack).toHaveAttribute("data-expanded", "true");
  await expect(group).toHaveAttribute("data-docked");

  await page.mouse.move(10, 10);
  await page.waitForTimeout(150);
  await expect(stack).toHaveAttribute("data-expanded", "true");
  await expect(group).toHaveAttribute("data-docked");

  await page.getByRole("button", { name: "Act rail older" }).click();
  await expect(page.getByTestId("rail-log")).toContainText("rail older");
});

test("short viewport bounds the dock inset and keeps protected notices reachable in a scrollable stack", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-docked-rail-short"));

  const stack = page.getByTestId("app-toast-stack");
  const group = page.getByTestId("browser-rail-toasts");
  await expect(group).toHaveAttribute("data-docked");

  const inset = await page.evaluate(
    () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--browser-toast-inset")) || 0,
  );
  expect(inset).toBeGreaterThan(0);
  expect(inset).toBeLessThanOrEqual(240 - 16);

  await expect(stack).toHaveAttribute("data-expanded", "false");
  const initialGroupBox = await group.boundingBox();
  const frontBox = await page.getByTestId("stack-docked-toast").boundingBox();
  const backBox1 = await stack.locator('[data-toast-stack-index="1"]').boundingBox();
  const backBox2 = await stack.locator('[data-toast-stack-index="2"]').boundingBox();
  expect(initialGroupBox).not.toBeNull();
  expect(frontBox).not.toBeNull();
  expect(backBox1).not.toBeNull();
  expect(backBox2).not.toBeNull();
  if (initialGroupBox && frontBox && backBox1 && backBox2) {
    expect(frontBox.y).toBeGreaterThanOrEqual(initialGroupBox.y);
    expect(frontBox.y + frontBox.height).toBeLessThanOrEqual(initialGroupBox.y + initialGroupBox.height);
    expect(backBox1.y).toBeGreaterThanOrEqual(initialGroupBox.y - 0.5);
    expect(backBox1.y).toBeLessThan(frontBox.y);
    expect(backBox2.y).toBeGreaterThanOrEqual(initialGroupBox.y - 0.5);
    expect(backBox2.y).toBeLessThan(backBox1.y);
  }
  await expect(page.getByRole("button", { name: "Act rail latest" })).toBeVisible();

  await page.getByText("Rail latest", { exact: true }).click();
  await expect(stack).toHaveAttribute("data-expanded", "true");
  await expect
    .poll(() =>
      group.evaluate((element) => ({
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        overflowY: getComputedStyle(element).overflowY,
      })),
    )
    .toEqual(
      expect.objectContaining({
        overflowY: "auto",
      }),
    );

  const metrics = await group.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(metrics.maxHeight).toBe("208px");
  expect(metrics.clientHeight).toBeLessThanOrEqual(208);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  const closeButton = page.getByTestId("stack-docked-toast").getByRole("button", { name: "Close" });
  const closeBox = await closeButton.boundingBox();
  const stackBox = await stack.boundingBox();
  expect(closeBox).not.toBeNull();
  expect(stackBox).not.toBeNull();
  if (closeBox && stackBox) {
    expect(closeBox.x).toBeGreaterThanOrEqual(stackBox.x);
    expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(stackBox.x + stackBox.width);
  }
  await expect(closeButton).toBeVisible();

  const protectedAction = page.getByRole("button", { name: "Protected 3 action" });
  await protectedAction.scrollIntoViewIfNeeded();
  await protectedAction.click();
  await expect(page.getByTestId("rail-log")).toContainText("protected 3");

  await closeButton.click();
  await expect(page.getByText("Rail latest", { exact: true })).toHaveCount(0);
});

test("short docked rail keeps the primary recovery toast visible initially and older protected cards scroll-reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-docked-rail-recovery-short"));

  const group = page.getByTestId("browser-rail-toasts");
  await expect(group).toHaveAttribute("data-docked");
  const primary = page.getByTestId("primary-recovery-toast");
  await expect(primary).toBeVisible();
  const primaryBox = await primary.boundingBox();
  const groupBox = await group.boundingBox();
  expect(primaryBox).not.toBeNull();
  expect(groupBox).not.toBeNull();
  if (primaryBox && groupBox) {
    expect(primaryBox.y).toBeGreaterThanOrEqual(groupBox.y);
    expect(primaryBox.y + primaryBox.height).toBeLessThanOrEqual(groupBox.y + groupBox.height);
  }
  const retry = page.getByRole("button", { name: "Retry recovery" });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page.getByTestId("rail-log")).toContainText("recovery");

  const lastProtectedAction = page.getByRole("button", { name: "Protected rail 4 action" });
  await lastProtectedAction.scrollIntoViewIfNeeded();
  await lastProtectedAction.click();
  await expect(page.getByTestId("rail-log")).toContainText("protected 4");
});

test("non-rail bottom stack bounds protected notices with operation and expanded ordinary siblings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-non-rail-viewport"));

  const bottomStack = page.locator("[data-toast-bottom-stack]");
  await expect(bottomStack).toBeVisible();
  const initialMetrics = await bottomStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(initialMetrics.maxHeight).toBe("208px");
  expect(initialMetrics.clientHeight).toBeLessThanOrEqual(208);
  expect(initialMetrics.overflowY).toBe("auto");
  expect(initialMetrics.scrollHeight).toBeGreaterThan(initialMetrics.clientHeight);
  expect(initialMetrics.top).toBeGreaterThanOrEqual(0);
  expect(initialMetrics.bottom).toBeLessThanOrEqual(240);

  const primary = page.getByTestId("app-toast");
  await expect(primary).toContainText("Ordinary latest");
  const primaryBox = await primary.boundingBox();
  const stackBox = await bottomStack.boundingBox();
  expect(primaryBox).not.toBeNull();
  expect(stackBox).not.toBeNull();
  if (primaryBox && stackBox) {
    expect(primaryBox.y).toBeGreaterThanOrEqual(stackBox.y);
    expect(primaryBox.y + primaryBox.height).toBeLessThanOrEqual(stackBox.y + stackBox.height);
  }

  await page.getByText("Ordinary latest", { exact: true }).click();
  const toastStack = page.getByTestId("app-toast-stack");
  await expect(toastStack).toHaveAttribute("data-expanded", "true");
  const stackMetrics = await toastStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(stackMetrics.maxHeight).toBe("none");
  expect(stackMetrics.overflowY).toBe("visible");
  expect(stackMetrics.scrollHeight).toBeLessThanOrEqual(stackMetrics.clientHeight + 1);

  const expandedMetrics = await bottomStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(expandedMetrics.scrollHeight).toBeGreaterThan(expandedMetrics.clientHeight);
  expect(expandedMetrics.top).toBeGreaterThanOrEqual(0);
  expect(expandedMetrics.bottom).toBeLessThanOrEqual(240);

  const followupAction = page.getByRole("button", { name: "Act followup" });
  await followupAction.scrollIntoViewIfNeeded();
  await expect(followupAction).toBeVisible();
  await followupAction.click();
  await expect(page.getByTestId("non-rail-log")).toContainText("followup");

  for (let number = 1; number <= 6; number += 1) {
    const action = page.getByRole("button", { name: `Protected ${number} action` });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeVisible();
    const actionBox = await action.boundingBox();
    const currentStackBox = await bottomStack.boundingBox();
    expect(actionBox).not.toBeNull();
    expect(currentStackBox).not.toBeNull();
    if (actionBox && currentStackBox) {
      expect(actionBox.y).toBeGreaterThanOrEqual(currentStackBox.y - 0.5);
      expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(currentStackBox.y + currentStackBox.height + 0.5);
      expect(actionBox.x).toBeGreaterThanOrEqual(currentStackBox.x - 0.5);
      expect(actionBox.x + actionBox.width).toBeLessThanOrEqual(currentStackBox.x + currentStackBox.width + 0.5);
    }
    await action.click();
    await expect(page.getByTestId("non-rail-log")).toContainText(`protected ${number}`);

    const card = page.getByTestId(`protected-viewport-${number}`);
    const close = card.getByRole("button", { name: "Close" });
    await close.scrollIntoViewIfNeeded();
    await expect(close).toBeVisible();
    const closeBox = await close.boundingBox();
    const closeStackBox = await bottomStack.boundingBox();
    expect(closeBox).not.toBeNull();
    expect(closeStackBox).not.toBeNull();
    if (closeBox && closeStackBox) {
      expect(closeBox.y).toBeGreaterThanOrEqual(closeStackBox.y - 0.5);
      expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(closeStackBox.y + closeStackBox.height + 0.5);
      expect(closeBox.x).toBeGreaterThanOrEqual(closeStackBox.x - 0.5);
      expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(closeStackBox.x + closeStackBox.width + 0.5);
    }
    await close.click();
    await expect(card).toHaveCount(0);
  }
  await expect(page.getByTestId("non-rail-log")).toContainText("closed:6");
});

test("expanded toast stack scrolls itself in a short viewport and keeps close controls reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-expanded-scroll"));

  const stack = page.getByTestId("app-toast-stack");
  await expect(stack).toHaveAttribute("data-expanded", "true");
  const metrics = await stack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(metrics.maxHeight).toBe("208px");
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.clientHeight).toBeLessThanOrEqual(208);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  const lastCard = page.getByTestId("app-toast-stack-item-3");
  const lastClose = lastCard.getByRole("button", { name: "Close" });
  await lastClose.scrollIntoViewIfNeeded();
  expect(await stack.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(lastClose).toBeVisible();
  const lastCloseBox = await lastClose.boundingBox();
  const stackBox = await stack.boundingBox();
  expect(lastCloseBox).not.toBeNull();
  expect(stackBox).not.toBeNull();
  if (lastCloseBox && stackBox) {
    expect(lastCloseBox.y).toBeGreaterThanOrEqual(stackBox.y - 0.5);
    expect(lastCloseBox.y + lastCloseBox.height).toBeLessThanOrEqual(stackBox.y + stackBox.height + 0.5);
    expect(lastCloseBox.x).toBeGreaterThanOrEqual(stackBox.x - 0.5);
    expect(lastCloseBox.x + lastCloseBox.width).toBeLessThanOrEqual(stackBox.x + stackBox.width + 0.5);
  }
  await lastClose.click();
  await expect(page.getByTestId("expanded-log")).toContainText("closed:Expanded card 4");
  await expect(lastCard).toHaveCount(0);

  const firstClose = page.getByTestId("expanded-toast").getByRole("button", { name: "Close" });
  await firstClose.scrollIntoViewIfNeeded();
  await expect(firstClose).toBeVisible();
  const firstCloseBox = await firstClose.boundingBox();
  const firstStackBox = await stack.boundingBox();
  expect(firstCloseBox).not.toBeNull();
  expect(firstStackBox).not.toBeNull();
  if (firstCloseBox && firstStackBox) {
    expect(firstCloseBox.y).toBeGreaterThanOrEqual(firstStackBox.y - 0.5);
    expect(firstCloseBox.y + firstCloseBox.height).toBeLessThanOrEqual(firstStackBox.y + firstStackBox.height + 0.5);
    expect(firstCloseBox.x).toBeGreaterThanOrEqual(firstStackBox.x - 0.5);
    expect(firstCloseBox.x + firstCloseBox.width).toBeLessThanOrEqual(firstStackBox.x + firstStackBox.width + 0.5);
  }
  await firstClose.click();
  await expect(page.getByTestId("expanded-log")).toContainText("closed:Expanded card 1");
});

test("non-rail protected notices are bounded by the viewport and stay reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--toast-stack-protected-viewport"));

  const group = page.locator("[data-toast-protected-group]");
  await expect(group).toBeVisible();
  const metrics = await group.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(metrics.maxHeight).toBe("208px");
  expect(metrics.clientHeight).toBeLessThanOrEqual(208);
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  const lastAction = page.getByRole("button", { name: "Protected 6 action" });
  await lastAction.scrollIntoViewIfNeeded();
  await lastAction.click();
  await expect(page.getByTestId("protected-log")).toContainText("protected 6");

  const lastToast = page.getByTestId("protected-viewport-6");
  const lastClose = lastToast.getByRole("button", { name: "Close" });
  const closeBox = await lastClose.boundingBox();
  const groupBox = await group.boundingBox();
  expect(closeBox).not.toBeNull();
  expect(groupBox).not.toBeNull();
  if (closeBox && groupBox) {
    expect(closeBox.x).toBeGreaterThanOrEqual(groupBox.x);
    expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(groupBox.x + groupBox.width);
  }
  await lastClose.click();
  await expect(page.getByTestId("protected-log")).toContainText("closed:1");
});
