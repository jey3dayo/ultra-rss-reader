import { useMemo, useSyncExternalStore } from "react";
import { MAX_STORED_FEED_TAG_COLORS_LENGTH, STORAGE_KEYS } from "@/constants/storage";
import { parseJsonWithSchemaOrNull } from "@/schemas/parse";
import { StoredFeedTagColorsSchema } from "@/schemas/storage";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEYS.feedTagColors) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

function readColors() {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage.getItem(STORAGE_KEYS.feedTagColors);
  } catch {
    return undefined;
  }
}

function parseColors(raw: string | null | undefined) {
  if (!raw || raw.length > MAX_STORED_FEED_TAG_COLORS_LENGTH) return [];
  return parseJsonWithSchemaOrNull(raw, StoredFeedTagColorsSchema) ?? [];
}

export function useFeedTagColors(accountId: string) {
  const raw = useSyncExternalStore(subscribe, readColors, () => null);
  return useMemo(() => {
    const colors = new Map<string, string>();
    for (const [account, tagId, color] of parseColors(raw)) {
      if (account === accountId) colors.set(tagId, color);
    }
    return colors;
  }, [raw, accountId]);
}

export function saveFeedTagColor(accountId: string, tagId: string, color: string | null): boolean {
  return updateColors(accountId, { tagId, color });
}

export function forgetFeedTagColors(accountId: string) {
  updateColors(accountId, null);
}

function updateColors(accountId: string, edit: { tagId: string; color: string | null } | null): boolean {
  const raw = readColors();
  if (raw === undefined || (raw && raw.length > MAX_STORED_FEED_TAG_COLORS_LENGTH)) return false;
  const previous = parseColors(raw);
  const entries = previous.filter(([account, id]) => account !== accountId || (edit && id !== edit.tagId));
  if (edit?.color) entries.push([accountId, edit.tagId, edit.color]);
  else if (entries.length === previous.length) return true;

  const next = JSON.stringify(entries);
  if (next.length > MAX_STORED_FEED_TAG_COLORS_LENGTH) return false;
  try {
    if (entries.length === 0) window.localStorage.removeItem(STORAGE_KEYS.feedTagColors);
    else window.localStorage.setItem(STORAGE_KEYS.feedTagColors, next);
  } catch {
    return false;
  }
  for (const notify of listeners) notify();
  return true;
}
