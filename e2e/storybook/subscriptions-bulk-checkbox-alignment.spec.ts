import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

test("select-all and visible subscription checkboxes share a horizontal center", async ({ page }) => {
  await page.goto(getStorybookIframeUrl("subscriptions-list-subscriptionslistpane--bulk-selecting"));
  const selectAll = page.getByRole("checkbox", { name: "Select all expanded feeds" });
  const rowCheckboxes = page.getByRole("checkbox", { name: /^Select (?!all expanded feeds$)/ });
  await expect(selectAll).toBeVisible();
  await expect(rowCheckboxes).toHaveCount(3);

  const selectAllCenter = await selectAll.evaluate((checkbox) => {
    const { x, width } = checkbox.getBoundingClientRect();
    return x + width / 2;
  });
  const rowCenters = await rowCheckboxes.evaluateAll((checkboxes) =>
    checkboxes.map((checkbox) => {
      const { x, width } = checkbox.getBoundingClientRect();
      return x + width / 2;
    }),
  );
  const offsets = rowCenters.map((center) => Math.abs(center - selectAllCenter));

  expect(Math.max(...offsets), `Row checkbox center offsets were ${offsets.join(", ")}px`).toBeLessThanOrEqual(0.5);
});
