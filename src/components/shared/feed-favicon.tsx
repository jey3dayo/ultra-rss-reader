import { cn } from "cn";
import { useState } from "react";
import { resolveExternalFaviconHost } from "@/lib/feed/feed";

type FeedFaviconSize = "xs" | "sm" | "md" | "lg";

type FeedFaviconProps = {
  title: string;
  url: string;
  siteUrl: string;
  iconUrl?: string | null;
  grayscale?: boolean;
  size?: FeedFaviconSize;
};

type FaviconSizeClassNames = {
  fallback: string;
  image: string;
  pixels: number;
  requestSize: number;
};

type FaviconAttemptState = {
  key: string;
  failedCount: number;
};

const GOOGLE_FAVICON_ENDPOINT = "https://www.google.com/s2/favicons";

const faviconSizeClassNames: Record<FeedFaviconSize, FaviconSizeClassNames> = {
  xs: {
    fallback: "h-4 w-4 text-(length:--font-size-2xs)",
    image: "h-4 w-4",
    pixels: 16,
    requestSize: 32,
  },
  sm: {
    fallback: "h-5 w-5 text-(length:--font-size-2xs)",
    image: "h-5 w-5",
    pixels: 20,
    requestSize: 32,
  },
  md: {
    fallback: "h-6 w-6 text-(length:--font-size-2xs)",
    image: "h-6 w-6",
    pixels: 24,
    requestSize: 40,
  },
  lg: {
    fallback: "h-7 w-7 text-xs",
    image: "h-7 w-7",
    pixels: 28,
    requestSize: 64,
  },
};

const fallbackLabelSegmenter = new Intl.Segmenter(undefined, {
  granularity: "grapheme",
});

function resolveGoogleFaviconSrc(host: string, requestSize: number): string {
  const params = new URLSearchParams({
    domain: host,
    sz: String(requestSize),
  });
  return `${GOOGLE_FAVICON_ENDPOINT}?${params.toString()}`;
}

function resolveFallbackLabel(title: string): string {
  const trimmedTitle = title.trim().normalize("NFC");
  const firstGrapheme = fallbackLabelSegmenter.segment(trimmedTitle)[Symbol.iterator]().next().value?.segment;

  return firstGrapheme?.toLocaleUpperCase() || "?";
}

type FaviconContentProps = {
  src: string | null;
  fallbackLabel: string;
  sizeClassName: FaviconSizeClassNames;
  grayscale: boolean;
  onError: () => void;
};

function FaviconContent({ src, fallbackLabel, sizeClassName, grayscale, onError }: FaviconContentProps) {
  const [loaded, setLoaded] = useState(false);

  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center rounded bg-surface-1/72 font-bold text-foreground-soft",
          sizeClassName.fallback,
          loaded && src !== null && "invisible",
        )}
      >
        {fallbackLabel}
      </span>
      {src !== null ? (
        <img
          src={src}
          alt=""
          className={cn(
            sizeClassName.image,
            "absolute inset-0 shrink-0 rounded",
            grayscale && "grayscale",
            !loaded && "opacity-0",
          )}
          width={sizeClassName.pixels}
          height={sizeClassName.pixels}
          referrerPolicy="no-referrer"
          onLoad={() => {
            setLoaded(true);
          }}
          onError={onError}
        />
      ) : null}
    </>
  );
}

export function FeedFavicon({ title, url, siteUrl, iconUrl, grayscale = false, size = "sm" }: FeedFaviconProps) {
  const [attemptState, setAttemptState] = useState<FaviconAttemptState | null>(null);
  const resolvedHost = resolveExternalFaviconHost(siteUrl, url);
  const sizeClassName = faviconSizeClassNames[size];
  const fallbackLabel = resolveFallbackLabel(title);

  const trimmedIconUrl = iconUrl?.trim();
  const candidates = [
    trimmedIconUrl && trimmedIconUrl.length > 0 ? trimmedIconUrl : null,
    resolvedHost ? resolveGoogleFaviconSrc(resolvedHost, sizeClassName.requestSize) : null,
  ].filter((candidate): candidate is string => candidate !== null);

  const candidateKey = `${trimmedIconUrl ?? ""}|${resolvedHost ?? ""}|${siteUrl}`;
  const failedCount = attemptState?.key === candidateKey ? attemptState.failedCount : 0;
  const currentSrc = candidates[failedCount] ?? null;

  return (
    <span className="relative inline-flex shrink-0 items-center justify-center">
      <FaviconContent
        key={`${candidateKey}|${failedCount}`}
        src={currentSrc}
        fallbackLabel={fallbackLabel}
        sizeClassName={sizeClassName}
        grayscale={grayscale}
        onError={() => {
          setAttemptState({ key: candidateKey, failedCount: failedCount + 1 });
        }}
      />
    </span>
  );
}
