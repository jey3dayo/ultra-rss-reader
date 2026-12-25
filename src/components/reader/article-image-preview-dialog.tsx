import { ExternalLink } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MOTION_POPUP_OVERLAY_CLASS_NAME } from "@/constants";
import { Button, Dialog, DialogContent, DialogTitle } from "@/design-system";
import {
  type ArticleImagePreviewRect,
  computeArticleImagePreviewTransform,
  fitArticleImagePreview,
} from "./lib/article-body-image-preview";

export type ArticleImagePreviewData = {
  src: string | null;
  responsiveSource: Element | null;
  alt: string;
  href: string | null;
  sourceRect: ArticleImagePreviewRect;
  aspectRatio: number;
};

type ArticleImagePreviewDialogProps = {
  open: boolean;
  preview: ArticleImagePreviewData | null;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete: (open: boolean) => void;
  onOpenLink: (href: string) => void;
  getFinalFocusTarget: () => HTMLElement | null;
};

type ArticleImagePreviewMediaStyle = CSSProperties & {
  "--article-image-preview-dx": string;
  "--article-image-preview-dy": string;
  "--article-image-preview-scale": string;
  "--article-image-preview-rotate": string;
};

function readViewportSize() {
  if (typeof window === "undefined") {
    return { width: 1024, height: 768 };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

function useViewportSize() {
  const [size, setSize] = useState(readViewportSize);
  useEffect(() => {
    const update = () => setSize(readViewportSize());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

function formatCssNumber(value: number) {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? "0" : String(rounded);
}

function formatCssPx(value: number) {
  return `${formatCssNumber(value)}px`;
}

type ArticleImagePreviewResponsiveMediaProps = {
  source: Element;
  style: ArticleImagePreviewMediaStyle | undefined;
  onLoad: (naturalWidth: number, naturalHeight: number) => void;
};

function ArticleImagePreviewResponsiveMedia({ source, style, onLoad }: ArticleImagePreviewResponsiveMediaProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const mediaImage = source instanceof HTMLImageElement ? source : source.querySelector("img");
    if (source !== mediaImage && source instanceof HTMLElement) {
      source.style.display = "block";
      source.style.width = "100%";
      source.style.height = "100%";
    }
    if (!mediaImage) {
      container.replaceChildren(source);
      return () => {
        if (source.parentElement === container) {
          container.removeChild(source);
        }
      };
    }
    mediaImage.className = "h-full w-full object-contain";
    mediaImage.style.display = "block";
    mediaImage.style.width = "100%";
    mediaImage.style.height = "100%";
    const handleLoad = () => {
      if (mediaImage.naturalWidth > 0 && mediaImage.naturalHeight > 0) {
        onLoad(mediaImage.naturalWidth, mediaImage.naturalHeight);
      }
    };
    mediaImage.addEventListener("load", handleLoad);
    if (mediaImage.complete && mediaImage.naturalWidth > 0) {
      handleLoad();
    }
    container.replaceChildren(source);
    return () => {
      mediaImage.removeEventListener("load", handleLoad);
      if (source.parentElement === container) {
        container.removeChild(source);
      }
    };
  }, [source, onLoad]);

  return (
    <div
      ref={containerRef}
      className="article-image-preview-media pointer-events-auto overflow-hidden rounded-lg shadow-elevation-3"
      style={style}
    />
  );
}

type ArticleImagePreviewMediaProps = {
  preview: ArticleImagePreviewData;
  style: ArticleImagePreviewMediaStyle | undefined;
  onLoad: (naturalWidth: number, naturalHeight: number) => void;
};

function ArticleImagePreviewMedia({ preview, style, onLoad }: ArticleImagePreviewMediaProps) {
  if (preview.src) {
    return (
      <img
        src={preview.src}
        alt={preview.alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        className="article-image-preview-media pointer-events-auto max-w-none rounded-lg object-contain shadow-elevation-3"
        style={style}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          if (naturalWidth > 0 && naturalHeight > 0) {
            onLoad(naturalWidth, naturalHeight);
          }
        }}
      />
    );
  }
  if (preview.responsiveSource) {
    return <ArticleImagePreviewResponsiveMedia source={preview.responsiveSource} style={style} onLoad={onLoad} />;
  }
  return null;
}

function resolveArticleImagePreviewMediaStyle(
  preview: ArticleImagePreviewData | null,
  viewport: { width: number; height: number },
  loadedAspectRatio: { preview: ArticleImagePreviewData; ratio: number } | null,
): ArticleImagePreviewMediaStyle | undefined {
  if (!preview) {
    return undefined;
  }
  const aspectRatio = loadedAspectRatio?.preview === preview ? loadedAspectRatio.ratio : preview.aspectRatio;
  const fit = fitArticleImagePreview(aspectRatio, viewport.width, viewport.height);
  const transform = computeArticleImagePreviewTransform({
    sourceRect: preview.sourceRect,
    fit,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  });
  return {
    width: formatCssPx(fit.width),
    height: formatCssPx(fit.height),
    "--article-image-preview-dx": formatCssPx(transform.dx),
    "--article-image-preview-dy": formatCssPx(transform.dy),
    "--article-image-preview-scale": formatCssNumber(transform.scale),
    "--article-image-preview-rotate": `${formatCssNumber(transform.rotate)}deg`,
  };
}

export function ArticleImagePreviewDialog({
  open,
  preview,
  onOpenChange,
  onOpenChangeComplete,
  onOpenLink,
  getFinalFocusTarget,
}: ArticleImagePreviewDialogProps) {
  const { t } = useTranslation("reader");
  const viewport = useViewportSize();
  const popupRef = useRef<HTMLDivElement>(null);
  const [loadedAspectRatio, setLoadedAspectRatio] = useState<{
    preview: ArticleImagePreviewData;
    ratio: number;
  } | null>(null);
  const mediaStyle = resolveArticleImagePreviewMediaStyle(preview, viewport, loadedAspectRatio);
  const previewHref = preview?.href ?? null;
  const handleMediaLoad = useCallback(
    (naturalWidth: number, naturalHeight: number) => {
      if (preview) {
        setLoadedAspectRatio({ preview, ratio: naturalWidth / naturalHeight });
      }
    },
    [preview],
  );

  return (
    <Dialog open={open && preview !== null} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <DialogContent
        ref={popupRef}
        initialFocus={popupRef}
        showCloseButton
        closeLabel={t("image_preview_close")}
        disableMotion
        centered={false}
        overlayClassName={MOTION_POPUP_OVERLAY_CLASS_NAME}
        finalFocus={() => getFinalFocusTarget() ?? false}
        className="article-image-preview-dialog pointer-events-none fixed inset-0 top-0 left-0 grid h-dvh w-screen max-w-none translate-none grid-cols-1 grid-rows-1 place-items-center gap-0 rounded-none border-0 bg-transparent p-0 text-foreground shadow-none outline-none focus-visible:border-transparent focus-visible:ring-0 sm:max-w-none [&_[data-slot=dialog-close]]:pointer-events-auto"
      >
        {preview ? (
          <>
            <DialogTitle className="sr-only">{preview.alt || t("image_preview_title")}</DialogTitle>
            <ArticleImagePreviewMedia preview={preview} style={mediaStyle} onLoad={handleMediaLoad} />
            {previewHref ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  className="pointer-events-auto"
                  onClick={() => onOpenLink(previewHref)}
                >
                  <ExternalLink aria-hidden="true" />
                  {t("image_preview_open_link")}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
