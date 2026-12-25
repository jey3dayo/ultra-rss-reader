// biome-ignore-all lint/security/noDangerouslySetInnerHtml: ArticleContentView is the sanitized HTML rendering boundary.
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  applyReaderContentPrivacyPolicy,
  normalizeArticleBodyHtml,
  normalizeReaderContentImageUrl,
  type SanitizedArticleHtml,
} from "@/lib/content/html";
import { type ArticleImagePreviewData, ArticleImagePreviewDialog } from "./article-image-preview-dialog";
import {
  ARTICLE_BODY_IMAGE_PREVIEW_TRIGGER_SELECTOR,
  ARTICLE_BODY_IMAGE_PREVIEW_VIEWPORT_SELECTOR,
  isArticleBodyImagePreviewOnlyLink,
} from "./lib/article-body-image-preview";

type ArticleContentViewProps = {
  thumbnailUrl?: string | null;
  contentHtml: SanitizedArticleHtml;
  feedName?: string | null;
  confirmPrivateLinks?: boolean;
  onOpenImageLink?: (href: string) => void;
};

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

export function ArticleContentView({
  thumbnailUrl,
  contentHtml,
  feedName,
  confirmPrivateLinks = false,
  onOpenImageLink,
}: ArticleContentViewProps) {
  const { t } = useTranslation("reader");
  // React 19 resets innerHTML whenever the dangerouslySetInnerHTML object identity
  // changes, even for equal markup, which reloads every <img> on unrelated re-renders.
  // Keep the {__html} object itself memoized so re-renders leave the DOM untouched.
  const displayHtmlProp = useMemo(
    () => ({
      __html: applyReaderContentPrivacyPolicy(normalizeArticleBodyHtml(contentHtml, feedName), confirmPrivateLinks),
    }),
    [contentHtml, feedName, confirmPrivateLinks],
  );
  const contentRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<ArticleImagePreviewData | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewRestoreRef = useRef<PreviewRestoreSnapshot | null>(null);

  const openImagePreview = useCallback((image: HTMLImageElement) => {
    const src = image.currentSrc || image.getAttribute("src") || "";
    if (!src) {
      return;
    }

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

  const handlePreviewOpenChangeComplete = useCallback((open: boolean) => {
    if (open) {
      return;
    }

    const restore = previewRestoreRef.current;
    previewRestoreRef.current = null;
    setPreviewOpen(false);
    setPreview(null);
    if (!restore) {
      return;
    }

    queueMicrotask(() => {
      if (restore.source.isConnected) {
        restore.source.focus({ preventScroll: true });
      }
      if (restore.viewport?.isConnected) {
        restore.viewport.scrollTop = restore.scrollTop;
      }
    });
  }, []);

  const handlePreviewOpenLink = useCallback(
    (href: string) => {
      setPreviewOpen(false);
      onOpenImageLink?.(href);
    },
    [onOpenImageLink],
  );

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
          ? target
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
    [openImagePreview],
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
    if (!content || !displayHtmlProp.__html) return;
    const images = Array.from(content.querySelectorAll<HTMLImageElement>("img"));
    const applied: AppliedImagePreviewAttributes[] = [];
    const appliedAnchors = new Map<HTMLAnchorElement, AppliedImagePreviewAnchorAttributes>();
    for (const image of images) {
      if (!image.getAttribute("src")) {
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
  }, [displayHtmlProp, t]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !displayHtmlProp.__html) return;

    const scrollRegions = Array.from(content.querySelectorAll<HTMLElement>("table, pre"));
    const keyboardAccessRegions = new Set(scrollRegions.filter((region) => !region.hasAttribute("tabindex")));
    const updateKeyboardAccess = () => {
      for (const region of scrollRegions) {
        const hasHorizontalOverflow = region.scrollWidth > region.clientWidth;
        if (hasHorizontalOverflow) {
          region.setAttribute("data-reader-horizontal-scroll-region", "true");
        } else {
          region.removeAttribute("data-reader-horizontal-scroll-region");
        }

        if (keyboardAccessRegions.has(region)) {
          if (hasHorizontalOverflow) {
            region.tabIndex = 0;
          } else {
            region.removeAttribute("tabindex");
          }
        }
      }
    };
    updateKeyboardAccess();
    content.addEventListener("load", updateKeyboardAccess, true);
    const fontSet = document.fonts;
    fontSet?.addEventListener("loadingdone", updateKeyboardAccess);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateKeyboardAccess);
    if (observer) {
      for (const region of scrollRegions) {
        observer.observe(region);
        for (const child of region.children) observer.observe(child);
      }
    }
    return () => {
      content.removeEventListener("load", updateKeyboardAccess, true);
      fontSet?.removeEventListener("loadingdone", updateKeyboardAccess);
      observer?.disconnect();
      for (const region of keyboardAccessRegions) region.removeAttribute("tabindex");
      for (const region of scrollRegions) region.removeAttribute("data-reader-horizontal-scroll-region");
    };
  }, [displayHtmlProp]);
  const normalizedThumbnailUrl = useMemo(() => normalizeReaderContentImageUrl(thumbnailUrl), [thumbnailUrl]);

  return (
    <>
      {normalizedThumbnailUrl && (
        <div className="relative mb-10 aspect-[16/9] w-full overflow-hidden rounded-lg bg-surface-1/70">
          <img
            src={normalizedThumbnailUrl}
            alt=""
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
          />
        </div>
      )}
      <div
        ref={contentRef}
        data-reader-content-contract="native-contiguous-dom"
        data-reader-selection-contract="native-dom-selection"
        data-reader-search-highlight-contract="browser-find-no-inline-marks"
        data-reader-scroll-anchor="article-content"
        data-reader-image-loading-contract="lazy-native"
        className="prose prose-stone dark:prose-invert min-w-0 max-w-none font-sans text-[1.02rem] leading-8 text-foreground prose-headings:font-sans prose-headings:font-normal prose-h1:tracking-[-0.02em] prose-h2:tracking-[-0.02em] prose-h3:tracking-[-0.02em] prose-code:break-words hover:prose-a:text-link-hover prose-img:h-auto prose-img:max-w-full prose-img:rounded-lg prose-pre:max-w-full prose-pre:overflow-x-auto prose-pre:focus-visible:outline-2 prose-pre:focus-visible:outline-focus-ring prose-table:block prose-table:max-w-full prose-table:overflow-x-auto prose-table:focus-visible:outline-2 prose-table:focus-visible:outline-focus-ring [&_:where(blockquote,h1,h2,h3,h4,h5,h6,li,p,td,th):not([dir]):not([dir]_*)]:[unicode-bidi:plaintext] [&_:where(blockquote,h2,h3,h4,h5,h6,ol,ul)]:max-w-[72ch] [&_:where(figure,p:has(img))]:w-full [&_:where(figure,p:has(img))]:max-w-[min(100%,56rem)] [&_:where(blockquote,p,li)]:[overflow-wrap:anywhere] [&_p:not(:has(img))]:max-w-[72ch] [&_img[data-reader-image-preview-trigger]]:cursor-zoom-in [&_img[data-reader-image-preview-trigger]:focus-visible]:outline-2 [&_img[data-reader-image-preview-trigger]:focus-visible]:outline-offset-2 [&_img[data-reader-image-preview-trigger]:focus-visible]:outline-focus-ring"
        onClickCapture={handleContentClickCapture}
        onKeyDownCapture={handleContentKeyDownCapture}
        // react-doctor-disable-next-line react/no-danger -- contentHtml is SanitizedArticleHtml from the Rust sanitizer boundary.
        dangerouslySetInnerHTML={displayHtmlProp}
      />
      <ArticleImagePreviewDialog
        open={previewOpen}
        preview={preview}
        onOpenChange={handlePreviewOpenChange}
        onOpenChangeComplete={handlePreviewOpenChangeComplete}
        onOpenLink={handlePreviewOpenLink}
        getFinalFocusTarget={getPreviewFinalFocusTarget}
      />
    </>
  );
}
