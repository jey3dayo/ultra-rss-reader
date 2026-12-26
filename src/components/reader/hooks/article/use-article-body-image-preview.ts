import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { readMatchMedia, subscribeMatchMediaChange } from "@/lib/runtime/match-media-listener";
import type { ArticleImagePreviewData } from "../../article-image-preview-dialog";
import {
  ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR,
  ARTICLE_BODY_IMAGE_PREVIEW_VIEWPORT_SELECTOR,
  cloneArticleBodyImagePreviewSource,
  hasArticleBodyImagePreviewSource,
  isArticleBodyImagePreviewOnlyLink,
  shouldArticleBodyImageOwnFocus,
} from "../../lib/article-body-image-preview";

type PreviewRestoreSnapshot = {
  source: HTMLElement;
  viewport: HTMLElement | null;
  scrollTop: number;
};

type AppliedImagePreviewAttributes = {
  image: HTMLImageElement;
  hadTabIndex: boolean;
  previousTabIndex: string | null;
  hadAriaLabel: boolean;
  previousAriaLabel: string | null;
  hadAriaHasPopup: boolean;
  previousAriaHasPopup: string | null;
};

type AppliedImagePreviewAnchorAttributes = {
  anchor: HTMLAnchorElement;
  hadAriaHasPopup: boolean;
  previousAriaHasPopup: string | null;
};

type UseArticleBodyImagePreviewParams = {
  contentRef: RefObject<HTMLDivElement | null>;
  htmlProp: { __html: string };
  onOpenImageLink?: (href: string) => void;
};

function isPreviewOpenModifierPressed(event: ReactMouseEvent<HTMLDivElement>): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

function resolvePreviewTriggerImage(target: Element): HTMLImageElement | null {
  if (target instanceof HTMLImageElement) {
    return target.matches(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR) ? target : null;
  }
  return target.closest<HTMLImageElement>(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR);
}

function handleDirectImagePreviewClick(
  event: ReactMouseEvent<HTMLDivElement>,
  image: HTMLImageElement,
  anchor: HTMLAnchorElement | null,
  contentRef: RefObject<HTMLDivElement | null>,
  openImagePreview: (image: HTMLImageElement) => void,
): void {
  if (!contentRef.current?.contains(image) || event.button !== 0) {
    return;
  }
  if (anchor && isPreviewOpenModifierPressed(event)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  openImagePreview(image);
}

function handleLinkedImagePreviewClick(
  event: ReactMouseEvent<HTMLDivElement>,
  anchor: HTMLAnchorElement | null,
  openImagePreview: (image: HTMLImageElement) => void,
): void {
  if (!anchor || !isArticleBodyImagePreviewOnlyLink(anchor)) {
    return;
  }
  if (event.button !== 0 || isPreviewOpenModifierPressed(event)) {
    return;
  }
  const linkedImage = anchor.querySelector<HTMLImageElement>(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR);
  if (!linkedImage) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  openImagePreview(linkedImage);
}

function restoreImage(record: AppliedImagePreviewAttributes): void {
  const { image } = record;
  image.removeAttribute("data-reader-image-preview-trigger");
  if (record.hadTabIndex) {
    image.setAttribute("tabindex", record.previousTabIndex ?? "");
  } else {
    image.removeAttribute("tabindex");
  }
  if (record.hadAriaLabel) {
    image.setAttribute("aria-label", record.previousAriaLabel ?? "");
  } else {
    image.removeAttribute("aria-label");
  }
  if (record.hadAriaHasPopup) {
    image.setAttribute("aria-haspopup", record.previousAriaHasPopup ?? "");
  } else {
    image.removeAttribute("aria-haspopup");
  }
}

function restoreAnchor(record: AppliedImagePreviewAnchorAttributes): void {
  if (record.hadAriaHasPopup) {
    record.anchor.setAttribute("aria-haspopup", record.previousAriaHasPopup ?? "");
  } else {
    record.anchor.removeAttribute("aria-haspopup");
  }
}

function createAppliedImageAttributes(image: HTMLImageElement): AppliedImagePreviewAttributes {
  return {
    image,
    hadTabIndex: image.hasAttribute("tabindex"),
    previousTabIndex: image.getAttribute("tabindex"),
    hadAriaLabel: image.hasAttribute("aria-label"),
    previousAriaLabel: image.getAttribute("aria-label"),
    hadAriaHasPopup: image.hasAttribute("aria-haspopup"),
    previousAriaHasPopup: image.getAttribute("aria-haspopup"),
  };
}

function createAppliedAnchorAttributes(anchor: HTMLAnchorElement): AppliedImagePreviewAnchorAttributes {
  return {
    anchor,
    hadAriaHasPopup: anchor.hasAttribute("aria-haspopup"),
    previousAriaHasPopup: anchor.getAttribute("aria-haspopup"),
  };
}

function applyImagePreviewTrigger(image: HTMLImageElement, anchor: HTMLAnchorElement | null, openLabel: string): void {
  image.setAttribute("data-reader-image-preview-trigger", "true");
  image.setAttribute("aria-haspopup", "dialog");
  if ((image.getAttribute("alt") ?? "") === "") {
    image.setAttribute("aria-label", openLabel);
  }
  if (!anchor || shouldArticleBodyImageOwnFocus(anchor)) {
    image.tabIndex = 0;
  }
}

function syncImageTrigger(
  image: HTMLImageElement,
  appliedImages: Map<HTMLImageElement, AppliedImagePreviewAttributes>,
  openLabel: string,
): void {
  const existing = appliedImages.get(image);
  if (!hasArticleBodyImagePreviewSource(image)) {
    if (existing) {
      restoreImage(existing);
      appliedImages.delete(image);
    }
    return;
  }
  if (existing) {
    return;
  }
  const anchor = image.closest<HTMLAnchorElement>("a[href]");
  appliedImages.set(image, createAppliedImageAttributes(image));
  applyImagePreviewTrigger(image, anchor, openLabel);
}

function pruneAnchorTriggers(appliedAnchors: Map<HTMLAnchorElement, AppliedImagePreviewAnchorAttributes>): void {
  for (const [anchor, record] of Array.from(appliedAnchors.entries())) {
    if (!isArticleBodyImagePreviewOnlyLink(anchor)) {
      restoreAnchor(record);
      appliedAnchors.delete(anchor);
    }
  }
}

function markLinkedAnchorTriggers(
  appliedImages: Map<HTMLImageElement, AppliedImagePreviewAttributes>,
  appliedAnchors: Map<HTMLAnchorElement, AppliedImagePreviewAnchorAttributes>,
): void {
  for (const image of appliedImages.keys()) {
    const anchor = image.closest<HTMLAnchorElement>("a[href]");
    if (!anchor || appliedAnchors.has(anchor) || !isArticleBodyImagePreviewOnlyLink(anchor)) {
      continue;
    }
    appliedAnchors.set(anchor, createAppliedAnchorAttributes(anchor));
    anchor.setAttribute("aria-haspopup", "dialog");
  }
}

type ResolvedImagePreviewSource = {
  src: string | null;
  responsiveSource: Element | null;
};

function resolveImagePreviewSource(image: HTMLImageElement): ResolvedImagePreviewSource {
  const hasResponsiveSources =
    Boolean(image.getAttribute("srcset")) || Boolean(image.closest("picture")?.querySelector("source[srcset]"));
  const src = image.currentSrc || (hasResponsiveSources ? null : image.getAttribute("src") || null);
  const responsiveSource = src ? null : cloneArticleBodyImagePreviewSource(image);
  return { src, responsiveSource };
}

function resolveImagePreviewFocusTarget(image: HTMLImageElement, anchor: HTMLAnchorElement | null): HTMLElement {
  if (anchor && isArticleBodyImagePreviewOnlyLink(anchor)) {
    return anchor;
  }
  if (image.hasAttribute("tabindex")) {
    return image;
  }
  return anchor ?? image;
}

function createImagePreviewData(
  image: HTMLImageElement,
  source: ResolvedImagePreviewSource,
  anchor: HTMLAnchorElement | null,
): ArticleImagePreviewData {
  const rect = image.getBoundingClientRect();
  const naturalWidth = image.naturalWidth || rect.width;
  const naturalHeight = image.naturalHeight || rect.height;
  const aspectRatio = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 16 / 9;
  return {
    src: source.src,
    responsiveSource: source.responsiveSource,
    alt: image.getAttribute("alt") ?? "",
    href: anchor?.getAttribute("href") ?? null,
    sourceRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    aspectRatio,
  };
}

export function useArticleBodyImagePreview({
  contentRef,
  htmlProp,
  onOpenImageLink,
}: UseArticleBodyImagePreviewParams) {
  const { t } = useTranslation("reader");
  const [preview, setPreview] = useState<ArticleImagePreviewData | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewRestoreRef = useRef<PreviewRestoreSnapshot | null>(null);
  const pendingOpenLinkRef = useRef<string | null>(null);

  const openImagePreview = useCallback((image: HTMLImageElement) => {
    const source = resolveImagePreviewSource(image);
    if (!source.src && !source.responsiveSource) {
      return;
    }

    pendingOpenLinkRef.current = null;
    const anchor = image.closest<HTMLAnchorElement>("a[href]");
    const sourceFocusTarget = resolveImagePreviewFocusTarget(image, anchor);
    const viewport = image.closest<HTMLElement>(ARTICLE_BODY_IMAGE_PREVIEW_VIEWPORT_SELECTOR);
    sourceFocusTarget.focus({ preventScroll: true });
    previewRestoreRef.current = {
      source: sourceFocusTarget,
      viewport,
      scrollTop: viewport?.scrollTop ?? 0,
    };

    setPreview(createImagePreviewData(image, source, anchor));
    setPreviewOpen(true);
  }, []);

  const handlePreviewOpenChange = useCallback((open: boolean) => {
    if (!open) {
      setPreviewOpen(false);
    }
  }, []);

  const handlePreviewOpenChangeComplete = useCallback(
    (open: boolean) => {
      if (open) {
        return;
      }

      const restore = previewRestoreRef.current;
      const pendingOpenLink = pendingOpenLinkRef.current;
      previewRestoreRef.current = null;
      pendingOpenLinkRef.current = null;
      setPreviewOpen(false);
      setPreview(null);
      if (!restore && pendingOpenLink === null) {
        return;
      }

      queueMicrotask(() => {
        if (restore?.source.isConnected) {
          restore.source.focus({ preventScroll: true });
        }
        if (restore?.viewport?.isConnected) {
          restore.viewport.scrollTop = restore.scrollTop;
        }
        if (pendingOpenLink !== null) {
          onOpenImageLink?.(pendingOpenLink);
        }
      });
    },
    [onOpenImageLink],
  );

  const handlePreviewOpenLink = useCallback((href: string) => {
    pendingOpenLinkRef.current = href;
    setPreviewOpen(false);
  }, []);

  const getPreviewFinalFocusTarget = useCallback(() => {
    const source = previewRestoreRef.current?.source ?? null;
    return source?.isConnected ? source : null;
  }, []);

  const handleContentClickCapture = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.defaultPrevented) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const image = resolvePreviewTriggerImage(target);
      const anchor = image?.closest<HTMLAnchorElement>("a[href]") ?? target.closest<HTMLAnchorElement>("a[href]");
      if (!image) {
        handleLinkedImagePreviewClick(event, anchor, openImagePreview);
        return;
      }
      handleDirectImagePreviewClick(event, image, anchor, contentRef, openImagePreview);
    },
    [contentRef, openImagePreview],
  );

  const handleContentKeyDownCapture = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      if (target instanceof HTMLImageElement && target.matches(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR)) {
        if (event.key !== "Enter") {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openImagePreview(target);
        return;
      }

      if (target instanceof HTMLAnchorElement && isArticleBodyImagePreviewOnlyLink(target) && event.key === "Enter") {
        const linkedImage = target.querySelector<HTMLImageElement>(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR);
        if (!linkedImage) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openImagePreview(linkedImage);
      }
    },
    [openImagePreview],
  );

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !htmlProp.__html) return;
    const images = Array.from(content.querySelectorAll<HTMLImageElement>("img"));
    const appliedImages = new Map<HTMLImageElement, AppliedImagePreviewAttributes>();
    const appliedAnchors = new Map<HTMLAnchorElement, AppliedImagePreviewAnchorAttributes>();

    const syncTriggers = () => {
      const openLabel = t("image_preview_open");
      for (const image of images) {
        syncImageTrigger(image, appliedImages, openLabel);
      }
      pruneAnchorTriggers(appliedAnchors);
      markLinkedAnchorTriggers(appliedImages, appliedAnchors);
    };

    const mediaQueryCleanups: Array<() => void> = [];
    const seenMedia = new Set<string>();
    for (const source of Array.from(content.querySelectorAll<HTMLSourceElement>("picture source[media]"))) {
      const media = source.getAttribute("media");
      if (!media || seenMedia.has(media)) {
        continue;
      }
      seenMedia.add(media);
      const mediaQuery = readMatchMedia(media);
      if (!mediaQuery) {
        continue;
      }
      mediaQueryCleanups.push(subscribeMatchMediaChange(mediaQuery, syncTriggers));
    }

    syncTriggers();
    return () => {
      for (const cleanup of mediaQueryCleanups) {
        cleanup();
      }
      for (const record of appliedAnchors.values()) {
        restoreAnchor(record);
      }
      for (const record of appliedImages.values()) {
        restoreImage(record);
      }
    };
  }, [contentRef, htmlProp, t]);

  return {
    preview,
    previewOpen,
    handleContentClickCapture,
    handleContentKeyDownCapture,
    handlePreviewOpenChange,
    handlePreviewOpenChangeComplete,
    handlePreviewOpenLink,
    getPreviewFinalFocusTarget,
  };
}
