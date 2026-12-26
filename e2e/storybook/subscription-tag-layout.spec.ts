import { expect, type Page, test } from "@playwright/test";
import {
  expectedGoogleFaviconHttp404UrlMatchers,
  expectNoRuntimeErrors,
  expectNoStorybookRuntimeErrorDom,
  installRuntimeErrorGuard,
} from "../helpers/runtime-error-guard";
import { getStorybookIframeUrl } from "./storybook-index-payload";

const storyId = "subscriptions-list-subscriptiontaglayoutcomparison--light-wide";
const adaptivePanelSelector = '[data-testid="tag-layout-panel-adaptive"]';

type Rect = { left: number; right: number; top: number; bottom: number; width: number; height: number };

type RowMetrics = {
  button: Rect;
  buttonScrollWidth: number;
  buttonClientWidth: number;
  title: Rect;
  titleLabel: { rect: Rect; clientWidth: number; scrollWidth: number; textOverflow: string };
  tags: Rect;
  latest: Rect;
  unread: Rect;
  statusChips: { rect: Rect; label: Rect; labelClientWidth: number; text: string }[];
  chips: {
    rect: Rect;
    label: Rect;
    labelClientWidth: number;
    labelScrollWidth: number;
    labelTextOverflow: string;
    text: string;
  }[];
  more: { rect: Rect; scrollWidth: number; clientWidth: number; text: string } | null;
};

type UntaggedRowMetrics = {
  button: Rect;
  buttonScrollWidth: number;
  buttonClientWidth: number;
  title: Rect;
  latest: Rect;
  unread: Rect;
  placeholder: Rect | null;
};

test.use({ locale: "ja-JP" });

async function openStory(page: Page) {
  const runtimeErrors = installRuntimeErrorGuard(page, {
    allowedHttp404UrlMatchers: expectedGoogleFaviconHttp404UrlMatchers,
  });

  try {
    await expect(async () => {
      runtimeErrors.clear();
      await page.goto(getStorybookIframeUrl(storyId), { waitUntil: "domcontentloaded", timeout: 15000 });
      await expect(page.locator("#storybook-root [data-testid='subscription-tag-layout-comparison']")).toBeVisible({
        timeout: 15000,
      });
    }).toPass({ timeout: 120000, intervals: [1000, 2000, 5000] });

    await expectNoStorybookRuntimeErrorDom(page);
    expectNoRuntimeErrors(page);
  } finally {
    runtimeErrors.dispose();
  }
}

async function setAdaptiveListWidth(page: Page, width: string) {
  await page.getByTestId("tag-layout-list-adaptive").evaluate((element, nextWidth) => {
    if (!(element instanceof HTMLElement)) throw new Error("Expected the adaptive list element to be an HTMLElement");
    element.style.width = nextWidth;
  }, width);
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  });
}

function adaptiveRow(page: Page, feedId: string) {
  return page.locator(`${adaptivePanelSelector} button[data-feed-id="${feedId}"]`);
}

async function measureRow(page: Page, feedId: string): Promise<RowMetrics> {
  return adaptiveRow(page, feedId).evaluate((button) => {
    const requireRect = (element: Element | null, name: string): Rect => {
      if (!element) throw new Error(`Missing ${name}`);
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    };
    const tagsElement = button.querySelector('[data-testid="subscription-row-tags"]');
    const chips = [...button.querySelectorAll('[data-testid="subscription-row-tags"] .group\\/tag-chip')].map(
      (chip) => {
        const label = chip.querySelector(".truncate");
        if (!(label instanceof HTMLElement)) throw new Error("Missing chip label");
        return {
          rect: requireRect(chip, "chip"),
          label: requireRect(label, "chip label"),
          labelClientWidth: label.clientWidth,
          labelScrollWidth: label.scrollWidth,
          labelTextOverflow: getComputedStyle(label).textOverflow,
          text: label.textContent ?? "",
        };
      },
    );
    const moreElement = button.querySelector('[data-testid="subscription-row-tags-more"]');
    const more =
      moreElement instanceof HTMLElement
        ? {
            rect: requireRect(moreElement, "more"),
            scrollWidth: moreElement.scrollWidth,
            clientWidth: moreElement.clientWidth,
            text: moreElement.textContent ?? "",
          }
        : null;
    const titleLabelElement = button.querySelector('[data-testid="subscription-row-title-label"]');
    if (!(titleLabelElement instanceof HTMLElement)) throw new Error("Missing title label");
    return {
      button: requireRect(button, "button"),
      buttonScrollWidth: button.scrollWidth,
      buttonClientWidth: button.clientWidth,
      title: requireRect(button.querySelector('[data-testid="subscription-row-title"]'), "title"),
      titleLabel: {
        rect: requireRect(titleLabelElement, "title label"),
        clientWidth: titleLabelElement.clientWidth,
        scrollWidth: titleLabelElement.scrollWidth,
        textOverflow: getComputedStyle(titleLabelElement).textOverflow,
      },
      tags: requireRect(tagsElement, "tags"),
      latest: requireRect(button.querySelector('[data-testid="subscription-row-latest"]'), "latest"),
      unread: requireRect(button.querySelector('[data-testid="subscription-row-unread"]'), "unread"),
      statusChips: [...button.querySelectorAll("[data-label-chip]")].map((chip) => {
        const label = chip.querySelector(".truncate");
        if (!(label instanceof HTMLElement)) throw new Error("Missing status chip label");
        return {
          rect: requireRect(chip, "status chip"),
          label: requireRect(label, "status chip label"),
          labelClientWidth: label.clientWidth,
          text: label.textContent ?? "",
        };
      }),
      chips,
      more,
    };
  });
}

async function measureUntaggedRow(page: Page, feedId: string): Promise<UntaggedRowMetrics> {
  return adaptiveRow(page, feedId).evaluate((button) => {
    const requireRect = (element: Element | null, name: string): Rect => {
      if (!element) throw new Error(`Missing ${name}`);
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    };
    return {
      button: requireRect(button, "button"),
      buttonScrollWidth: button.scrollWidth,
      buttonClientWidth: button.clientWidth,
      title: requireRect(button.querySelector('[data-testid="subscription-row-title"]'), "title"),
      latest: requireRect(button.querySelector('[data-testid="subscription-row-latest"]'), "latest"),
      unread: requireRect(button.querySelector('[data-testid="subscription-row-unread"]'), "unread"),
      placeholder: requireRect(
        button.querySelector('[data-testid="subscription-row-tags-placeholder"]'),
        "placeholder",
      ),
    };
  });
}

function expectTagsWithinCell(metrics: RowMetrics) {
  for (const chip of metrics.chips) {
    expect(chip.rect.left, `${chip.text} chip starts inside the tags cell`).toBeGreaterThanOrEqual(
      metrics.tags.left - 0.5,
    );
    expect(chip.rect.right, `${chip.text} chip ends inside the tags cell`).toBeLessThanOrEqual(
      metrics.tags.right + 0.5,
    );
    expect(chip.labelClientWidth, `${chip.text} label has visible width`).toBeGreaterThan(0);
    expect(chip.label.right, `${chip.text} label is clipped inside its chip`).toBeLessThanOrEqual(
      chip.rect.right + 0.5,
    );
    expect(chip.labelTextOverflow, `${chip.text} label truncates with ellipsis`).toBe("ellipsis");
  }
  if (metrics.more) {
    expect(metrics.more.rect.left, "+N starts inside the tags cell").toBeGreaterThanOrEqual(metrics.tags.left - 0.5);
    expect(metrics.more.rect.right, "+N ends inside the tags cell").toBeLessThanOrEqual(metrics.tags.right + 0.5);
    expect(metrics.more.rect.top, "+N stays inside the tags cell").toBeGreaterThanOrEqual(metrics.tags.top - 0.5);
    expect(metrics.more.rect.bottom, "+N stays inside the tags cell").toBeLessThanOrEqual(metrics.tags.bottom + 0.5);
    expect(metrics.more.scrollWidth, "+N text is not clipped").toBeLessThanOrEqual(metrics.more.clientWidth + 1);
  }
}

function expectWideLayout(metrics: RowMetrics) {
  expect(metrics.tags.left, "tags column starts after the title column").toBeGreaterThanOrEqual(
    metrics.title.right - 0.5,
  );
  expect(metrics.tags.right, "tags column ends before the latest column").toBeLessThanOrEqual(
    metrics.latest.left + 0.5,
  );
  expect(metrics.latest.right, "latest column ends before unread").toBeLessThanOrEqual(metrics.unread.left + 0.5);
  expect(metrics.tags.top, "tags share the title row").toBeLessThan(metrics.title.bottom);
  expect(metrics.tags.bottom, "tags share the title row").toBeGreaterThan(metrics.title.top);
  for (const statusChip of metrics.statusChips) {
    expect(statusChip.rect.right, "status chip stays inside the title column").toBeLessThanOrEqual(
      metrics.title.right + 0.5,
    );
  }
  expect(metrics.buttonScrollWidth, "row content does not overflow").toBeLessThanOrEqual(metrics.buttonClientWidth + 1);
  expectTagsWithinCell(metrics);
}

function expectNarrowLayout(metrics: RowMetrics) {
  expect(metrics.tags.top, "tags sit below the title").toBeGreaterThanOrEqual(metrics.title.bottom - 1);
  expect(Math.abs(metrics.tags.left - metrics.title.left), "tags align with the title start").toBeLessThanOrEqual(1);
  expect(metrics.tags.right, "tags end before the meta group").toBeLessThanOrEqual(metrics.latest.left + 0.5);
  expect(metrics.latest.top, "meta shares the tag row").toBeLessThan(metrics.tags.bottom + 1);
  expect(metrics.unread.left, "unread stays right of latest").toBeGreaterThanOrEqual(metrics.latest.right - 0.5);
  expect(metrics.buttonScrollWidth, "row content does not overflow").toBeLessThanOrEqual(metrics.buttonClientWidth + 1);
  expectTagsWithinCell(metrics);
}

test.describe("Subscription tag layout comparison", () => {
  test("renders the production wide tag column at and above the 40rem boundary without overlap or clipping", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openStory(page);

    for (const width of ["40rem", "54rem"] as const) {
      await setAdaptiveListWidth(page, width);

      const fourTags = await measureRow(page, "feed-long-title");
      expectWideLayout(fourTags);
      expect(fourTags.chips.map(({ text }) => text)).toEqual(["@huge", "テクノロジー"]);
      expect(fourTags.more?.text).toBe("+2");
      const hugeChip = fourTags.chips.find(({ text }) => text === "@huge");
      const technologyChip = fourTags.chips.find(({ text }) => text === "テクノロジー");
      expect(hugeChip, "@huge tag chip is rendered").toBeDefined();
      expect(technologyChip, "テクノロジー tag chip is rendered").toBeDefined();
      // Content-driven chips keep the shorter name narrower instead of splitting the track equally.
      expect(hugeChip?.rect.width, "@huge chip stays narrower than テクノロジー chip").toBeLessThan(
        technologyChip?.rect.width ?? Number.NEGATIVE_INFINITY,
      );

      const longTag = await measureRow(page, "feed-zenn");
      expectWideLayout(longTag);
      expect(longTag.statusChips).toHaveLength(1);
      const longChip = longTag.chips.find(({ text }) => text.startsWith("LongUnbroken"));
      expect(longChip, "long tag chip is rendered").toBeDefined();
      expect(longChip?.labelScrollWidth, "long tag name is truncated with ellipsis").toBeGreaterThan(
        longChip?.labelClientWidth ?? Number.POSITIVE_INFINITY,
      );
      const shortChip = longTag.chips.find(({ text }) => text === "開発");
      expect(shortChip, "short tag chip is rendered").toBeDefined();
      expect(shortChip?.labelClientWidth, "short tag label keeps readable width").toBeGreaterThanOrEqual(20);
      expect(shortChip?.labelScrollWidth, "short tag label is not truncated").toBeLessThanOrEqual(
        (shortChip?.labelClientWidth ?? 0) + 1,
      );

      const singleTag = await measureRow(page, "feed-automaton");
      expectWideLayout(singleTag);
      expect(singleTag.more).toBeNull();

      const untagged = await measureUntaggedRow(page, "feed-no-tags-long");
      await expect(
        adaptiveRow(page, "feed-no-tags-long").getByTestId("subscription-row-tags-placeholder"),
      ).toBeVisible();
      expect(untagged.placeholder, "untagged wide row keeps the tag placeholder").not.toBeNull();
      expect(untagged.placeholder?.left, "placeholder reserves the tag track start").toBeCloseTo(fourTags.tags.left, 0);
      expect(untagged.placeholder?.right, "placeholder reserves the tag track end").toBeCloseTo(fourTags.tags.right, 0);
      expect(untagged.placeholder?.width, "placeholder reserves a non-empty tag track").toBeGreaterThan(0);
      expect(untagged.placeholder?.height, "placeholder keeps the tag row height").toBeGreaterThan(0);
      expect(untagged.latest.top, "untagged meta stays on the title row").toBeLessThan(untagged.title.bottom);
      expect(untagged.latest.top, "untagged meta stays on the title row").toBeGreaterThan(untagged.title.top);
      expect(untagged.latest.left, "untagged row shares the latest column").toBeCloseTo(fourTags.latest.left, 0);
      expect(untagged.unread.left, "untagged row shares the unread column").toBeCloseTo(fourTags.unread.left, 0);
      expect(untagged.title.right, "untagged title stays inside its column").toBeLessThanOrEqual(
        untagged.latest.left + 0.5,
      );
      expect(untagged.buttonScrollWidth).toBeLessThanOrEqual(untagged.buttonClientWidth + 1);
    }
  });

  test("moves tags below the title below the boundary and at the 480px detail pane width", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openStory(page);

    for (const width of ["39.5rem", "30rem", "20rem"] as const) {
      await setAdaptiveListWidth(page, width);

      const fourTags = await measureRow(page, "feed-long-title");
      expectNarrowLayout(fourTags);
      expect(fourTags.chips.map(({ text }) => text)).toEqual(["@huge", "テクノロジー"]);
      expect(fourTags.more?.text).toBe("+2");

      const longTag = await measureRow(page, "feed-zenn");
      expectNarrowLayout(longTag);
      expect(longTag.chips.map(({ text }) => text)).toEqual([
        "LongUnbrokenSubscriptionTagNameForNarrowLayoutCheck",
        "開発",
      ]);

      const untagged = await measureUntaggedRow(page, "feed-no-tags-long");
      await expect(
        adaptiveRow(page, "feed-no-tags-long").getByTestId("subscription-row-tags-placeholder"),
      ).toBeHidden();
      expect(untagged.latest.top, "untagged meta sits below the title").toBeGreaterThanOrEqual(
        untagged.title.bottom - 1,
      );
      expect(untagged.buttonScrollWidth).toBeLessThanOrEqual(untagged.buttonClientWidth + 1);
    }
  });

  test("keeps each tag name once in the accessible name and preserves row selection and menu", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openStory(page);
    await setAdaptiveListWidth(page, "40rem");

    const row = adaptiveRow(page, "feed-long-title");
    await expect(row).toHaveAccessibleName(/^長い購読名.*フィードタグ: @huge, テクノロジー, デザイン, あとで読む/);
    await expect(row).not.toHaveAccessibleName(/\+2/);
    await expect(row).not.toHaveAccessibleName(/残り2件|2 more/);
    await expect(row).not.toHaveAccessibleName(/@huge.*@huge/);
    await expect(row).not.toHaveAccessibleName(/テクノロジー.*テクノロジー/);
    await expect(row).not.toHaveAccessibleName(/デザイン.*デザイン/);
    await expect(row).not.toHaveAccessibleName(/あとで読む.*あとで読む/);

    const nextRow = adaptiveRow(page, "feed-nhk");
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await expect(nextRow).toHaveAttribute("aria-pressed", "false");
    await nextRow.click();
    await expect(nextRow).toHaveAttribute("aria-pressed", "true");
    await expect(row).toHaveAttribute("aria-pressed", "false");
    await nextRow.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "フィードタグを編集…" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "フィードタグを編集…" })).toBeHidden();
  });

  test.describe("English status labels at the boundary", () => {
    test.use({ locale: "en-US" });

    test("keeps a long title visible and the wide row single-line with two status chips", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openStory(page);
      await setAdaptiveListWidth(page, "40rem");

      const keptRow = await measureRow(page, "feed-kept-long");
      const baseline = await measureRow(page, "feed-automaton");
      expectWideLayout(keptRow);
      expect(keptRow.statusChips.map(({ text }) => text)).toEqual(["Long-term inactive", "Excluded from review"]);
      for (const statusChip of keptRow.statusChips) {
        expect(statusChip.labelClientWidth, `${statusChip.text} label stays visible`).toBeGreaterThan(0);
        expect(statusChip.label.left, `${statusChip.text} label stays inside its chip`).toBeGreaterThanOrEqual(
          statusChip.rect.left - 0.5,
        );
        expect(statusChip.label.right, `${statusChip.text} label stays inside its chip`).toBeLessThanOrEqual(
          statusChip.rect.right + 0.5,
        );
        expect(statusChip.rect.left, `${statusChip.text} stays inside the title column`).toBeGreaterThanOrEqual(
          keptRow.title.left - 0.5,
        );
      }

      expect(keptRow.titleLabel.clientWidth, "long title keeps a visible width").toBeGreaterThanOrEqual(48);
      expect(keptRow.titleLabel.textOverflow).toBe("ellipsis");
      expect(keptRow.titleLabel.rect.right, "title label ends before the status chips").toBeLessThanOrEqual(
        keptRow.statusChips[0].rect.left + 0.5,
      );
      expect(keptRow.title.height, "title cell stays single-line").toBeLessThanOrEqual(baseline.title.height + 2);
      expect(keptRow.button.height, "wide row height stays stable").toBeLessThanOrEqual(baseline.button.height + 2);
      const statusTop = Math.min(...keptRow.statusChips.map(({ rect }) => rect.top));
      const statusBottom = Math.max(...keptRow.statusChips.map(({ rect }) => rect.bottom));
      expect(statusBottom - statusTop, "status chips share one line").toBeLessThanOrEqual(24);
    });
  });
});
