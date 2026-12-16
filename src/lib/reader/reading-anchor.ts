import { applyReaderContentPrivacyPolicy, normalizeArticleBodyHtml } from "@/lib/content/html";
import type { ReadingPosition } from "@/schemas/reading-position";

type Anchor = ReadingPosition["anchor"];
const articleRoot = '[data-reader-scroll-anchor="article-content"]';
const blocks = "p,h1,h2,h3,h4,h5,h6,pre,li,figure,blockquote,table";

function fingerprint(block: Element) {
  const value = block.textContent?.trim() ?? "";
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

function resolveBlock(root: Element, anchor: Anchor) {
  if (anchor.block === -1) return fingerprint(root) === anchor.fingerprint ? root : null;
  const candidates = root.querySelectorAll(blocks);
  const preferred = candidates[anchor.block];
  if (preferred && fingerprint(preferred) === anchor.fingerprint) return preferred;
  const matches = Array.from(candidates).filter((candidate) => fingerprint(candidate) === anchor.fingerprint);
  return matches.length === 1 ? matches[0] : null;
}

export function hasReadingAnchor(html: string, feedName: string, anchor: Anchor) {
  if (typeof DOMParser === "undefined") return false;
  const body = applyReaderContentPrivacyPolicy(normalizeArticleBodyHtml(html, feedName), true);
  const doc = new DOMParser().parseFromString(body, "text/html");
  return Boolean(body && resolveBlock(doc.body, anchor));
}

export function captureReadingAnchor(viewport: HTMLElement): Anchor | null {
  const root = viewport.querySelector(articleRoot);
  if (!root) return null;
  const { top, left, width } = viewport.getBoundingClientRect();
  const candidates = root.querySelectorAll(blocks);
  const hit = viewport.ownerDocument.elementFromPoint?.(left + width / 2, top + 1)?.closest(blocks);
  let block = hit && root.contains(hit) ? Array.prototype.indexOf.call(candidates, hit) : -1;
  for (let index = 0; block === -1 && index < candidates.length; index++) {
    const rect = candidates[index].getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > top) {
      block = index;
      break;
    }
  }
  const target = candidates[block] ?? root;
  const rect = target.getBoundingClientRect();
  if (rect.height <= 0) return null;
  return {
    block,
    fingerprint: fingerprint(target),
    fraction: Math.min(1, Math.max(0, (top - rect.top) / rect.height)),
    gap: Math.max(0, rect.top - top),
  };
}

export function restoreReadingAnchor(viewport: HTMLElement, anchor: Anchor) {
  const root = viewport.querySelector(articleRoot);
  if (!root) return;
  const block = resolveBlock(root, anchor);
  if (!block) return;
  let active = true;
  const align = () => {
    if (!active || !viewport.contains(block)) return;
    const rect = block.getBoundingClientRect();
    const delta = rect.top - viewport.getBoundingClientRect().top + rect.height * anchor.fraction - anchor.gap;
    if (Math.abs(delta) >= 0.5) viewport.scrollTop = Math.max(0, viewport.scrollTop + delta);
  };
  align();
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(align);
  observer?.observe(viewport);
  observer?.observe(viewport.querySelector("article") ?? root);
  viewport.addEventListener("load", align, true);
  viewport.ownerDocument.fonts?.addEventListener("loadingdone", align);
  return () => {
    active = false;
    observer?.disconnect();
    viewport.removeEventListener("load", align, true);
    viewport.ownerDocument.fonts?.removeEventListener("loadingdone", align);
  };
}
