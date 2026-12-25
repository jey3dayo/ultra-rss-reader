import { useSyncExternalStore } from "react";
import { subscribeMatchMediaChange } from "@/lib/runtime/match-media-listener";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

function subscribeReducedMotionChange(onStoreChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  return subscribeMatchMediaChange(window.matchMedia(REDUCED_MOTION_QUERY), onStoreChange);
}

export function useReducedMotionPreference() {
  return useSyncExternalStore(subscribeReducedMotionChange, prefersReducedMotion, () => false);
}
