import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScrollArea } from "@/design-system";
import { fromSanitizedArticleHtml } from "@/lib/content/html";
import { ArticleContentView } from "./article-content-view";

function articleImage(name: string): string {
  return new URL(`storybook-fixtures/article/${name}`, globalThis.location?.href ?? "https://storybook.invalid/")
    .pathname;
}

const worstCaseArticleTypographyHtml = `<h1>International research briefing 📰</h1>
<h2>Nested lists and headings</h2>
<p>Intro paragraph with <strong>emphasis</strong>, a <a href="https://example.com/article">public link</a>, and inline <code>token_value</code>.</p>
<ul>
  <li>Top level with English
    <ul>
      <li>Nested item ألف باء</li>
      <li>Nested item with numbers 12,345</li>
    </ul>
  </li>
  <li>Second branch
    <ol>
      <li>Ordered nested one</li>
      <li>Ordered nested two</li>
    </ol>
  </li>
</ul>
<h3>Wide table</h3>
<table>
  <thead>
    <tr><th>Metric</th><th>Very long column value without breaks</th><th>Notes</th></tr>
  </thead>
  <tbody>
    <tr><td>Latency</td><td>very_long_table_cell_value_without_breaks_abcdefghijklmnopqrstuvwxyz_abcdefghijklmnopqrstuvwxyz</td><td>ms</td></tr>
    <tr><td>Throughput</td><td>another_extremely_long_table_cell_for_horizontal_scroll_verification_1234567890</td><td>rps</td></tr>
  </tbody>
</table>
<h3>Long preformatted line</h3>
<pre><code>const veryLongIdentifierWithoutBreaks = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz';</code></pre>
<p>longunbrokenwordwithoutanybreaks_abcdefghijklmnopqrstuvwxyz_abcdefghijklmnopqrstuvwxyz</p>
<p dir="ltr">English paragraph with explicit left-to-right direction.</p>
<p>أخبار العلوم 2026 — mixed English punctuation: 1,234.56?</p>
<p dir="rtl">דיווח מעורב: 12,345 נקודות.</p>
<blockquote>اقتباس طويل مع English tail — em dash test.</blockquote>
<p><img src="${articleImage("inline-640x360.svg")}" alt="Inline reader media"></p>`;

// FreshRSS GReader item for a GitHub Releases entry: the small avatar from <media:thumbnail>
// is appended as an enclosure figure without width/height attributes.
const freshRssGitHubReleaseHtml = `<p>Thanks to <a href="https://github.com/octocat">@octocat</a> and <a href="https://github.com/hubot">@hubot</a> for this release.</p>
<h2>What's Changed</h2>
<ul>
  <li>Fix feed refresh when the server returns 304 by <a href="https://github.com/octocat">@octocat</a></li>
  <li>Improve keyboard navigation in the article list by <a href="https://github.com/hubot">@hubot</a></li>
  <li>Update dependencies</li>
</ul>
<p><strong>Full Changelog</strong>: <a href="https://github.com/example/project/compare/v1.2.0...v1.3.0">v1.2.0...v1.3.0</a></p>
<figure class="enclosure"><p><img class="enclosure-thumbnail" src="${articleImage("avatar.svg")}" alt="" title="https://avatars.githubusercontent.com/u/1008324?s=60&amp;v=4" /></p></figure>`;

const largeImagesFitColumnHtml = `<p>An image wider than the column shrinks to fit.</p>
<p><img src="${articleImage("wide-1600x900.svg")}" alt="Intrinsic 1600x900"></p>
<p>Width and height attributes larger than the column also shrink and keep their aspect ratio.</p>
<p><img src="${articleImage("dimensions-1200x900.svg")}" width="12000" height="9000" alt="Attribute 12000x9000"></p>
<p>Responsive picture sources fit the column the same way.</p>
<p><picture><source srcset="${articleImage("picture-source-1800x600.svg")}" media="(min-width: 1px)"><img src="${articleImage("picture-fallback-600x200.svg")}" alt="Picture 1800x600"></picture></p>`;

const articleBodyImagePreviewHtml = `<p>Scrollable article body with multiple images. Open any image to preview it from its source rectangle.</p>
<p><img src="${articleImage("inline-1200x675.svg")}" alt="First inline image"></p>
<p>${"The preview fits within the viewport and returns to this article position. ".repeat(6)}</p>
<p><a href="https://example.com/original-article"><img src="${articleImage("dimensions-1200x900.svg")}" alt="Linked inline image"></a></p>
<p>Linked images open the preview on plain click or Enter, and keep modifier-click and middle-click link behavior. The preview exposes an explicit original-link action.</p>
<p><img src="${articleImage("wide-1600x900.svg")}" alt="Third inline image"></p>
<p>${"Closing the preview restores focus and the article scroll position. ".repeat(8)}</p>`;

function recordArticleImagePreviewLinkOpen(href: string) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.articleImagePreviewOpenedLink = href;
  }
}

const meta = {
  title: "Reader/Article/ArticleContentView",
  component: ArticleContentView,
  tags: ["autodocs"],
  args: {
    thumbnailUrl: articleImage("thumbnail.svg"),
    contentHtml: fromSanitizedArticleHtml(
      "<p>Hello <strong>world</strong>.</p><p>This view renders only the thumbnail and sanitized article HTML.</p>",
    ),
  },
  decorators: [
    (Story) => (
      <article className="mx-auto max-w-3xl bg-background p-8">
        <Story />
      </article>
    ),
  ],
} satisfies Meta<typeof ArticleContentView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithThumbnail: Story = {};

export const TextOnly: Story = {
  args: {
    thumbnailUrl: null,
  },
};

export const OverflowContent: Story = {
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(
      "<p>Layout stress fixture.</p><table><thead><tr><th>Column</th><th>Long value</th></tr></thead><tbody><tr><td>Reader contract</td><td>very_long_table_cell_value_without_breaks_abcdefghijklmnopqrstuvwxyz_abcdefghijklmnopqrstuvwxyz</td></tr></tbody></table><pre><code>const veryLongIdentifierWithoutBreaks = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz';</code></pre><p><code>inline_identifier_without_breaks_abcdefghijklmnopqrstuvwxyz</code></p>",
    ),
  },
};

export const InlineImageMediaRail: Story = {
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(
      `<p>Text paragraphs keep a comfortable reading measure even when the reader pane is wide.</p><p><img src="${articleImage("inline-1200x675.svg")}" alt="Inline reader media"></p><p>The next paragraph returns to the text rail instead of inheriting the image width.</p>`,
    ),
  },
  decorators: [
    (Story) => (
      <article className="w-[min(100vw,1200px)] bg-background p-8">
        <Story />
      </article>
    ),
  ],
};

export const FreshRssGitHubReleaseEnclosureAvatar: Story = {
  name: "FreshRSS GitHub release with enclosure avatar",
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(freshRssGitHubReleaseHtml),
  },
};

export const LargeImagesFitColumn: Story = {
  name: "Large images fit column",
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(largeImagesFitColumnHtml),
  },
};

export const ArticleBodyImagePreview: Story = {
  name: "Article body image preview (multi-image, linked, scrollable)",
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(articleBodyImagePreviewHtml),
    onOpenImageLink: recordArticleImagePreviewLinkOpen,
  },
  decorators: [
    (Story) => (
      <ScrollArea
        className="mx-auto h-[min(70vh,560px)] w-full max-w-3xl"
        contentClassName="bg-background p-8"
        data-testid="article-image-preview-story-scroll"
      >
        <article className="text-foreground">
          <Story />
        </article>
      </ScrollArea>
    ),
  ],
};

export const ProsePlaintextBidiContract: Story = {
  name: "Prose plaintext bidi contract",
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(
      '<div dir="rtl"><p data-testid="article-content-dir-wrapper-paragraph">English</p></div><p data-testid="article-content-plain-paragraph">Plain English</p>',
    ),
  },
  decorators: [
    (Story) => (
      <article
        className="mx-auto max-w-3xl bg-background p-8 text-foreground"
        data-testid="article-content-dir-bidi-contract"
      >
        <Story />
      </article>
    ),
  ],
};

export const WorstCaseArticleTypography: Story = {
  name: "Break UI / Worst-case typography (720px)",
  args: {
    thumbnailUrl: null,
    contentHtml: fromSanitizedArticleHtml(worstCaseArticleTypographyHtml),
  },
  decorators: [
    (Story) => (
      <article
        className="box-border w-full max-w-[720px] bg-background p-8 text-foreground"
        data-testid="article-content-worst-case-typography"
      >
        <Story />
      </article>
    ),
  ],
};
