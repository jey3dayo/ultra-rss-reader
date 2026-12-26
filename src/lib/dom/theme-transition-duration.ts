const THEME_DURATION_TOKEN = "--motion-duration-theme";
const THEME_WIPE_DURATION_TOKEN = "--motion-duration-theme-wipe";

function readDurationTokenMs(root: HTMLElement, token: string): number {
  if (typeof getComputedStyle !== "function") {
    return 0;
  }

  const duration = getComputedStyle(root).getPropertyValue(token).trim();
  const match = /^(\d+(?:\.\d+)?)(ms|s)$/u.exec(duration);
  if (match === null) {
    return 0;
  }

  const value = Number(match[1]);
  return Number.isFinite(value) ? value * (match[2] === "s" ? 1000 : 1) : 0;
}

export function getThemeTransitionDurationMs(root: HTMLElement): number {
  return readDurationTokenMs(root, THEME_DURATION_TOKEN);
}

export function getThemeWipeDurationMs(root: HTMLElement): number {
  return readDurationTokenMs(root, THEME_WIPE_DURATION_TOKEN);
}
