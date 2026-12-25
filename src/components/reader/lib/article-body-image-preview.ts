import { resolveReaderContentImageCandidateUrl } from "@/lib/content/html";
import { readMatchMedia } from "@/lib/runtime/match-media-listener";

export const ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR = 'img[data-reader-image-preview-trigger="true"]';

const SUPPORTED_IMAGE_SOURCE_TYPES = new Set([
  "image/apng",
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/svg+xml",
  "image/webp",
]);
export const ARTICLE_BODY_IMAGE_PREVIEW_VIEWPORT_SELECTOR = '[data-slot="scroll-area-viewport"]';

const ARTICLE_IMAGE_PREVIEW_HORIZONTAL_MARGIN_PX = 48;
const ARTICLE_IMAGE_PREVIEW_VERTICAL_MARGIN_PX = 128;
const ARTICLE_IMAGE_PREVIEW_MAX_TILT_DEG = 1.5;

export type ArticleImagePreviewRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type ArticleImagePreviewFit = {
  width: number;
  height: number;
};

export type ArticleImagePreviewTransform = {
  dx: number;
  dy: number;
  scale: number;
  rotate: number;
};

export function isArticleBodyImagePreviewLinkActivation(
  event: MouseEvent,
  anchor: HTMLAnchorElement,
  target: Element,
): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false;
  }

  const image =
    target instanceof HTMLImageElement
      ? target
      : target.closest<HTMLImageElement>(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR);
  if (image && anchor.contains(image) && image.matches(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR)) {
    return true;
  }

  return isArticleBodyImagePreviewOnlyLink(anchor);
}

export function isArticleBodyImagePreviewOnlyLink(anchor: HTMLAnchorElement): boolean {
  return (
    (anchor.textContent ?? "").trim() === "" &&
    anchor.querySelector(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR) !== null
  );
}

export function hasArticleBodyImagePreviewSource(image: HTMLImageElement): boolean {
  if (image.getAttribute("src")) {
    return true;
  }
  if (resolveReaderContentImageCandidateUrl(image.getAttribute("srcset")) !== null) {
    return true;
  }
  const picture = image.closest("picture");
  if (!picture) {
    return false;
  }
  return Array.from(picture.querySelectorAll<HTMLSourceElement>("source[srcset]")).some(
    (source) =>
      sourceMatchesEnvironment(source) && resolveReaderContentImageCandidateUrl(source.getAttribute("srcset")) !== null,
  );
}

function sourceMatchesEnvironment(source: HTMLSourceElement): boolean {
  const type = source.type.split(";")[0]?.trim().toLowerCase();
  if (type && !SUPPORTED_IMAGE_SOURCE_TYPES.has(type)) {
    return false;
  }
  if (!source.media) {
    return true;
  }
  const mediaQuery = readMatchMedia(source.media);
  return mediaQuery === null || mediaQuery.matches;
}

export function resolveArticleBodyImagePreviewSrc(image: HTMLImageElement): string {
  if (image.currentSrc) {
    return image.currentSrc;
  }

  const picture = image.closest("picture");
  if (picture) {
    for (const source of Array.from(picture.querySelectorAll<HTMLSourceElement>("source[srcset]"))) {
      if (!sourceMatchesEnvironment(source)) {
        continue;
      }
      const candidate = resolveReaderContentImageCandidateUrl(source.getAttribute("srcset"));
      if (candidate) {
        return candidate;
      }
    }
  }

  return resolveReaderContentImageCandidateUrl(image.getAttribute("srcset")) ?? image.getAttribute("src") ?? "";
}

export function fitArticleImagePreview(
  aspectRatio: number,
  viewportWidth: number,
  viewportHeight: number,
): ArticleImagePreviewFit {
  const maxWidth = Math.max(1, viewportWidth - ARTICLE_IMAGE_PREVIEW_HORIZONTAL_MARGIN_PX);
  const maxHeight = Math.max(1, viewportHeight - ARTICLE_IMAGE_PREVIEW_VERTICAL_MARGIN_PX);
  const safeAspectRatio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 16 / 9;
  const width = Math.min(maxWidth, maxHeight * safeAspectRatio);
  return { width, height: width / safeAspectRatio };
}

export function computeArticleImagePreviewTransform(params: {
  sourceRect: ArticleImagePreviewRect;
  fit: ArticleImagePreviewFit;
  viewportWidth: number;
  viewportHeight: number;
}): ArticleImagePreviewTransform {
  const { sourceRect, fit, viewportWidth, viewportHeight } = params;
  const finalCenterX = viewportWidth / 2;
  const finalCenterY = viewportHeight / 2;
  const sourceCenterX = sourceRect.left + sourceRect.width / 2;
  const sourceCenterY = sourceRect.top + sourceRect.height / 2;
  const dx = sourceCenterX - finalCenterX;
  const dy = sourceCenterY - finalCenterY;
  const scaleX = sourceRect.width > 0 && fit.width > 0 ? sourceRect.width / fit.width : null;
  const scaleY = sourceRect.height > 0 && fit.height > 0 ? sourceRect.height / fit.height : null;
  const scale = scaleX !== null && scaleY !== null ? (scaleX + scaleY) / 2 : (scaleX ?? scaleY ?? 1);
  const rawTilt =
    (viewportWidth > 0 ? (dx / viewportWidth) * (ARTICLE_IMAGE_PREVIEW_MAX_TILT_DEG * 2) : 0) +
    (viewportHeight > 0 ? (dy / viewportHeight) * ARTICLE_IMAGE_PREVIEW_MAX_TILT_DEG : 0);
  const rotate = Math.max(-ARTICLE_IMAGE_PREVIEW_MAX_TILT_DEG, Math.min(ARTICLE_IMAGE_PREVIEW_MAX_TILT_DEG, rawTilt));
  return { dx, dy, scale, rotate };
}
