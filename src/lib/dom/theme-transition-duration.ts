const THEME_DURATION_TOKEN = "--motion-duration-theme";

export function getThemeTransitionDurationMs(root: HTMLElement): number {
  if (typeof getComputedStyle !== "function") {
    return 0;
  }

  const duration = getComputedStyle(root).getPropertyValue(THEME_DURATION_TOKEN).trim();
  const match = /^(\d+(?:\.\d+)?)(ms|s)$/u.exec(duration);
  if (match === null) {
    return 0;
  }

  const value = Number(match[1]);
  return Number.isFinite(value) ? value * (match[2] === "s" ? 1000 : 1) : 0;
}
