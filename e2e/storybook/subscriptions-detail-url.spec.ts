import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

const longSiteUrl = "https://news.example.com/category/technology/engineering/editorial-systems/weekly-dispatch";

test("detail URL rows keep long URLs shortened until the full URL is requested", async ({ page }) => {
  await page.goto(getStorybookIframeUrl("subscriptions-detail-subscriptiondetailpane--long-urls"));

  const settings = page.getByTestId("subscriptions-detail-settings");
  const siteLink = settings.locator(`a[href="${longSiteUrl}"]`);
  await expect(siteLink).toBeVisible();
  await expect(siteLink).not.toHaveText(longSiteUrl);
  await expect(settings.getByText(longSiteUrl)).toHaveCount(0);

  const showFull = settings.getByRole("button", { name: "Show full Website URL" });
  await expect(showFull).toHaveAttribute("aria-expanded", "false");
  await showFull.click();

  await expect(settings.getByText(longSiteUrl)).toBeVisible();
  await expect(settings.getByRole("button", { name: "Show shortened Website URL" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );

  await settings.getByRole("button", { name: "Show shortened Website URL" }).click();
  await expect(settings.getByText(longSiteUrl)).toHaveCount(0);
});

test("narrow detail pane keeps the back-to-list action visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto(getStorybookIframeUrl("subscriptions-detail-subscriptiondetailpane--back-to-list"));

  await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible();
});
