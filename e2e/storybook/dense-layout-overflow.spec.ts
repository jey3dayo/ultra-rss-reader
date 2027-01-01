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
    storyId: "settings-account-addaccountformview--fresh-rss-account-narrow",
    viewport: { width: 390, height: 720 },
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
const settingsContentViewportSelector =
  '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]';
const settingsContentTitleSelector = '[data-testid="settings-content-title"]';
const settingsFirstGroupSelector =
  'section, form, [data-testid="service-picker-surface"], [data-testid="mcp-settings-content"] > div';
const settingsSectionGridContainerSelector = '[data-testid="settings-section-grid-container"]';
const settingsSectionGridSelector = '[data-testid="settings-section-grid"]';
const settingsSectionColumnSelector = '[data-testid="settings-section-column"]';

const categoryAlignmentViewports: readonly ViewportSize[] = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1120, height: 800 },
  { width: 1024, height: 768 },
  { width: 768, height: 600 },
  { width: 640, height: 480 },
  { width: 639, height: 480 },
  { width: 390, height: 480 },
];

const shortcutReachabilityViewports: readonly ViewportSize[] = [
  { width: 390, height: 568 },
  { width: 390, height: 480 },
  { width: 320, height: 568 },
];

type SettingsAlignmentMetrics = {
  contentShellLeft: number;
  headerGutter: number;
  viewportGutter: number;
  headingLeft: number;
  firstGroupLeft: number | null;
  pageClientWidth: number;
  pageScrollWidth: number;
  bodyClientWidth: number;
  bodyScrollWidth: number;
  viewportClientWidth: number;
  viewportScrollWidth: number;
};

async function waitForContentSwap(page: Page) {
  await page.evaluate(() =>
    Promise.race([
      Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]),
  );
}

async function readSettingsAlignmentMetrics(page: Page): Promise<SettingsAlignmentMetrics> {
  return page.evaluate((firstGroupSelector) => {
    const shell = document.querySelector<HTMLElement>('[data-testid="settings-content-shell"]');
    const header = document.querySelector<HTMLElement>('[data-testid="settings-content-header"]');
    const heading = document.querySelector<HTMLElement>('[data-testid="settings-content-title"]');
    const viewport = document.querySelector<HTMLElement>(
      '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]',
    );
    if (!shell || !header || !heading || !viewport) {
      throw new Error("Settings content shell, heading, or scroll viewport was not rendered");
    }
    const firstGroup = viewport.querySelector<HTMLElement>(firstGroupSelector);
    return {
      contentShellLeft: shell.getBoundingClientRect().left,
      headerGutter: (header.offsetWidth - header.clientWidth) / 2,
      viewportGutter: (viewport.offsetWidth - viewport.clientWidth) / 2,
      headingLeft: heading.getBoundingClientRect().left,
      firstGroupLeft: firstGroup ? firstGroup.getBoundingClientRect().left : null,
      pageClientWidth: document.documentElement.clientWidth,
      pageScrollWidth: document.documentElement.scrollWidth,
      bodyClientWidth: document.body.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      viewportClientWidth: viewport.clientWidth,
      viewportScrollWidth: viewport.scrollWidth,
    };
  }, settingsFirstGroupSelector);
}

type CategoryAlignmentState = {
  label: string;
  title: string;
  open: (page: Page) => Promise<void>;
};

async function selectNavCategory(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
}

const categoryAlignmentStates: readonly CategoryAlignmentState[] = [
  { label: "一般", title: "一般", open: (page) => selectNavCategory(page, "一般") },
  { label: "閲覧", title: "閲覧", open: (page) => selectNavCategory(page, "閲覧") },
  { label: "外観", title: "外観", open: (page) => selectNavCategory(page, "外観") },
  { label: "ミュート", title: "ミュート", open: (page) => selectNavCategory(page, "ミュート") },
  { label: "フィードタグ", title: "フィードタグ", open: (page) => selectNavCategory(page, "フィードタグ") },
  {
    label: "フィードタグの購読管理",
    title: "@Must Read",
    open: async (page) => {
      await selectNavCategory(page, "フィードタグ");
      await expect(page.locator(settingsContentTitleSelector)).toHaveText("フィードタグ");
      await page.getByRole("button", { name: "@Must Readの購読を管理", exact: true }).click();
    },
  },
  { label: "記事タグ", title: "記事タグ", open: (page) => selectNavCategory(page, "記事タグ") },
  { label: "ショートカット", title: "ショートカット", open: (page) => selectNavCategory(page, "ショートカット") },
  { label: "アクションと共有", title: "アクションと共有", open: (page) => selectNavCategory(page, "アクションと共有") },
  { label: "同期とデータ", title: "同期とデータ", open: (page) => selectNavCategory(page, "同期とデータ") },
  { label: "診断とログ", title: "診断とログ", open: (page) => selectNavCategory(page, "診断とログ") },
  {
    label: "MCP",
    title: "MCP",
    open: async (page) => {
      await selectNavCategory(page, "MCP");
      await expect(
        page.locator(settingsContentViewportSelector).locator('[data-testid="mcp-settings-content"] > div'),
      ).toBeVisible();
    },
  },
  { label: "開発", title: "開発", open: (page) => selectNavCategory(page, "開発") },
  { label: "情報", title: "情報", open: (page) => selectNavCategory(page, "情報") },
  {
    label: "アカウント詳細",
    title: "個人用FreshRSS長い表示名の検証アカウント",
    open: async (page) => {
      await page
        .getByRole("group", { name: "アカウント" })
        .getByRole("button", { name: /FreshRSS/ })
        .click();
    },
  },
  {
    label: "追加・サービス選択",
    title: "アカウントを追加",
    open: async (page) => {
      await page.getByRole("button", { name: "アカウントを追加…", exact: true }).click();
    },
  },
  {
    label: "追加・設定入力",
    title: "FreshRSS",
    open: async (page) => {
      await page.getByRole("button", { name: "アカウントを追加…", exact: true }).click();
      await expect(page.locator(settingsContentTitleSelector)).toHaveText("アカウントを追加");
      await page
        .locator(settingsContentViewportSelector)
        .getByRole("button", { name: /FreshRSS/ })
        .click();
    },
  },
];

async function expectAccountDetailFooterAligned(page: Page, label: string) {
  const alignment = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-testid="account-action-bar"] button');
    const card = document.querySelector<HTMLElement>('[data-testid="account-detail-layout"] section');
    if (!button || !card) {
      throw new Error("Account detail footer action or content card was not rendered");
    }
    const cardStyle = window.getComputedStyle(card);
    const cardContentRight =
      card.getBoundingClientRect().right -
      Number.parseFloat(cardStyle.borderRightWidth) -
      Number.parseFloat(cardStyle.paddingRight);
    return {
      buttonRight: button.getBoundingClientRect().right,
      cardContentRight,
    };
  });
  expect(
    Math.abs(alignment.buttonRight - alignment.cardContentRight),
    `${label} footer button right edge was ${alignment.buttonRight}px, card content right edge was ${alignment.cardContentRight}px`,
  ).toBeLessThanOrEqual(1);
}

async function collectCategoryAlignmentMeasurements(page: Page, viewportWidth: number) {
  const measurements: Array<{ label: string } & SettingsAlignmentMetrics> = [];
  const firstGroupLocator = page.locator(settingsContentViewportSelector).locator(settingsFirstGroupSelector).first();
  for (const state of categoryAlignmentStates) {
    await state.open(page);
    await expect(page.locator(settingsContentTitleSelector)).toHaveText(state.title);
    await expect(firstGroupLocator, `${state.label} first group`).toBeVisible();
    await waitForContentSwap(page);
    if (state.label === "アカウント詳細") {
      await expectAccountDetailFooterAligned(page, state.label);
    }
    measurements.push({ label: state.label, ...(await readSettingsAlignmentMetrics(page)) });
  }

  const expectedInset = viewportWidth >= 640 ? 24 : 20;
  for (const measurement of measurements) {
    expect(
      measurement.pageScrollWidth,
      `${measurement.label} page horizontal overflow: ${measurement.pageScrollWidth}px > ${measurement.pageClientWidth}px`,
    ).toBe(measurement.pageClientWidth);
    expect(
      measurement.bodyScrollWidth,
      `${measurement.label} body horizontal overflow: ${measurement.bodyScrollWidth}px > ${measurement.bodyClientWidth}px`,
    ).toBeLessThanOrEqual(measurement.bodyClientWidth);
    expect(
      measurement.viewportScrollWidth,
      `${measurement.label} content horizontal overflow: ${measurement.viewportScrollWidth}px > ${measurement.viewportClientWidth}px`,
    ).toBeLessThanOrEqual(measurement.viewportClientWidth + 1);
    const headingInset = measurement.headingLeft - measurement.contentShellLeft - measurement.headerGutter;
    expect(
      Math.abs(headingInset - expectedInset),
      `${measurement.label} heading inset was ${headingInset}px, expected ${expectedInset}px`,
    ).toBeLessThanOrEqual(1);
    expect(measurement.firstGroupLeft, `${measurement.label} first group edge`).not.toBeNull();
    if (measurement.firstGroupLeft === null) continue;
    const firstGroupInset = measurement.firstGroupLeft - measurement.contentShellLeft - measurement.viewportGutter;
    expect(
      Math.abs(firstGroupInset - expectedInset),
      `${measurement.label} first group inset was ${firstGroupInset}px, expected ${expectedInset}px`,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(measurement.headingLeft - measurement.firstGroupLeft),
      `${measurement.label} heading and first group left edges were ${measurement.headingLeft}px and ${measurement.firstGroupLeft}px`,
    ).toBeLessThanOrEqual(1);
  }
  const headingLefts = measurements.map((measurement) => measurement.headingLeft);
  expect(Math.max(...headingLefts) - Math.min(...headingLefts)).toBeLessThanOrEqual(1);
}

test.describe("Storybook settings category alignment", () => {
  for (const viewport of categoryAlignmentViewports) {
    test(`keeps the page heading and first group on one left edge at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openStory(page, categoryAlignmentStoryId);
      await collectCategoryAlignmentMeasurements(page, viewport.width);

      const overflow = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(overflow.scrollWidth).toBe(overflow.clientWidth);
    });
  }

  for (const viewport of shortcutReachabilityViewports) {
    test(`keeps the final shortcut control reachable after scrolling at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openStory(page, categoryAlignmentStoryId);
      await selectNavCategory(page, "ショートカット");
      await expect(page.locator(settingsContentTitleSelector)).toHaveText("ショートカット");
      await waitForContentSwap(page);

      const viewportLocator = page.locator(settingsContentViewportSelector);
      const reachability = await viewportLocator.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        const viewportRect = element.getBoundingClientRect();
        const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>("button")).filter((button) => {
          const rect = button.getBoundingClientRect();
          const style = window.getComputedStyle(button);
          return (
            !button.disabled &&
            button.getAttribute("aria-hidden") !== "true" &&
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== "hidden"
          );
        });
        const lastButton = buttons.at(-1) ?? null;
        const buttonRect = lastButton?.getBoundingClientRect() ?? null;
        const hit = buttonRect
          ? document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2)
          : null;
        return {
          scrollTop: element.scrollTop,
          maxScrollTop: element.scrollHeight - element.clientHeight,
          hasButton: lastButton !== null && buttonRect !== null,
          insideViewport:
            lastButton !== null &&
            buttonRect !== null &&
            buttonRect.top >= viewportRect.top - 1 &&
            buttonRect.bottom <= viewportRect.bottom + 1 &&
            buttonRect.left >= viewportRect.left - 1 &&
            buttonRect.right <= viewportRect.right + 1,
          hitByPointer: lastButton !== null && hit !== null && (hit === lastButton || lastButton.contains(hit)),
        };
      });
      expect(reachability.scrollTop).toBeGreaterThanOrEqual(reachability.maxScrollTop - 1);
      expect(reachability.hasButton, "final shortcut control").toBe(true);
      expect(reachability.insideViewport, "final shortcut control is clipped by the scroll viewport").toBe(true);
      expect(reachability.hitByPointer, "final shortcut control is covered at its center").toBe(true);
    });
  }
});

type SectionGridMetrics = {
  containerWidth: number;
  twoColumns: boolean;
};

async function readSectionGridMetrics(page: Page): Promise<SectionGridMetrics> {
  return page.evaluate(
    ({ containerSelector, gridSelector, columnSelector }) => {
      const container = document.querySelector<HTMLElement>(containerSelector);
      const grid = document.querySelector<HTMLElement>(gridSelector);
      if (!container || !grid) {
        throw new Error("Settings section grid was not rendered");
      }
      const columns = Array.from(grid.querySelectorAll<HTMLElement>(columnSelector)).map((column) =>
        column.getBoundingClientRect(),
      );
      return {
        containerWidth: container.getBoundingClientRect().width,
        twoColumns: columns.length === 2 && Math.abs(columns[0].top - columns[1].top) <= 1,
      };
    },
    {
      containerSelector: settingsSectionGridContainerSelector,
      gridSelector: settingsSectionGridSelector,
      columnSelector: settingsSectionColumnSelector,
    },
  );
}

test.describe("Storybook settings section grid threshold", () => {
  test("switches the section grid from one to two columns when the container reaches 45rem", async ({ page }) => {
    const setWidthAndMeasure = async (width: number) => {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      return readSectionGridMetrics(page);
    };

    await page.setViewportSize({ width: 1024, height: 800 });
    await openStory(page, categoryAlignmentStoryId);
    await selectNavCategory(page, "一般");
    await expect(page.locator(settingsContentTitleSelector)).toHaveText("一般");
    await waitForContentSwap(page);

    let oneColumnViewportWidth = 1024;
    let twoColumnViewportWidth = 1280;
    expect((await setWidthAndMeasure(oneColumnViewportWidth)).twoColumns).toBe(false);
    expect((await setWidthAndMeasure(twoColumnViewportWidth)).twoColumns).toBe(true);

    while (oneColumnViewportWidth + 1 < twoColumnViewportWidth) {
      const mid = Math.floor((oneColumnViewportWidth + twoColumnViewportWidth) / 2);
      const metrics = await setWidthAndMeasure(mid);
      if (metrics.twoColumns) {
        twoColumnViewportWidth = mid;
      } else {
        oneColumnViewportWidth = mid;
      }
    }

    const oneColumn = await setWidthAndMeasure(oneColumnViewportWidth);
    const twoColumn = await setWidthAndMeasure(twoColumnViewportWidth);
    expect(
      oneColumn.twoColumns,
      `container width ${oneColumn.containerWidth}px at viewport ${oneColumnViewportWidth}px`,
    ).toBe(false);
    expect(
      twoColumn.twoColumns,
      `container width ${twoColumn.containerWidth}px at viewport ${twoColumnViewportWidth}px`,
    ).toBe(true);
    expect(oneColumn.containerWidth).toBeLessThan(720);
    expect(oneColumn.containerWidth).toBeGreaterThanOrEqual(717);
    expect(twoColumn.containerWidth).toBeGreaterThanOrEqual(720);
    expect(twoColumn.containerWidth).toBeLessThanOrEqual(723);
  });

  test("keeps heading alignment and avoids horizontal overflow when developer mode reveals sections", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 480 });
    await openStory(page, categoryAlignmentStoryId);
    await selectNavCategory(page, "開発");
    await expect(page.locator(settingsContentTitleSelector)).toHaveText("開発");
    await waitForContentSwap(page);

    const readState = async () => {
      const metrics = await readSettingsAlignmentMetrics(page);
      const sectionCount = await page.locator(settingsContentViewportSelector).locator("section").count();
      return { metrics, sectionCount };
    };

    const before = await readState();
    expect(before.sectionCount).toBe(1);
    await page.getByRole("switch", { name: "開発者モード" }).click();
    await expect
      .poll(async () => page.locator(settingsContentViewportSelector).locator("section").count())
      .toBeGreaterThan(1);
    await waitForContentSwap(page);
    const after = await readState();

    for (const [label, state] of [
      ["off", before],
      ["on", after],
    ] as const) {
      const { metrics } = state;
      const headingInset = metrics.headingLeft - metrics.contentShellLeft - metrics.headerGutter;
      expect(Math.abs(headingInset - 20), `${label} heading inset was ${headingInset}px`).toBeLessThanOrEqual(1);
      expect(metrics.firstGroupLeft, `${label} first group edge`).not.toBeNull();
      if (metrics.firstGroupLeft !== null) {
        const firstGroupInset = metrics.firstGroupLeft - metrics.contentShellLeft - metrics.viewportGutter;
        expect(
          Math.abs(firstGroupInset - 20),
          `${label} first group inset was ${firstGroupInset}px`,
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(metrics.headingLeft - metrics.firstGroupLeft)).toBeLessThanOrEqual(1);
      }
      expect(metrics.pageScrollWidth).toBe(metrics.pageClientWidth);
      expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.bodyClientWidth);
      expect(metrics.viewportScrollWidth).toBeLessThanOrEqual(metrics.viewportClientWidth + 1);
    }
  });
});

const longTitleWithActionFooterStoryId = "settings-shell-settingsmodalview--long-title-with-action-footer";

test.describe("Storybook settings long title on a short viewport", () => {
  test("keeps the full title readable, the body scrollable, and the footer action reachable at 390x480", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 480 });
    await openStory(page, longTitleWithActionFooterStoryId);
    await expect(page.locator(settingsContentTitleSelector)).toHaveText("長いアカウント表示名".repeat(10));

    let reachedHeaderByTab = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await page.keyboard.press("Tab");
      reachedHeaderByTab = await page.evaluate(
        () => document.activeElement?.getAttribute("data-testid") === "settings-content-header",
      );
      if (reachedHeaderByTab) break;
    }
    expect(reachedHeaderByTab).toBe(true);

    for (let attempt = 0; attempt < 40; attempt += 1) {
      const scrollState = await page.evaluate(() => {
        const header = document.querySelector<HTMLElement>('[data-testid="settings-content-header"]');
        if (!header) {
          throw new Error("Settings header was not rendered");
        }
        return { scrollTop: header.scrollTop, maxScrollTop: header.scrollHeight - header.clientHeight };
      });
      if (scrollState.scrollTop >= scrollState.maxScrollTop - 1) break;
      await page.keyboard.press("ArrowDown");
      await expect
        .poll(
          () =>
            page.evaluate(
              () => document.querySelector<HTMLElement>('[data-testid="settings-content-header"]')?.scrollTop ?? 0,
            ),
          { timeout: 2000 },
        )
        .toBeGreaterThan(scrollState.scrollTop);
    }
    const keyboardScroll = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('[data-testid="settings-content-header"]');
      const title = document.querySelector<HTMLElement>('[data-testid="settings-content-title"]');
      if (!header || !title) {
        throw new Error("Settings header or title was not rendered");
      }
      const headerRect = header.getBoundingClientRect();
      const titleRect = title.getBoundingClientRect();
      return {
        scrollTop: header.scrollTop,
        maxScrollTop: header.scrollHeight - header.clientHeight,
        titleBottomVisible: titleRect.bottom <= headerRect.bottom + 1,
      };
    });
    expect(keyboardScroll.scrollTop).toBeGreaterThan(0);
    expect(keyboardScroll.scrollTop).toBeGreaterThanOrEqual(keyboardScroll.maxScrollTop - 1);
    expect(keyboardScroll.titleBottomVisible).toBe(true);

    const metrics = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('[data-testid="settings-content-header"]');
      const title = document.querySelector<HTMLElement>('[data-testid="settings-content-title"]');
      const viewport = document.querySelector<HTMLElement>(
        '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]',
      );
      const footerButton = document.querySelector<HTMLElement>('[data-testid="account-action-bar"] button');
      const card = document.querySelector<HTMLElement>('[data-testid="account-detail-layout"] section');
      if (!header || !title || !viewport || !footerButton || !card) {
        throw new Error("Settings header, title, scroll viewport, footer action, or content card was not rendered");
      }

      header.scrollTop = 0;
      const headerRect = header.getBoundingClientRect();
      const titleStartRect = title.getBoundingClientRect();
      header.scrollTop = header.scrollHeight;
      const titleEndRect = title.getBoundingClientRect();

      viewport.scrollTop = viewport.scrollHeight;
      const footerRect = footerButton.getBoundingClientRect();
      const hit = document.elementFromPoint(
        footerRect.left + footerRect.width / 2,
        footerRect.top + footerRect.height / 2,
      );
      const cardStyle = window.getComputedStyle(card);
      const cardContentRight =
        card.getBoundingClientRect().right -
        Number.parseFloat(cardStyle.borderRightWidth) -
        Number.parseFloat(cardStyle.paddingRight);

      return {
        titleText: title.textContent,
        titleTopVisibleAtStart: titleStartRect.top >= headerRect.top - 1,
        titleBottomVisibleAtEnd: titleEndRect.bottom <= headerRect.bottom + 1,
        headerClientHeight: header.clientHeight,
        headerScrollHeight: header.scrollHeight,
        viewportClientHeight: viewport.clientHeight,
        viewportScrollHeight: viewport.scrollHeight,
        viewportScrollTop: viewport.scrollTop,
        viewportMaxScrollTop: viewport.scrollHeight - viewport.clientHeight,
        footerButtonInsideWindow:
          footerRect.width > 0 &&
          footerRect.height > 0 &&
          footerRect.top >= 0 &&
          footerRect.bottom <= window.innerHeight + 1,
        footerButtonHitByPointer: hit !== null && (hit === footerButton || footerButton.contains(hit)),
        footerButtonRight: footerRect.right,
        cardContentRight,
      };
    });

    expect(metrics.titleText).toBe("長いアカウント表示名".repeat(10));
    expect(metrics.headerClientHeight).toBeLessThanOrEqual(128);
    expect(metrics.headerScrollHeight).toBeGreaterThan(metrics.headerClientHeight);
    expect(metrics.titleTopVisibleAtStart).toBe(true);
    expect(metrics.titleBottomVisibleAtEnd).toBe(true);
    expect(metrics.viewportClientHeight).toBeGreaterThan(0);
    expect(metrics.viewportScrollHeight).toBeGreaterThan(metrics.viewportClientHeight);
    expect(metrics.viewportScrollTop).toBeGreaterThanOrEqual(metrics.viewportMaxScrollTop - 1);
    expect(metrics.footerButtonInsideWindow).toBe(true);
    expect(metrics.footerButtonHitByPointer).toBe(true);
    expect(Math.abs(metrics.footerButtonRight - metrics.cardContentRight)).toBeLessThanOrEqual(1);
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
