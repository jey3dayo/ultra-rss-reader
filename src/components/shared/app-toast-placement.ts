export const APP_TOAST_PLACEMENTS = {
  bottomRight: "bottom-right",
  browserRail: "browser-rail",
} as const;

export type AppToastPlacement = (typeof APP_TOAST_PLACEMENTS)[keyof typeof APP_TOAST_PLACEMENTS];

export const APP_TOAST_BROWSER_RAIL_POSITION_CLASS_NAME = "fixed top-1 right-32";
