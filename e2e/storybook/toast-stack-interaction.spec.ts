import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("stack pointer interactions work under the production pointer-events-none parent", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 500 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-interaction"));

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
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-docked-rail"));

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
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-docked-rail-short"));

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
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-docked-rail-recovery-short"));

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
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-non-rail-viewport"));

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
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-expanded-scroll"));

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

test("browser-open update primary and protected notices stay in a bounded non-rail stack", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-browser-update-viewport"));

  const bottomStack = page.locator("[data-toast-bottom-stack]");
  await expect(bottomStack).toHaveAttribute("data-toast-anchor", "bottom");
  const metrics = await bottomStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(metrics.maxHeight).toBe("208px");
  expect(metrics.clientHeight).toBeLessThanOrEqual(208);
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(240);

  const updateToast = page.getByTestId("browser-update-toast");
  await expect(updateToast).toContainText("Update ready in browser");
  const updateBox = await updateToast.boundingBox();
  const stackBox = await bottomStack.boundingBox();
  expect(updateBox).not.toBeNull();
  expect(stackBox).not.toBeNull();
  if (updateBox && stackBox) {
    expect(updateBox.y).toBeGreaterThanOrEqual(stackBox.y);
    expect(updateBox.y + updateBox.height).toBeLessThanOrEqual(stackBox.y + stackBox.height);
  }
  await page.getByRole("button", { name: "Restart update" }).click();
  await expect(page.getByTestId("browser-update-log")).toContainText("restart");
  await updateToast.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("browser-update-log")).toContainText("update closed");

  const firstAction = page.getByRole("button", { name: "Protected browser 1 action" });
  await firstAction.scrollIntoViewIfNeeded();
  await expect(firstAction).toBeVisible();
  const firstActionBox = await firstAction.boundingBox();
  const currentStackBox = await bottomStack.boundingBox();
  expect(firstActionBox).not.toBeNull();
  expect(currentStackBox).not.toBeNull();
  if (firstActionBox && currentStackBox) {
    expect(firstActionBox.y).toBeGreaterThanOrEqual(currentStackBox.y - 0.5);
    expect(firstActionBox.y + firstActionBox.height).toBeLessThanOrEqual(
      currentStackBox.y + currentStackBox.height + 0.5,
    );
  }
  await firstAction.click();
  await expect(page.getByTestId("browser-update-log")).toContainText("protected browser 1");

  const firstClose = page.getByTestId("protected-browser-1").getByRole("button", { name: "Close" });
  await firstClose.scrollIntoViewIfNeeded();
  await expect(firstClose).toBeVisible();
  const firstCloseBox = await firstClose.boundingBox();
  const closeStackBox = await bottomStack.boundingBox();
  expect(firstCloseBox).not.toBeNull();
  expect(closeStackBox).not.toBeNull();
  if (firstCloseBox && closeStackBox) {
    expect(firstCloseBox.x).toBeGreaterThanOrEqual(closeStackBox.x - 0.5);
    expect(firstCloseBox.x + firstCloseBox.width).toBeLessThanOrEqual(closeStackBox.x + closeStackBox.width + 0.5);
  }
  await firstClose.click();
  await expect(page.getByTestId("browser-update-log")).toContainText("closed:1");

  const lastAction = page.getByRole("button", { name: "Protected browser 5 action" });
  await lastAction.scrollIntoViewIfNeeded();
  await expect(lastAction).toBeVisible();
  await lastAction.click();
  await expect(page.getByTestId("browser-update-log")).toContainText("protected browser 5");
});

test("browser-open update operation followup stays inside the bounded browser rail", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-browser-update-operation"));

  const group = page.getByTestId("browser-rail-toasts");
  await expect(group).toHaveAttribute("data-docked");
  const metrics = await group.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    scrollTop: element.scrollTop,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(metrics.maxHeight).toBe("208px");
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.clientHeight).toBeLessThanOrEqual(208);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.scrollTop).toBe(0);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(240);

  const inset = await page.evaluate(
    () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--browser-toast-inset")) || 0,
  );
  expect(inset).toBeGreaterThan(0);
  expect(inset).toBeLessThanOrEqual(240 - 16);

  const updateToast = group.getByTestId("browser-update-operation-toast");
  await expect(updateToast).toContainText("Update ready in browser");
  const updateAction = page.getByRole("button", { name: "Restart update" });
  await expect(updateAction).toBeVisible();
  const updateToastBox = await updateToast.boundingBox();
  const updateActionBox = await updateAction.boundingBox();
  const initialGroupBox = await group.boundingBox();
  expect(updateToastBox).not.toBeNull();
  expect(updateActionBox).not.toBeNull();
  expect(initialGroupBox).not.toBeNull();
  if (updateToastBox && updateActionBox && initialGroupBox) {
    expect(updateToastBox.y).toBeGreaterThanOrEqual(initialGroupBox.y - 0.5);
    expect(updateToastBox.y + updateToastBox.height).toBeLessThanOrEqual(
      initialGroupBox.y + initialGroupBox.height + 0.5,
    );
    expect(updateActionBox.y).toBeGreaterThanOrEqual(initialGroupBox.y - 0.5);
    expect(updateActionBox.y + updateActionBox.height).toBeLessThanOrEqual(
      initialGroupBox.y + initialGroupBox.height + 0.5,
    );
  }
  await updateAction.click();
  await expect(page.getByTestId("browser-update-operation-log")).toContainText("restart");

  const stack = page.getByTestId("app-toast-stack");
  await stack.scrollIntoViewIfNeeded();
  await expect(stack).toHaveAttribute("data-expanded", "false");
  const scrollTopBeforeHover = await group.evaluate((element) => element.scrollTop);
  const boxBeforeHover = await group.boundingBox();
  await stack.hover();
  await page.waitForTimeout(150);
  await expect(stack).toHaveAttribute("data-expanded", "false");
  expect(await group.evaluate((element) => element.scrollTop)).toBe(scrollTopBeforeHover);
  const boxAfterHover = await group.boundingBox();
  expect(boxBeforeHover).not.toBeNull();
  expect(boxAfterHover).not.toBeNull();
  if (boxBeforeHover && boxAfterHover) {
    expect(Math.abs(boxAfterHover.y - boxBeforeHover.y)).toBeLessThan(0.5);
    expect(Math.abs(boxAfterHover.height - boxBeforeHover.height)).toBeLessThan(0.5);
  }

  await page.getByText("Ordinary rail latest", { exact: true }).click();
  await expect(stack).toHaveAttribute("data-expanded", "true");
  const ordinaryAction = page.getByRole("button", { name: "Act ordinary rail latest" });
  await ordinaryAction.scrollIntoViewIfNeeded();
  await expect(ordinaryAction).toBeVisible();
  await ordinaryAction.click();
  await expect(page.getByTestId("browser-update-operation-log")).toContainText("ordinary latest");

  const recoveryAction = page.getByRole("button", { name: "Retry rail recovery" });
  await recoveryAction.scrollIntoViewIfNeeded();
  await expect(recoveryAction).toBeVisible();
  const recoveryBox = await recoveryAction.boundingBox();
  const recoveryGroupBox = await group.boundingBox();
  expect(recoveryBox).not.toBeNull();
  expect(recoveryGroupBox).not.toBeNull();
  if (recoveryBox && recoveryGroupBox) {
    expect(recoveryBox.y).toBeGreaterThanOrEqual(recoveryGroupBox.y - 0.5);
    expect(recoveryBox.y + recoveryBox.height).toBeLessThanOrEqual(recoveryGroupBox.y + recoveryGroupBox.height + 0.5);
  }
  await recoveryAction.click();
  await expect(page.getByTestId("browser-update-operation-log")).toContainText("recovery");

  const protectedAction = page.getByRole("button", { name: "Protected rail 3 action" });
  await protectedAction.scrollIntoViewIfNeeded();
  await expect(protectedAction).toBeVisible();
  await protectedAction.click();
  await expect(page.getByTestId("browser-update-operation-log")).toContainText("protected rail 3");

  const followup = group.getByTestId("feed-added-toast");
  await expect(followup).toContainText("Feed added in browser");
  const operationAction = page.getByRole("button", { name: "Open added feed" });
  await operationAction.scrollIntoViewIfNeeded();
  await expect(operationAction).toBeVisible();
  const operationBox = await operationAction.boundingBox();
  const operationGroupBox = await group.boundingBox();
  expect(operationBox).not.toBeNull();
  expect(operationGroupBox).not.toBeNull();
  if (operationBox && operationGroupBox) {
    expect(operationBox.y).toBeGreaterThanOrEqual(operationGroupBox.y - 0.5);
    expect(operationBox.y + operationBox.height).toBeLessThanOrEqual(
      operationGroupBox.y + operationGroupBox.height + 0.5,
    );
  }
  await operationAction.click();
  await expect(page.getByTestId("browser-update-operation-log")).toContainText("feed added");

  const pending = page.getByTestId("updater-pending");
  await pending.scrollIntoViewIfNeeded();
  await expect(pending).toBeVisible();
  const pendingSlot = page.locator(".toast-pending-slot");
  await expect(pendingSlot).toHaveCount(1);
  expect(await pendingSlot.evaluate((element) => getComputedStyle(element).order)).toBe("0");
  expect(await pendingSlot.evaluate((element) => element.classList.contains("order-last"))).toBe(false);
  expect(await group.evaluate((element) => element.lastElementChild?.classList.contains("toast-pending-slot"))).toBe(
    true,
  );
  const pendingBox = await pending.boundingBox();
  const pendingGroupBox = await group.boundingBox();
  expect(pendingBox).not.toBeNull();
  expect(pendingGroupBox).not.toBeNull();
  if (pendingBox && pendingGroupBox) {
    expect(pendingBox.y).toBeGreaterThanOrEqual(pendingGroupBox.y - 0.5);
    expect(pendingBox.y + pendingBox.height).toBeLessThanOrEqual(pendingGroupBox.y + pendingGroupBox.height + 0.5);
  }
  const restartAgain = pending.getByRole("button", { name: "Restart again" });
  const later = pending.getByRole("button", { name: "Later" });
  await expect(restartAgain).toBeVisible();
  await expect(later).toBeVisible();
  await restartAgain.click();
  await expect(restartAgain).toBeVisible();
  await later.click();
  await expect(pending).toHaveCount(0);
});

test("ungrouped browser-rail toast stays fixed outside the bounded pending stack", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-browser-rail-ungrouped"));

  const toast = page.getByTestId("ungrouped-rail-toast");
  await expect(toast).toBeVisible();
  await toast.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
  const toastMetrics = await toast.evaluate((element) => ({
    position: getComputedStyle(element).position,
    top: element.getBoundingClientRect().top,
    right: window.innerWidth - element.getBoundingClientRect().right,
    inBottomStack: element.closest("[data-toast-bottom-stack]") !== null,
    inPendingStack: element.closest("[data-toast-pending-stack]") !== null,
  }));
  expect(toastMetrics.position).toBe("fixed");
  expect(toastMetrics.top).toBeGreaterThanOrEqual(0);
  expect(toastMetrics.right).toBeGreaterThan(0);
  expect(toastMetrics.inBottomStack).toBe(false);
  expect(toastMetrics.inPendingStack).toBe(false);
  const toastBox = await toast.boundingBox();
  expect(toastBox).not.toBeNull();
  if (toastBox) {
    expect(toastBox.x).toBeGreaterThanOrEqual(0);
    expect(toastBox.x + toastBox.width).toBeLessThanOrEqual(390);
    expect(toastBox.y).toBeGreaterThanOrEqual(0);
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(240);
  }
  await page.getByRole("button", { name: "Act ungrouped rail" }).click();
  await expect(page.getByTestId("ungrouped-rail-log")).toContainText("rail action");

  const pendingStack = page.locator("[data-toast-pending-stack]");
  await expect(pendingStack).toBeVisible();
  const pendingStackMetrics = await pendingStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(pendingStackMetrics.maxHeight).toBe("208px");
  expect(pendingStackMetrics.overflowY).toBe("auto");
  expect(pendingStackMetrics.clientHeight).toBeLessThanOrEqual(208);
  const pending = page.getByTestId("updater-pending");
  await expect(pending).toBeVisible();
  const pendingBox = await pending.boundingBox();
  const pendingStackBox = await pendingStack.boundingBox();
  expect(pendingBox).not.toBeNull();
  expect(pendingStackBox).not.toBeNull();
  if (pendingBox && pendingStackBox) {
    expect(pendingBox.y).toBeGreaterThanOrEqual(pendingStackBox.y - 0.5);
    expect(pendingBox.y + pendingBox.height).toBeLessThanOrEqual(pendingStackBox.y + pendingStackBox.height + 0.5);
  }
  if (toastBox && pendingBox) {
    expect(toastBox.y).toBeLessThan(pendingBox.y);
  }
  expect(
    await page.evaluate(() => {
      const fixed = document.querySelector('[data-testid="ungrouped-rail-toast"]');
      const pendingCard = document.querySelector('[data-testid="updater-pending"]');
      if (!(fixed instanceof Node) || !(pendingCard instanceof Node)) return false;
      return Boolean(fixed.compareDocumentPosition(pendingCard) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);
  const restartAgain = pending.getByRole("button", { name: "Restart again" });
  const later = pending.getByRole("button", { name: "Later" });
  await expect(restartAgain).toBeVisible();
  await expect(later).toBeVisible();
  await page.getByRole("button", { name: "Act ungrouped rail" }).focus();
  await page.keyboard.press("Tab");
  await expect(toast.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(later).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(restartAgain).toBeFocused();
  await restartAgain.click();
  await expect(restartAgain).toBeVisible();
  await later.click();
  await expect(pending).toHaveCount(0);

  const toastAfterPending = await toast.evaluate((element) => ({
    position: getComputedStyle(element).position,
    top: element.getBoundingClientRect().top,
    right: window.innerWidth - element.getBoundingClientRect().right,
  }));
  expect(toastAfterPending.position).toBe("fixed");
  expect(Math.abs(toastAfterPending.top - toastMetrics.top)).toBeLessThan(0.5);
  expect(Math.abs(toastAfterPending.right - toastMetrics.right)).toBeLessThan(0.5);
});

test("default bottom stack keeps latest toast visible with pending updater", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-bottom-pending-viewport"));

  const bottomStack = page.locator("[data-toast-bottom-stack]");
  await expect(bottomStack).toHaveAttribute("data-toast-anchor", "bottom");
  const metrics = await bottomStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    scrollTop: element.scrollTop,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(metrics.maxHeight).toBe("208px");
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.clientHeight).toBeLessThanOrEqual(208);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.scrollTop).toBeGreaterThan(0);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(240);

  const latest = page.getByTestId("bottom-pending-toast");
  await expect(latest).toBeVisible();
  const latestBox = await latest.boundingBox();
  const stackBox = await bottomStack.boundingBox();
  expect(latestBox).not.toBeNull();
  expect(stackBox).not.toBeNull();
  if (latestBox && stackBox) {
    expect(latestBox.y).toBeGreaterThanOrEqual(stackBox.y - 0.5);
    expect(latestBox.y + latestBox.height).toBeLessThanOrEqual(stackBox.y + stackBox.height + 0.5);
    expect(latestBox.y + latestBox.height).toBeGreaterThanOrEqual(stackBox.y + stackBox.height - 20);
  }
  const pendingSlot = page.locator(".toast-pending-slot");
  await expect(pendingSlot).toHaveCount(1);
  expect(await pendingSlot.evaluate((element) => getComputedStyle(element).order)).toBe("0");
  expect(await pendingSlot.evaluate((element) => element.classList.contains("order-last"))).toBe(false);
  expect(
    await bottomStack.evaluate((element) => {
      const pending = element.querySelector('[data-testid="updater-pending"]');
      const latestToast = element.querySelector('[data-testid="bottom-pending-toast"]');
      if (!(pending instanceof Node) || !(latestToast instanceof Node)) return false;
      return Boolean(pending.compareDocumentPosition(latestToast) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);
  const latestAction = page.getByRole("button", { name: "Act bottom latest" });
  await expect(latestAction).toBeVisible();
  await latestAction.click();
  await expect(page.getByTestId("bottom-pending-log")).toContainText("bottom latest");

  const pending = page.getByTestId("updater-pending");
  await pending.scrollIntoViewIfNeeded();
  await expect(pending).toBeVisible();
  const pendingBox = await pending.boundingBox();
  const pendingStackBox = await bottomStack.boundingBox();
  expect(pendingBox).not.toBeNull();
  expect(pendingStackBox).not.toBeNull();
  if (pendingBox && pendingStackBox) {
    expect(pendingBox.y).toBeGreaterThanOrEqual(pendingStackBox.y - 0.5);
    expect(pendingBox.y + pendingBox.height).toBeLessThanOrEqual(pendingStackBox.y + pendingStackBox.height + 0.5);
  }
  const restartAgain = pending.getByRole("button", { name: "Restart again" });
  const later = pending.getByRole("button", { name: "Later" });
  await expect(restartAgain).toBeVisible();
  await expect(later).toBeVisible();
  await restartAgain.click();
  await expect(restartAgain).toBeVisible();
  await later.click();
  await expect(pending).toHaveCount(0);
});

test("top-anchored account-settings stack bounds height and keeps latest actions at top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-top-anchored-viewport"));

  const bottomStack = page.locator("[data-toast-bottom-stack]");
  await expect(bottomStack).toHaveAttribute("data-toast-anchor", "top");
  const metrics = await bottomStack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    scrollTop: element.scrollTop,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(metrics.maxHeight).toBe("144px");
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.clientHeight).toBeLessThanOrEqual(144);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.scrollTop).toBe(0);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(240);

  const latest = page.getByTestId("app-toast");
  await expect(latest).toContainText("Top latest");
  const latestBox = await latest.boundingBox();
  const stackBox = await bottomStack.boundingBox();
  expect(latestBox).not.toBeNull();
  expect(stackBox).not.toBeNull();
  if (latestBox && stackBox) {
    expect(latestBox.y).toBeGreaterThanOrEqual(stackBox.y);
    expect(latestBox.y + latestBox.height).toBeLessThanOrEqual(stackBox.y + stackBox.height);
  }

  const toastStack = page.getByTestId("app-toast-stack");
  await expect(toastStack).toHaveAttribute("data-expanded", "false");
  const frontBox = await page.getByTestId("app-toast").boundingBox();
  const backBox1 = await toastStack.locator('[data-toast-stack-index="1"]').boundingBox();
  const backBox2 = await toastStack.locator('[data-toast-stack-index="2"]').boundingBox();
  expect(frontBox).not.toBeNull();
  expect(backBox1).not.toBeNull();
  expect(backBox2).not.toBeNull();
  if (stackBox && frontBox && backBox1 && backBox2) {
    expect(backBox1.y).toBeGreaterThanOrEqual(stackBox.y - 0.5);
    expect(backBox1.y).toBeLessThan(frontBox.y);
    expect(backBox2.y).toBeGreaterThanOrEqual(stackBox.y - 0.5);
    expect(backBox2.y).toBeLessThan(backBox1.y);
  }

  await page.getByText("Top latest", { exact: true }).click();
  await expect(toastStack).toHaveAttribute("data-expanded", "true");
  expect(await bottomStack.evaluate((element) => element.scrollTop)).toBe(0);
  await page.getByRole("button", { name: "Act top latest" }).click();
  expect(await bottomStack.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(page.getByTestId("top-anchor-log")).toContainText("top latest");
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
    scrollTop: element.scrollTop,
    top: element.getBoundingClientRect().top,
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(expandedMetrics.scrollHeight).toBeGreaterThan(expandedMetrics.clientHeight);
  expect(expandedMetrics.scrollTop).toBe(0);
  expect(expandedMetrics.top).toBeGreaterThanOrEqual(0);
  expect(expandedMetrics.bottom).toBeLessThanOrEqual(240);

  for (let number = 1; number <= 5; number += 1) {
    const action = page.getByRole("button", { name: `Protected top ${number} action` });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeVisible();
    const actionBox = await action.boundingBox();
    const currentStackBox = await bottomStack.boundingBox();
    expect(actionBox).not.toBeNull();
    expect(currentStackBox).not.toBeNull();
    if (actionBox && currentStackBox) {
      expect(actionBox.y).toBeGreaterThanOrEqual(currentStackBox.y - 0.5);
      expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(currentStackBox.y + currentStackBox.height + 0.5);
    }
    expect(await bottomStack.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await action.click();
    await expect(page.getByTestId("top-anchor-log")).toContainText(`protected top ${number}`);

    const card = page.getByTestId(`protected-top-${number}`);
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
  await expect(page.getByTestId("top-anchor-log")).toContainText("closed:5");

  const followupAction = page.getByRole("button", { name: "Act top followup" });
  await followupAction.scrollIntoViewIfNeeded();
  await expect(followupAction).toBeVisible();
  await followupAction.click();
  await expect(page.getByTestId("top-anchor-log")).toContainText("top followup");

  const pending = page.getByTestId("updater-pending");
  await pending.scrollIntoViewIfNeeded();
  await expect(pending).toBeVisible();
  const pendingSlot = page.locator(".toast-pending-slot");
  await expect(pendingSlot).toHaveCount(1);
  expect(await pendingSlot.evaluate((element) => getComputedStyle(element).order)).toBe("0");
  expect(await pendingSlot.evaluate((element) => element.classList.contains("order-last"))).toBe(false);
  const primaryBox = await page.getByTestId("app-toast").boundingBox();
  const followupBox = await page.getByTestId("top-followup-toast").boundingBox();
  const pendingBox = await pending.boundingBox();
  expect(primaryBox).not.toBeNull();
  expect(followupBox).not.toBeNull();
  expect(pendingBox).not.toBeNull();
  if (primaryBox && followupBox && pendingBox) {
    expect(primaryBox.y).toBeLessThan(followupBox.y);
    expect(followupBox.y).toBeLessThan(pendingBox.y);
  }
  const restartAgain = pending.getByRole("button", { name: "Restart again" });
  const later = pending.getByRole("button", { name: "Later" });
  await expect(restartAgain).toBeVisible();
  await expect(later).toBeVisible();
  await restartAgain.click();
  await expect(restartAgain).toBeVisible();
  await later.click();
  await expect(pending).toHaveCount(0);
});

test("collapsed ordinary stack cue stays visible in the non-rail bottom stack", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-bottom-collapsed-cue"));

  const bottomStack = page.locator("[data-toast-bottom-stack]");
  const stack = page.getByTestId("app-toast-stack");
  await expect(stack).toHaveAttribute("data-expanded", "false");
  const stackBox = await bottomStack.boundingBox();
  const frontBox = await page.getByTestId("app-toast").boundingBox();
  const backBox1 = await stack.locator('[data-toast-stack-index="1"]').boundingBox();
  const backBox2 = await stack.locator('[data-toast-stack-index="2"]').boundingBox();
  expect(stackBox).not.toBeNull();
  expect(frontBox).not.toBeNull();
  expect(backBox1).not.toBeNull();
  expect(backBox2).not.toBeNull();
  if (stackBox && frontBox && backBox1 && backBox2) {
    expect(frontBox.y).toBeGreaterThanOrEqual(stackBox.y);
    expect(frontBox.y + frontBox.height).toBeLessThanOrEqual(stackBox.y + stackBox.height);
    expect(backBox1.y).toBeGreaterThanOrEqual(stackBox.y - 0.5);
    expect(backBox1.y).toBeLessThan(frontBox.y);
    expect(backBox2.y).toBeGreaterThanOrEqual(stackBox.y - 0.5);
    expect(backBox2.y).toBeLessThan(backBox1.y);
  }
  await expect(page.getByRole("button", { name: "Act cue latest" })).toBeVisible();
});

test("docked rail expanded stack chains scrolling to protected notices without nested scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-docked-rail-long"));

  const group = page.getByTestId("browser-rail-toasts");
  const stack = page.getByTestId("app-toast-stack");
  await expect(group).toHaveAttribute("data-docked");
  await expect(stack).toHaveAttribute("data-expanded", "false");
  await page.getByText(/^Long ordinary latest:/).click();
  await expect(stack).toHaveAttribute("data-expanded", "true");

  const stackMetrics = await stack.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    scrollTop: element.scrollTop,
  }));
  expect(stackMetrics.maxHeight).toBe("none");
  expect(stackMetrics.overflowY).toBe("visible");
  expect(stackMetrics.scrollHeight).toBeLessThanOrEqual(stackMetrics.clientHeight + 1);
  expect(stackMetrics.scrollTop).toBe(0);

  const groupMetrics = await group.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(groupMetrics.maxHeight).toBe("208px");
  expect(groupMetrics.overflowY).toBe("auto");
  expect(groupMetrics.scrollHeight).toBeGreaterThan(groupMetrics.clientHeight);

  await group.evaluate((element) => {
    element.scrollTop = 0;
  });
  const stackBox = await stack.boundingBox();
  expect(stackBox).not.toBeNull();
  if (stackBox) {
    const x = stackBox.x + stackBox.width / 2;
    const y = Math.max(20, Math.min(220, stackBox.y + 20));
    await page.mouse.move(x, y);
  }
  const beforeWheel = await group.evaluate((element) => element.scrollTop);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => group.evaluate((element) => element.scrollTop)).toBeGreaterThan(beforeWheel);

  const protectedAction = page.getByRole("button", { name: "Protected long 3 action" });
  await protectedAction.scrollIntoViewIfNeeded();
  await expect(protectedAction).toBeVisible();
  await protectedAction.click();
  await expect(page.getByTestId("rail-long-log")).toContainText("protected long 3");
});

test("non-rail protected notices are bounded by the viewport and stay reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(getStorybookIframeUrl("shared-feedback-apptoaststack--toast-stack-protected-viewport"));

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
