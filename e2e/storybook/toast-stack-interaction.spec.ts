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

  const protectedAction = page.getByRole("button", { name: "Protected 3 action" });
  await protectedAction.scrollIntoViewIfNeeded();
  await protectedAction.click();
  await expect(page.getByTestId("rail-log")).toContainText("protected 3");
});
