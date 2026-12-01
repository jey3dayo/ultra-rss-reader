import { expect, test } from "@playwright/test";
import { getStorybookIframeUrl } from "./storybook-index-payload";

const fullWindowScenarioIds = [
  "local-feed-failure",
  "manual-sync-failure",
  "decision",
  "progress",
  "coalesced",
  "short",
];
const paneScenarioIds = fullWindowScenarioIds.slice(0, 3).map((id) => `pane-${id}`);
// The article pane only shares the window with the sidebar and list from this width up (COMPACT_LAYOUT_BREAKPOINT_PX).
const threePaneMinWidth = 1100;

type Box = { left: number; right: number; top: number; bottom: number };

for (const viewport of [
  { width: 1440, height: 1100 },
  { width: 1280, height: 1100 },
  { width: 800, height: 1100 },
]) {
  test(`browser rail toasts stay inside the rail and clear its chrome at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(getStorybookIframeUrl("shared-feedback-apptoastview--browser-rail-scenarios"));
    await expect(page.getByTestId("rail-toast-short")).toBeVisible();
    await expect(page.getByTestId("rail-toast-pane-decision")).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));

    const failures: string[] = [];
    const scenarioIds =
      viewport.width >= threePaneMinWidth ? [...fullWindowScenarioIds, ...paneScenarioIds] : fullWindowScenarioIds;
    for (const id of scenarioIds) {
      const measured = await page.getByTestId(`rail-scenario-${id}`).evaluate((frame, scenarioId) => {
        const box = (element: Element | null): Box | null => {
          if (!element) return null;
          const { left, right, top, bottom } = element.getBoundingClientRect();
          return { left, right, top, bottom };
        };
        const toast = frame.querySelector(`[data-testid="rail-toast-${scenarioId}"]`);
        return {
          rail: box(frame.querySelector(`[data-testid="rail-scenario-${scenarioId}-rail"]`)),
          leading: box(frame.querySelector(`[data-testid="rail-scenario-${scenarioId}-leading"]`)),
          trailing: box(frame.querySelector(`[data-testid="rail-scenario-${scenarioId}-trailing"]`)),
          toast: box(toast),
          buttons: Array.from(toast?.querySelectorAll("button") ?? [], (button) => box(button)),
        };
      }, id);
      const { rail, leading, trailing, toast, buttons } = measured;
      if (!rail || !leading || !trailing || !toast) {
        failures.push(`${id}: missing measurable element`);
        continue;
      }
      if (toast.bottom > rail.bottom) failures.push(`${id}: toast bottom ${toast.bottom} > rail ${rail.bottom}`);
      if (toast.right > trailing.left) failures.push(`${id}: toast right ${toast.right} > trailing ${trailing.left}`);
      if (toast.left < leading.right) failures.push(`${id}: toast left ${toast.left} < leading ${leading.right}`);
      for (const [index, button] of buttons.entries()) {
        if (!button) continue;
        if (button.bottom > rail.bottom) failures.push(`${id}: button ${index} bottom ${button.bottom} > rail`);
        if (button.right > toast.right + 0.5) failures.push(`${id}: button ${index} overflows toast right edge`);
      }
    }

    await page.screenshot({ path: `test-results/storybook/toast-browser-rail-${viewport.width}.png`, fullPage: true });
    expect(failures).toEqual([]);
  });
}
