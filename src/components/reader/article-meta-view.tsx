import { ArrowUpRight } from "lucide-react";
import type { MouseEventHandler } from "react";
import { useTranslation } from "react-i18next";
import { normalizeArticleDisplayTitle } from "@/lib/articles/article-list-item-presentation";
import { FeedSiteLink } from "./feed-site-link";
import { ReaderInlineActionButton } from "./reader-inline-action-button";

type ArticleMetaSiteLink = {
  href: string;
  label: string;
  title: string;
  onOpen: (href: string, options: { external: boolean }) => void;
};

type ArticleMetaViewProps = {
  title: string;
  author?: string | null;
  feedName?: string | null;
  publishedLabel: string;
  siteLink?: ArticleMetaSiteLink | null;
  onTitleClick?: MouseEventHandler<HTMLButtonElement>;
  onTitleAuxClick?: MouseEventHandler<HTMLButtonElement>;
  onShowFeed?: () => void;
};

export function ArticleMetaView({
  title,
  author,
  feedName,
  publishedLabel,
  siteLink,
  onTitleClick,
  onTitleAuxClick,
  onShowFeed,
}: ArticleMetaViewProps) {
  const { t } = useTranslation("reader");
  const displayTitle = normalizeArticleDisplayTitle(title, t("article_untitled_fallback"));
  const normalizedAuthor = author?.trim() ?? "";
  const normalizedFeedName = feedName?.trim() ?? "";

  return (
    <div className="space-y-4">
      <div className="font-sans text-[0.8rem] font-medium leading-none tracking-[0.02em] tabular-nums text-foreground-soft">
        <p>{publishedLabel}</p>
      </div>
      <h1 className="font-sans text-[1.66rem] font-normal leading-[1.07] tracking-[-0.04em] text-foreground sm:text-[2.06rem]">
        {onTitleClick ? (
          <ReaderInlineActionButton variant="title" onClick={onTitleClick} onAuxClick={onTitleAuxClick}>
            {displayTitle}
          </ReaderInlineActionButton>
        ) : (
          displayTitle
        )}
      </h1>
      {(normalizedFeedName || siteLink || normalizedAuthor) && (
        <div className="flex flex-wrap items-baseline justify-start gap-x-2.5 gap-y-1 text-left text-[0.95rem] leading-[1.7] text-foreground-soft">
          <ArticleMetaFeedName feedName={normalizedFeedName} onShowFeed={onShowFeed} />
          {siteLink ? (
            <span className="inline-flex max-w-full min-w-0 items-baseline gap-x-2.5">
              {normalizedFeedName ? <MetaSeparator /> : null}
              <FeedSiteLink
                href={siteLink.href}
                title={siteLink.title}
                onOpen={siteLink.onOpen}
                className="inline-flex min-w-0 items-center gap-1"
              >
                <span className="truncate">{siteLink.label}</span>
                <ArrowUpRight aria-hidden="true" className="size-[1.1em] shrink-0" />
              </FeedSiteLink>
            </span>
          ) : null}
          {normalizedAuthor ? (
            <span className="inline-flex max-w-full min-w-0 items-baseline gap-x-2.5 whitespace-nowrap">
              {normalizedFeedName || siteLink ? <MetaSeparator /> : null}
              <span className="truncate" title={normalizedAuthor}>
                {normalizedAuthor}
              </span>
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ArticleMetaFeedName({ feedName, onShowFeed }: { feedName: string; onShowFeed?: () => void }) {
  const { t } = useTranslation("reader");
  if (!feedName) {
    return null;
  }

  if (!onShowFeed) {
    return (
      <span className="min-w-0 max-w-full truncate" dir="auto" title={feedName}>
        {feedName}
      </span>
    );
  }

  return (
    <ReaderInlineActionButton
      variant="feed"
      onClick={onShowFeed}
      className="inline-block min-w-0 max-w-full text-left [overflow-wrap:anywhere]"
      title={t("article_meta_show_feed_title", { feedName })}
    >
      {t("article_meta_show_feed", { feedName })}
    </ReaderInlineActionButton>
  );
}

function MetaSeparator() {
  return (
    <span aria-hidden="true" className="text-[var(--reader-context-border)]">
      /
    </span>
  );
}
