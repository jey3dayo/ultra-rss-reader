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
