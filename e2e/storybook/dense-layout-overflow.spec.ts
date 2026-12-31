import { expect, type Page, test, type ViewportSize } from "@playwright/test";
import {
  expectedGoogleFaviconHttp404UrlMatchers,
  expectNoRuntimeErrors,
  expectNoStorybookRuntimeErrorDom,
  installRuntimeErrorGuard,
} from "../helpers/runtime-error-guard";
import { getStorybookIframeUrl } from "./storybook-index-payload";

type DenseLayoutOverflowCase = {
  storyId: string;
  viewport: ViewportSize;
};

const denseLayoutOverflowCases = [
  {
    storyId: "reader-article-articletoolbarview--mobile-japanese-long-labels",
    viewport: { width: 390, height: 220 },
  },
  {
    storyId: "settings-shell-settingsmodalview--dense-narrow-viewport",
    viewport: { width: 390, height: 844 },
  },
  {
    storyId: "settings-account-accountdetailview--japanese-long-labels-dense",
    viewport: { width: 640, height: 720 },
  },
  {
    storyId: "subscriptions-list-subscriptionslistpane--reader-aligned",
    viewport: { width: 900, height: 720 },
  },
  {
    storyId: "reader-article-articlecontentview--worst-case-article-typography",
    viewport: { width: 784, height: 900 },
  },
  {
    storyId: "reader-sidebar-feedtreeview--worst-case-unread-counts",
    viewport: { width: 256, height: 480 },
  },
] satisfies readonly DenseLayoutOverflowCase[];

async function openStory(page: Page, storyId: string) {
  const runtimeErrors = installRuntimeErrorGuard(page, {
    allowedHttp404UrlMatchers: expectedGoogleFaviconHttp404UrlMatchers,
  });

  try {
    await expect(async () => {
      runtimeErrors.clear();
      await page.goto(getStorybookIframeUrl(storyId), { waitUntil: "domcontentloaded", timeout: 15000 });
      await expect(page.locator("#storybook-root > *, [role='dialog']").first()).toBeVisible({
        timeout: 15000,
      });
    }).toPass({ timeout: 120000, intervals: [1000, 2000, 5000] });

    await expectNoStorybookRuntimeErrorDom(page);
    expectNoRuntimeErrors(page);
  } finally {
    runtimeErrors.dispose();
  }
}

const categoryAlignmentStoryId = "settings-shell-settingsmodalview--category-alignment";
const categoryAlignmentNavLabels = ["一般", "フィードタグ", "記事タグ", "ショートカット"] as const;
const settingsContentViewportSelector =
  '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]';

type SettingsAlignmentMetrics = {
  headingLeft: number;
  firstGroupLeft: number | null;
};

async function readSettingsAlignmentMetrics(page: Page): Promise<SettingsAlignmentMetrics> {
  return page.evaluate(() => {
    const heading = document.querySelector<HTMLElement>('[data-testid="settings-content-title"]');
    const viewport = document.querySelector<HTMLElement>(
      '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]',
    );
    if (!heading || !viewport) {
      throw new Error("Settings content heading or scroll viewport was not rendered");
    }
    const firstGroup = viewport.querySelector<HTMLElement>("section, form");
    return {
      headingLeft: heading.getBoundingClientRect().left,
      firstGroupLeft: firstGroup ? firstGroup.getBoundingClientRect().left : null,
    };
  });
}

test.describe("Storybook settings category alignment", () => {
  // Enable after the settings alignment changes in #1544 land.
  test.fixme("keeps the page heading and first group on one left edge across categories", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStory(page, categoryAlignmentStoryId);

    const measurements: Array<{ label: string } & SettingsAlignmentMetrics> = [];
    for (const label of categoryAlignmentNavLabels) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await expect(page.locator('[data-testid="settings-content-title"]')).toBeVisible();
      measurements.push({ label, ...(await readSettingsAlignmentMetrics(page)) });
    }

    for (const measurement of measurements) {
      expect(measurement.firstGroupLeft, `${measurement.label} first group edge`).not.toBeNull();
      if (measurement.firstGroupLeft === null) continue;
      expect(
        Math.abs(measurement.headingLeft - measurement.firstGroupLeft),
        `${measurement.label} heading and first group left edges were ${measurement.headingLeft}px and ${measurement.firstGroupLeft}px`,
      ).toBeLessThanOrEqual(1);
    }
    const headingLefts = measurements.map((measurement) => measurement.headingLeft);
    expect(Math.max(...headingLefts) - Math.min(...headingLefts)).toBeLessThanOrEqual(1);
  });

  // Enable after the settings alignment changes in #1544 land.
  test.fixme("keeps the final shortcut control reachable after scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 568 });
    await openStory(page, categoryAlignmentStoryId);
    await page.getByRole("button", { name: "ショートカット", exact: true }).click();
    await expect(page.locator('[data-testid="settings-content-title"]')).toBeVisible();

    const viewport = page.locator(settingsContentViewportSelector);
    const scrollState = await viewport.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      return {
        scrollTop: element.scrollTop,
        maxScrollTop: element.scrollHeight - element.clientHeight,
      };
    });
    expect(scrollState.scrollTop).toBeGreaterThanOrEqual(scrollState.maxScrollTop - 1);
    await expect(page.locator(`${settingsContentViewportSelector} button`).last()).toBeVisible();
  });
});

test.describe("Storybook dense UI layout overflow", () => {
  for (const { storyId, viewport } of denseLayoutOverflowCases) {
    test(`${storyId} does not create page-level horizontal overflow`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openStory(page, storyId);

      const overflow = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
      }));

      expect(overflow).toEqual({
        clientWidth: viewport.width,
        scrollWidth: viewport.width,
        bodyScrollWidth: viewport.width,
      });
    });
  }
});
