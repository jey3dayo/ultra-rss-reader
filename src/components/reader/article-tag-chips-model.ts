import { normalizeTagColorForView } from "@/api/schemas/commands";
import type { TagViewItem } from "@/lib/tags.types";

export function resolveLegacyArticleTags(
  assignedTags: readonly TagViewItem[] | undefined,
  knownTags: readonly TagViewItem[] | undefined,
): TagViewItem[] {
  const knownIds = knownTags ? new Set(knownTags.map((tag) => tag.id)) : null;
  const activeTags = new Map<string, TagViewItem>();
  for (const tag of assignedTags ?? []) {
    if (!tag.id || activeTags.has(tag.id) || (knownIds && !knownIds.has(tag.id))) {
      continue;
    }
    activeTags.set(tag.id, { ...tag, color: normalizeTagColorForView(tag.color) });
  }
  return [...activeTags.values()];
}
