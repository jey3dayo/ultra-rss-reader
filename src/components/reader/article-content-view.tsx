// biome-ignore-all lint/security/noDangerouslySetInnerHtml: ArticleContentView is the sanitized HTML rendering boundary.
import { useEffect, useMemo, useRef } from "react";
import {
  applyReaderContentPrivacyPolicy,
  normalizeArticleBodyHtml,
  normalizeReaderContentImageUrl,
  type SanitizedArticleHtml,
} from "@/lib/content/html";
import { ArticleImagePreviewDialog } from "./article-image-preview-dialog";
import { useArticleBodyImagePreview } from "./hooks/article/use-article-body-image-preview";

type ArticleContentViewProps = {
  thumbnailUrl?: string | null;
  contentHtml: SanitizedArticleHtml;
  feedName?: string | null;
  confirmPrivateLinks?: boolean;
  onOpenImageLink?: (href: string) => void;
};

export function ArticleContentView({
  thumbnailUrl,
  contentHtml,
  feedName,
  confirmPrivateLinks = false,
  onOpenImageLink,
}: ArticleContentViewProps) {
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
  const imagePreview = useArticleBodyImagePreview({ contentRef, htmlProp: displayHtmlProp, onOpenImageLink });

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
        className="prose min-w-0 max-w-none font-sans text-(length:--reader-article-body-size) leading-[var(--reader-article-line-height)] text-foreground prose-headings:font-sans prose-headings:font-normal prose-h1:tracking-[-0.02em] prose-h2:tracking-[-0.02em] prose-h3:tracking-[-0.02em] prose-code:break-words hover:prose-a:text-link-hover prose-img:h-auto prose-img:max-w-full prose-img:rounded-lg prose-pre:max-w-full prose-pre:overflow-x-auto prose-pre:focus-visible:outline-2 prose-pre:focus-visible:outline-focus-ring prose-table:block prose-table:max-w-full prose-table:overflow-x-auto prose-table:focus-visible:outline-2 prose-table:focus-visible:outline-focus-ring [&_:where(blockquote,h1,h2,h3,h4,h5,h6,li,p,td,th):not([dir]):not([dir]_*)]:[unicode-bidi:plaintext] [&_:where(blockquote,h2,h3,h4,h5,h6,ol,ul)]:max-w-[var(--reader-article-measure)] [&_:where(figure,p:has(img))]:w-full [&_:where(figure,p:has(img))]:max-w-[var(--reader-article-media-measure)] [&_:where(blockquote,p,li)]:[overflow-wrap:anywhere] [&_p:not(:has(img))]:max-w-[var(--reader-article-measure)] [&_img[data-reader-image-preview-trigger]]:cursor-zoom-in [&_img[data-reader-image-preview-trigger]:focus-visible]:outline-2 [&_img[data-reader-image-preview-trigger]:focus-visible]:outline-offset-2 [&_img[data-reader-image-preview-trigger]:focus-visible]:outline-focus-ring"
        onClickCapture={imagePreview.handleContentClickCapture}
        onKeyDownCapture={imagePreview.handleContentKeyDownCapture}
        // react-doctor-disable-next-line react/no-danger -- contentHtml is SanitizedArticleHtml from the Rust sanitizer boundary.
        dangerouslySetInnerHTML={displayHtmlProp}
      />
      <ArticleImagePreviewDialog
        open={imagePreview.previewOpen}
        preview={imagePreview.preview}
        onOpenChange={imagePreview.handlePreviewOpenChange}
        onOpenChangeComplete={imagePreview.handlePreviewOpenChangeComplete}
        onOpenLink={imagePreview.handlePreviewOpenLink}
        getFinalFocusTarget={imagePreview.getPreviewFinalFocusTarget}
      />
    </>
  );
}
