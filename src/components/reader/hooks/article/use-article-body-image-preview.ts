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
import type { ArticleImagePreviewData } from "../../article-image-preview-dialog";
import {
  ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR,
  ARTICLE_BODY_IMAGE_PREVIEW_VIEWPORT_SELECTOR,
  hasArticleBodyImagePreviewSource,
  isArticleBodyImagePreviewOnlyLink,
  resolveArticleBodyImagePreviewSrc,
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
    const src = resolveArticleBodyImagePreviewSrc(image);
    if (!src) {
      return;
    }

    pendingOpenLinkRef.current = null;
    const anchor = image.closest<HTMLAnchorElement>("a[href]");
    const sourceFocusTarget = anchor ?? image;
    const viewport = image.closest<HTMLElement>(ARTICLE_BODY_IMAGE_PREVIEW_VIEWPORT_SELECTOR);
    sourceFocusTarget.focus({ preventScroll: true });
    previewRestoreRef.current = {
      source: sourceFocusTarget,
      viewport,
      scrollTop: viewport?.scrollTop ?? 0,
    };

    const rect = image.getBoundingClientRect();
    const naturalWidth = image.naturalWidth || rect.width;
    const naturalHeight = image.naturalHeight || rect.height;
    const aspectRatio = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 16 / 9;
    setPreview({
      src,
      alt: image.getAttribute("alt") ?? "",
      href: anchor?.getAttribute("href") ?? null,
      sourceRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      aspectRatio,
    });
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

      const image =
        target instanceof HTMLImageElement
          ? target.matches(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR)
            ? target
            : null
          : target.closest<HTMLImageElement>(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR);
      const anchor = image?.closest<HTMLAnchorElement>("a[href]") ?? target.closest<HTMLAnchorElement>("a[href]");
      if (!image) {
        if (!anchor || !isArticleBodyImagePreviewOnlyLink(anchor)) {
          return;
        }
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        const linkedImage = anchor.querySelector<HTMLImageElement>(ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR);
        if (!linkedImage) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openImagePreview(linkedImage);
        return;
      }

      if (!contentRef.current?.contains(image)) {
        return;
      }
      if (event.button !== 0) {
        return;
      }
      if (anchor && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      openImagePreview(image);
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
        if (event.key !== "Enter" && event.key !== " ") {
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
    const applied: AppliedImagePreviewAttributes[] = [];
    const appliedAnchors = new Map<HTMLAnchorElement, AppliedImagePreviewAnchorAttributes>();
    for (const image of images) {
      if (!hasArticleBodyImagePreviewSource(image)) {
        continue;
      }
      const anchor = image.closest<HTMLAnchorElement>("a[href]");
      applied.push({
        image,
        hadTabIndex: image.hasAttribute("tabindex"),
        previousTabIndex: image.getAttribute("tabindex"),
        hadAriaLabel: image.hasAttribute("aria-label"),
        previousAriaLabel: image.getAttribute("aria-label"),
        hadAriaHasPopup: image.hasAttribute("aria-haspopup"),
        previousAriaHasPopup: image.getAttribute("aria-haspopup"),
      });
      image.setAttribute("data-reader-image-preview-trigger", "true");
      image.setAttribute("aria-haspopup", "dialog");
      if ((image.getAttribute("alt") ?? "") === "") {
        image.setAttribute("aria-label", t("image_preview_open"));
      }
      if (anchor) {
        if (isArticleBodyImagePreviewOnlyLink(anchor) && !appliedAnchors.has(anchor)) {
          appliedAnchors.set(anchor, {
            anchor,
            hadAriaHasPopup: anchor.hasAttribute("aria-haspopup"),
            previousAriaHasPopup: anchor.getAttribute("aria-haspopup"),
          });
          anchor.setAttribute("aria-haspopup", "dialog");
        }
      } else {
        image.tabIndex = 0;
      }
    }
    return () => {
      for (const appliedAnchor of appliedAnchors.values()) {
        if (appliedAnchor.hadAriaHasPopup) {
          appliedAnchor.anchor.setAttribute("aria-haspopup", appliedAnchor.previousAriaHasPopup ?? "");
        } else {
          appliedAnchor.anchor.removeAttribute("aria-haspopup");
        }
      }
      for (const appliedImage of applied) {
        const { image } = appliedImage;
        image.removeAttribute("data-reader-image-preview-trigger");
        if (appliedImage.hadTabIndex) {
          image.setAttribute("tabindex", appliedImage.previousTabIndex ?? "");
        } else {
          image.removeAttribute("tabindex");
        }
        if (appliedImage.hadAriaLabel) {
          image.setAttribute("aria-label", appliedImage.previousAriaLabel ?? "");
        } else {
          image.removeAttribute("aria-label");
        }
        if (appliedImage.hadAriaHasPopup) {
          image.setAttribute("aria-haspopup", appliedImage.previousAriaHasPopup ?? "");
        } else {
          image.removeAttribute("aria-haspopup");
        }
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
