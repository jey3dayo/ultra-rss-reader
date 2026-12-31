import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createModernMatchMedia } from "@tests/helpers/match-media";
import { parse } from "valibot";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { SanitizedArticleHtmlDtoSchema } from "@/api/schemas/article";
import { ArticleContentView } from "@/components/reader/article-content-view";
import articleContentViewStories from "@/components/reader/article-content-view.stories";
import { fromSanitizedArticleHtml, fromSanitizedArticleHtmlDto, type SanitizedArticleHtml } from "@/lib/content/html";

function dangerouslyBrandRawArticleHtmlForViewTest(rawHtml: string): SanitizedArticleHtml {
  return fromSanitizedArticleHtml(rawHtml);
}

describe("ArticleContentView", () => {
  afterEach(() => vi.restoreAllMocks());

  it("gives overflowing tables and code keyboard access and updates it as their size changes", () => {
    let scrollWidth = 400;
    let measure = () => {};
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => scrollWidth);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          measure = callback;
        }
        observe() {}
        disconnect() {}
      },
    );

    const { container, rerender } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtml(
          "<table><tbody><tr><td>Metrics</td></tr></tbody></table><pre>Code</pre><pre tabindex='-1'>Authored focus policy</pre>",
        )}
      />,
    );
    const table = screen.getByRole("table");
    const code = screen.getByText("Code");
    expect(table).toHaveAttribute("tabindex", "0");
    expect(code).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("Authored focus policy")).toHaveAttribute("tabindex", "-1");
    table.focus();
    expect(table).toHaveFocus();

    scrollWidth = 100;
    act(() => measure());
    expect(table).not.toHaveAttribute("tabindex");
    expect(code).not.toHaveAttribute("tabindex");
    expect(screen.getByText("Authored focus policy")).toHaveAttribute("tabindex", "-1");

    scrollWidth = 400;
    rerender(<ArticleContentView contentHtml={fromSanitizedArticleHtml("<pre>Replacement code</pre>")} />);
    expect(screen.getByText("Replacement code")).toHaveAttribute("tabindex", "0");
    expect(container.querySelector(".prose")).toHaveClass(
      "prose-pre:focus-visible:outline-2",
      "prose-table:focus-visible:outline-2",
    );
  });

  it("keeps overflow keyboard access available when ResizeObserver is unavailable", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    render(<ArticleContentView contentHtml={fromSanitizedArticleHtml("<pre>Code</pre>")} />);
    expect(screen.getByText("Code")).toHaveAttribute("tabindex", "0");
  });

  it("updates overflow keyboard access when an article image loads", () => {
    let imageLoaded = false;
    let observerDisconnected = false;
    const observedElements = new Set<Element>();
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("table") && imageLoaded ? 400 : 100;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("table") ? 200 : 100;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(target: Element) {
          observedElements.add(target);
        }
        disconnect() {
          observerDisconnected = true;
        }
      },
    );

    const { unmount } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtml(
          "<table><tbody><tr><td><img src='https://example.com/chart.png' alt='Chart' /></td></tr></tbody></table>",
        )}
      />,
    );
    const table = screen.getByRole("table");
    const tableChild = table.firstElementChild;
    const image = screen.getByRole("img", { name: "Chart" });
    if (!tableChild) throw new Error("Expected the overflowing table to have an element child");
    expect(table).not.toHaveAttribute("data-reader-horizontal-scroll-region");
    expect(table).not.toHaveAttribute("tabindex");
    imageLoaded = true;
    fireEvent.load(image);

    expect(table).toHaveAttribute("data-reader-horizontal-scroll-region", "true");
    expect(table).toHaveAttribute("tabindex", "0");
    expect(observedElements.has(table)).toBe(true);
    expect(observedElements.has(tableChild)).toBe(true);

    unmount();
    expect(observerDisconnected).toBe(true);
    fireEvent.load(image);
    expect(table).not.toHaveAttribute("data-reader-horizontal-scroll-region");
    expect(table).not.toHaveAttribute("tabindex");
  });

  it("renders a thumbnail and sanitized html content", () => {
    const { container } = render(
      <ArticleContentView
        thumbnailUrl="https://example.com/thumbnail.png"
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized: "<p>Hello <strong>world</strong> <a href='https://example.com'>link</a></p>",
        })}
      />,
    );

    const thumbnail = screen.getByAltText("");
    expect(thumbnail).toHaveAttribute("src", "https://example.com/thumbnail.png");
    expect(thumbnail).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(thumbnail.parentElement).toHaveClass("mb-10");
    expect(thumbnail.parentElement).toHaveClass("rounded-lg", "bg-surface-1/70");
    expect(screen.getByText("Hello", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("href", "https://example.com");
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("rel", "noopener noreferrer");
    const prose = container.querySelector(".prose");
    expect(prose).not.toBeNull();
    expect(prose).toHaveClass("text-(length:--reader-article-body-size)");
    expect(prose).toHaveClass("leading-[var(--reader-article-line-height)]");
    expect(prose).toHaveClass("text-foreground");
    expect(prose).not.toHaveClass("prose-stone");
    expect(prose?.className).toContain("max-w-[var(--reader-article-measure)]");
    expect(prose?.className).toContain("max-w-[var(--reader-article-media-measure)]");
  });

  it("omits the thumbnail wrapper when no image is provided", () => {
    const { container } = render(
      <ArticleContentView contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")} />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Only text")).toBeInTheDocument();
  });

  it("renders http article thumbnails to match the sanitizer contract (docs/feed-content-privacy.md)", () => {
    const { container } = render(
      <ArticleContentView
        thumbnailUrl="http://example.com/thumbnail.png"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")}
      />,
    );

    const thumbnail = container.querySelector("img");
    expect(thumbnail).not.toBeNull();
    expect(thumbnail).toHaveAttribute("src", "http://example.com/thumbnail.png");
  });

  it("omits article thumbnails that are outside the reader image policy", () => {
    const { container, rerender } = render(
      <ArticleContentView
        thumbnailUrl="data:image/svg+xml,<svg></svg>"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")}
      />,
    );

    expect(container.querySelector("img")).toBeNull();

    rerender(
      <ArticleContentView
        thumbnailUrl="https://user:pass@example.com/thumbnail.png"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")}
      />,
    );

    expect(container.querySelector("img")).toBeNull();

    rerender(
      <ArticleContentView
        thumbnailUrl="http://user:pass@example.com/thumbnail.png"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")}
      />,
    );

    expect(container.querySelector("img")).toBeNull();

    rerender(
      <ArticleContentView
        thumbnailUrl="https://127.0.0.1/thumbnail.png"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")}
      />,
    );

    expect(container.querySelector("img")).toBeNull();

    rerender(
      <ArticleContentView
        thumbnailUrl="http://127.0.0.1/thumbnail.png"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>Only text</p>")}
      />,
    );

    expect(container.querySelector("img")).toBeNull();
  });

  it("hides a duplicated feed-name label at the start of article content", () => {
    const { container } = render(
      <ArticleContentView
        feedName="葬送のフリーレン"
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p>葬送のフリーレン</p><p>本文です</p><figure><p><img src='https://example.com/panel.png' alt='' /></p></figure>",
        })}
      />,
    );

    expect(screen.getByText("本文です")).toBeInTheDocument();
    expect(screen.getByAltText("")).toHaveAttribute("src", "https://example.com/panel.png");
    expect(container.querySelector(".prose")?.textContent?.trim()).toBe("本文です");
  });

  it("keeps the opening content when it does not duplicate the feed name", () => {
    render(
      <ArticleContentView
        feedName="葬送のフリーレン"
        contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>第147話 英雄のいない地</p><p>本文です</p>")}
      />,
    );

    expect(screen.getByText("第147話 英雄のいない地")).toBeInTheDocument();
    expect(screen.getByText("本文です")).toBeInTheDocument();
  });

  it("hides placeholder null article bodies", () => {
    const { container, rerender } = render(
      <ArticleContentView contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("null")} />,
    );

    expect(screen.queryByText("null")).not.toBeInTheDocument();
    expect(container.querySelector(".prose")?.textContent?.trim()).toBe("");

    rerender(<ArticleContentView contentHtml={dangerouslyBrandRawArticleHtmlForViewTest("<p>null</p>")} />);

    expect(screen.queryByText("null")).not.toBeInTheDocument();
    expect(container.querySelector(".prose")?.textContent?.trim()).toBe("");
  });

  it("uses a fixture-only thumbnail in storybook", () => {
    expect(articleContentViewStories.args?.thumbnailUrl).toBeTruthy();
    expect(articleContentViewStories.args?.thumbnailUrl).not.toMatch(/^https?:\/\//);
  });

  it("brands article content from the sanitized backend DTO boundary", () => {
    const sanitizedDto = {
      content_sanitized: "<p data-source='rust-sanitizer'>Safe <em>content</em></p>",
    };

    expect(fromSanitizedArticleHtmlDto(sanitizedDto)).toBe(sanitizedDto.content_sanitized);
  });

  it("keeps the sanitized HTML brand boundary tied to the runtime DTO schema", () => {
    const articleDto = parse(SanitizedArticleHtmlDtoSchema, {
      content_sanitized: "<p data-source='rust-sanitizer'>Safe <em>content</em></p>",
    });

    expect(fromSanitizedArticleHtmlDto(articleDto)).toBe(articleDto.content_sanitized);
    expect(() => parse(SanitizedArticleHtmlDtoSchema, { content: "<p>Raw body</p>" })).toThrow();
    expect(() => parse(SanitizedArticleHtmlDtoSchema, { content_sanitized: null })).toThrow();
  });

  it("rejects raw string content at the view prop type boundary", () => {
    const unsafeProps: Parameters<typeof ArticleContentView>[0] = {
      // @ts-expect-error ArticleContentView only accepts SanitizedArticleHtml, not arbitrary strings.
      contentHtml: "<p>Raw unsanitized body</p>",
    };

    expect(unsafeProps.contentHtml).toBe("<p>Raw unsanitized body</p>");
  });

  it("keeps the legacy raw string brand helper isolated for explicit local tests", () => {
    const sanitizedHtml = "<p data-source='rust-sanitizer'>Safe <em>content</em></p>";

    expect(dangerouslyBrandRawArticleHtmlForViewTest(sanitizedHtml)).toBe(sanitizedHtml);
  });

  it("does not re-sanitize content at the React danger boundary", () => {
    const rustSanitizedHtml = dangerouslyBrandRawArticleHtmlForViewTest(
      "<p>Safe body</p><a href='https://example.com/article' rel='noopener noreferrer'>Read more</a>",
    );

    const { container } = render(<ArticleContentView contentHtml={rustSanitizedHtml} />);

    expect(screen.getByText("Safe body")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read more" })).toHaveAttribute("href", "https://example.com/article");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("[onclick]")).toBeNull();
  });

  it("keeps tables and code blocks inside the reader content layout", () => {
    const { container } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p>Metrics</p><table><thead><tr><th>Key</th><th>Value</th></tr></thead><tbody><tr><td>very_long_metric_name_without_breaks</td><td>1234567890</td></tr></tbody></table><pre><code>const veryLongIdentifierWithoutBreaks = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz';</code></pre><p><code>inline_identifier_without_breaks</code></p>",
        })}
      />,
    );

    const prose = container.querySelector(".prose");
    expect(prose).not.toBeNull();
    expect(screen.getByText("very_long_metric_name_without_breaks")).toBeInTheDocument();
    expect(screen.getByText("const veryLongIdentifierWithoutBreaks", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("inline_identifier_without_breaks")).toBeInTheDocument();
  });

  it("renders inline images from sanitized HTML", () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p>Readable paragraph</p><p><img src='https://cdn.example.com/panel.jpg' alt='Panel'></p><figure><img src='https://cdn.example.com/figure.jpg' alt='Figure'></figure>",
        })}
      />,
    );

    expect(screen.getByRole("img", { name: "Panel" })).toHaveAttribute("src", "https://cdn.example.com/panel.jpg");
    expect(screen.getByRole("img", { name: "Figure" })).toHaveAttribute("src", "https://cdn.example.com/figure.jpg");
  });

  it("shrinks wide body images to the column without stretching small ones to full width", () => {
    const { container } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            '<figure class="enclosure"><p><img class="enclosure-thumbnail" src="https://avatars.githubusercontent.com/u/1008324?s=60&amp;v=4" alt="" /></p></figure>',
        })}
      />,
    );

    const prose = container.querySelector(".prose");
    expect(prose).toHaveClass("prose-img:max-w-full", "prose-img:h-auto");
    expect(prose).not.toHaveClass("prose-img:w-full");
  });

  it("keeps feed-supplied dir attributes on mixed-script paragraphs", () => {
    const { container } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            '<p>أخبار العلوم 2026 and English punctuation.</p><p dir="rtl">English paragraph with explicit direction.</p><blockquote>اقتباس — quote.</blockquote>',
        })}
      />,
    );

    expect(screen.getByText("أخبار العلوم 2026 and English punctuation.")).toBeInTheDocument();
    const explicitDirParagraph = container.querySelector('p[dir="rtl"]');
    expect(explicitDirParagraph).toHaveTextContent("English paragraph with explicit direction.");
    expect(explicitDirParagraph).toHaveAttribute("dir", "rtl");
  });

  it("smoke-renders a large sanitized article body with many remote images without expanding render wrappers", () => {
    const paragraphs = Array.from(
      { length: 500 },
      (_, index) =>
        `<p>Large import paragraph ${index + 1} with sanitized reader content.</p>${
          index % 10 === 0 ? `<img src="https://cdn.example.com/body-${index}.jpg" alt="Body image ${index}" />` : ""
        }`,
    ).join("");

    const { container } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized: paragraphs,
        })}
      />,
    );

    expect(container.querySelectorAll(".prose")).toHaveLength(1);
    expect(screen.getByText("Large import paragraph 1 with sanitized reader content.")).toBeInTheDocument();
    expect(screen.getByText("Large import paragraph 500 with sanitized reader content.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Body image 0" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/body-0.jpg",
    );
    expect(screen.getAllByRole("img", { name: /^Body image/ })).toHaveLength(50);
  });

  it("keeps the pre-virtualization selection and find contract on one native content surface", () => {
    const { container } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<h2>Intro</h2><p>First selectable paragraph.</p><p>Second paragraph with search term.</p>",
        })}
      />,
    );

    const prose = container.querySelector(".prose");
    expect(prose).not.toBeNull();
    expect(prose).toHaveAttribute("data-reader-content-contract", "native-contiguous-dom");
    expect(prose).toHaveAttribute("data-reader-selection-contract", "native-dom-selection");
    expect(prose).toHaveAttribute("data-reader-search-highlight-contract", "browser-find-no-inline-marks");
    expect(prose).toHaveAttribute("data-reader-scroll-anchor", "article-content");
    expect(prose).toHaveAttribute("data-reader-image-loading-contract", "lazy-native");
    expect(prose?.textContent).toBe("IntroFirst selectable paragraph.Second paragraph with search term.");
    expect(container.querySelectorAll(".prose")).toHaveLength(1);
    expect(container.querySelector("mark")).toBeNull();
    expect(container.querySelector("[data-reader-search-highlight]")).toBeNull();
  });

  it("keeps reader remote images separate from Web Preview frame behavior", () => {
    const { container } = render(
      <ArticleContentView
        thumbnailUrl="https://cdn.example.com/thumbnail.jpg"
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized: "<p>Article body</p><img src='https://cdn.example.com/body.jpg' alt='Body image' />",
        })}
      />,
    );

    expect(screen.getByAltText("")).toHaveAttribute("src", "https://cdn.example.com/thumbnail.jpg");
    expect(screen.getByRole("img", { name: "Body image" })).toHaveAttribute("src", "https://cdn.example.com/body.jpg");
    expect(screen.getByRole("img", { name: "Body image" })).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("[data-browser-webview-iframe]")).toBeNull();
  });

  it("opens each body image in a preview from its source rectangle and closes from the close button or Escape", async () => {
    const firstRect = {
      left: 100,
      top: 200,
      width: 320,
      height: 180,
      right: 420,
      bottom: 380,
      x: 100,
      y: 200,
      toJSON: () => ({}),
    };
    const secondRect = {
      left: 500,
      top: 100,
      width: 240,
      height: 240,
      right: 740,
      bottom: 340,
      x: 500,
      y: 100,
      toJSON: () => ({}),
    };

    render(
      <ArticleContentView
        thumbnailUrl="https://cdn.example.com/hero.jpg"
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p><img src='https://cdn.example.com/first.jpg' alt='First image'></p><p><img src='https://cdn.example.com/second.jpg' alt='Second image'></p>",
        })}
      />,
    );

    const firstImage = screen.getByRole("img", { name: "First image" });
    const secondImage = screen.getByRole("img", { name: "Second image" });
    const thumbnail = screen.getByAltText("");
    expect(thumbnail).not.toHaveAttribute("data-reader-image-preview-trigger");
    expect(thumbnail).not.toHaveAttribute("tabindex");
    expect(firstImage).toHaveAttribute("data-reader-image-preview-trigger", "true");
    expect(firstImage).toHaveAttribute("aria-haspopup", "dialog");
    expect(firstImage).toHaveAttribute("tabindex", "0");
    expect(firstImage).toHaveAttribute("loading", "lazy");
    expect(firstImage).toHaveAttribute("referrerpolicy", "no-referrer");
    vi.spyOn(firstImage, "getBoundingClientRect").mockReturnValue(firstRect);
    vi.spyOn(secondImage, "getBoundingClientRect").mockReturnValue(secondRect);

    fireEvent.click(firstImage);
    const firstDialog = await screen.findByRole("dialog", { name: "First image" });
    expect(within(firstDialog).getByRole("img", { name: "First image" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/first.jpg",
    );
    const firstMedia = firstDialog.querySelector<HTMLImageElement>(".article-image-preview-media");
    expect(firstMedia).not.toBeNull();
    expect(firstMedia).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(firstMedia).toHaveAttribute("loading", "lazy");
    expect(firstMedia?.style.getPropertyValue("--article-image-preview-dx")).toBe("-252px");
    expect(firstMedia?.style.getPropertyValue("--article-image-preview-dy")).toBe("-94px");
    expect(firstMedia?.style.getPropertyValue("--article-image-preview-scale")).toBe("0.328");
    expect(firstMedia?.style.getPropertyValue("--article-image-preview-rotate")).toBe("-0.922deg");
    expect(firstDialog).not.toHaveClass("motion-popup-dialog");
    expect(firstDialog).not.toHaveClass("popup-dialog-centered");

    fireEvent.click(within(firstDialog).getByRole("button", { name: "Close image preview" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(secondImage);
    const secondDialog = await screen.findByRole("dialog", { name: "Second image" });
    expect(within(secondDialog).getByRole("img", { name: "Second image" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/second.jpg",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("opens body images from the keyboard and restores source focus", async () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized: "<p><img src='https://cdn.example.com/keyboard.jpg' alt='Keyboard image'></p>",
        })}
      />,
    );

    const image = screen.getByRole("img", { name: "Keyboard image" });
    image.focus();
    expect(image).toHaveFocus();
    fireEvent.keyDown(image, { key: "Enter" });
    expect(await screen.findByRole("dialog", { name: "Keyboard image" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(image).toHaveFocus());
  });

  it("registers srcset-only and picture-source body images as preview triggers", async () => {
    const onOpenImageLink = vi.fn();
    render(
      <ArticleContentView
        onOpenImageLink={onOpenImageLink}
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<picture><source srcset='https://cdn.example.com/responsive-large.jpg 2x'><img srcset='https://cdn.example.com/responsive.jpg 1x' alt='Responsive image'></picture><picture><source srcset='https://cdn.example.com/picture-source.jpg 1x'><img src='https://cdn.example.com/picture-fallback.jpg' alt='Picture source image'></picture><p><a href='https://example.com/original'><img srcset='https://cdn.example.com/linked-responsive.jpg 1x' alt='Linked responsive image'></a></p>",
        })}
      />,
    );

    const responsiveImage = screen.getByRole("img", { name: "Responsive image" });
    const pictureSourceImage = screen.getByRole("img", { name: "Picture source image" });
    const linkedImage = screen.getByRole("img", { name: "Linked responsive image" });
    const linkedAnchor = screen.getByRole("link", { name: "Linked responsive image" });
    expect(responsiveImage).toHaveAttribute("data-reader-image-preview-trigger", "true");
    expect(responsiveImage).toHaveAttribute("tabindex", "0");
    expect(pictureSourceImage).toHaveAttribute("data-reader-image-preview-trigger", "true");
    expect(pictureSourceImage).toHaveAttribute("tabindex", "0");
    expect(linkedImage).toHaveAttribute("data-reader-image-preview-trigger", "true");
    expect(linkedAnchor).toHaveAttribute("aria-haspopup", "dialog");
    Object.defineProperty(responsiveImage, "currentSrc", {
      configurable: true,
      value: "https://cdn.example.com/responsive-large.jpg",
    });

    fireEvent.click(responsiveImage);
    const responsiveDialog = await screen.findByRole("dialog", { name: "Responsive image" });
    expect(within(responsiveDialog).getByRole("img", { name: "Responsive image" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/responsive-large.jpg",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(pictureSourceImage);
    const pictureDialog = await screen.findByRole("dialog", { name: "Picture source image" });
    const picturePreviewImage = within(pictureDialog).getByRole("img", { name: "Picture source image" });
    expect(picturePreviewImage.closest("picture")).not.toBeNull();
    expect(picturePreviewImage.closest("picture")?.querySelector("source")?.getAttribute("srcset")).toContain(
      "https://cdn.example.com/picture-source.jpg",
    );
    expect(picturePreviewImage).not.toHaveAttribute("data-reader-image-preview-trigger");
    expect(picturePreviewImage).not.toHaveAttribute("tabindex");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(linkedImage);
    const linkedDialog = await screen.findByRole("dialog", { name: "Linked responsive image" });
    expect(within(linkedDialog).getByRole("img", { name: "Linked responsive image" })).toHaveAttribute(
      "srcset",
      "https://cdn.example.com/linked-responsive.jpg 1x",
    );
    fireEvent.click(within(linkedDialog).getByRole("button", { name: "Open original link" }));
    await waitFor(() => expect(onOpenImageLink).toHaveBeenCalledWith("https://example.com/original"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("updates the preview aspect ratio when the preview image finishes loading", async () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized: "<p><img src='https://cdn.example.com/unloaded.jpg' alt='Unloaded image'></p>",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("img", { name: "Unloaded image" }));
    const dialog = await screen.findByRole("dialog", { name: "Unloaded image" });
    const previewImage = within(dialog).getByRole("img", { name: "Unloaded image" });
    expect(previewImage.style.width).toBe("976px");
    expect(previewImage.style.height).toBe("549px");
    Object.defineProperty(previewImage, "naturalWidth", { configurable: true, value: 1000 });
    Object.defineProperty(previewImage, "naturalHeight", { configurable: true, value: 2000 });
    fireEvent.load(previewImage);
    await waitFor(() => expect(previewImage.style.width).toBe("320px"));
    expect(previewImage.style.height).toBe("640px");
  });

  it("lets the browser evaluate picture source types when previewing", async () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<picture><source type='image/jxl' srcset='https://cdn.example.com/unsupported.jxl'><source type='text/html' srcset='https://cdn.example.com/not-an-image.html'><img alt='Typed responsive image'></picture><p><img src='https://cdn.example.com/fallback.jpg' alt='Typed fallback image'></p>",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("img", { name: "Typed responsive image" }));
    const typedDialog = await screen.findByRole("dialog", { name: "Typed responsive image" });
    const typedPreviewImage = within(typedDialog).getByRole("img", { name: "Typed responsive image" });
    const clonedPicture = typedPreviewImage.closest("picture");
    expect(clonedPicture).not.toBeNull();
    const clonedSources = Array.from(clonedPicture?.querySelectorAll("source") ?? []);
    expect(clonedSources).toHaveLength(2);
    expect(clonedSources[0]).toHaveAttribute("type", "image/jxl");
    expect(clonedSources[0]).toHaveAttribute("srcset", "https://cdn.example.com/unsupported.jxl");
    expect(clonedSources[1]).toHaveAttribute("type", "text/html");
    expect(clonedSources[1]).toHaveAttribute("srcset", "https://cdn.example.com/not-an-image.html");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("img", { name: "Typed fallback image" }));
    const fallbackDialog = await screen.findByRole("dialog", { name: "Typed fallback image" });
    expect(within(fallbackDialog).getByRole("img", { name: "Typed fallback image" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/fallback.jpg",
    );
  });

  it("does not register picture sources with only non-image types as preview triggers", () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<picture><source type='text/html' srcset='https://cdn.example.com/not-an-image.html'><img alt='Non-image picture'></picture>",
        })}
      />,
    );

    const image = screen.getByRole("img", { name: "Non-image picture" });
    expect(image).not.toHaveAttribute("data-reader-image-preview-trigger");
    expect(image).not.toHaveAttribute("tabindex");
  });

  it("clones img srcset sources instead of using the fallback src when currentSrc is empty", async () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p><img src='https://cdn.example.com/srcset-fallback.jpg' srcset='https://cdn.example.com/srcset-large.jpg 2x' alt='Srcset fallback image'></p>",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("img", { name: "Srcset fallback image" }));
    const dialog = await screen.findByRole("dialog", { name: "Srcset fallback image" });
    const previewImage = within(dialog).getByRole("img", { name: "Srcset fallback image" });
    expect(previewImage).toHaveAttribute("srcset", "https://cdn.example.com/srcset-large.jpg 2x");
    expect(previewImage).toHaveAttribute("src", "https://cdn.example.com/srcset-fallback.jpg");
    expect(previewImage).not.toHaveAttribute("data-reader-image-preview-trigger");
  });

  it("updates media-based picture preview triggers when the media query changes", async () => {
    const mediaQuery = createModernMatchMedia(false, "(min-width: 1000px)");
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => (query === "(min-width: 1000px)" ? mediaQuery : createModernMatchMedia(false, query))),
    );
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<picture><source media='(min-width: 1000px)' srcset='https://cdn.example.com/wide.jpg'><img alt='Media source image'></picture>",
        })}
      />,
    );

    const image = screen.getByRole("img", { name: "Media source image" });
    expect(image).not.toHaveAttribute("data-reader-image-preview-trigger");
    expect(image).not.toHaveAttribute("tabindex");

    act(() => mediaQuery.dispatch(true));
    expect(image).toHaveAttribute("data-reader-image-preview-trigger", "true");
    expect(image).toHaveAttribute("tabindex", "0");

    fireEvent.click(image);
    const dialog = await screen.findByRole("dialog", { name: "Media source image" });
    const previewImage = within(dialog).getByRole("img", { name: "Media source image" });
    const clonedSource = previewImage.closest("picture")?.querySelector("source");
    expect(clonedSource).toHaveAttribute("media", "(min-width: 1000px)");
    expect(clonedSource).toHaveAttribute("srcset", "https://cdn.example.com/wide.jpg");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    act(() => mediaQuery.dispatch(false));
    expect(image).not.toHaveAttribute("data-reader-image-preview-trigger");
    expect(image).not.toHaveAttribute("tabindex");
  });

  it("routes linked body image activation to the preview and exposes the original link action", async () => {
    const onOpenImageLink = vi.fn();
    render(
      <ArticleContentView
        onOpenImageLink={onOpenImageLink}
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p><a href='https://example.com/original'><img src='https://cdn.example.com/linked.jpg' alt='Linked image'></a></p>",
        })}
      />,
    );

    const image = screen.getByRole("img", { name: "Linked image" });
    const anchor = screen.getByRole("link", { name: "Linked image" });
    expect(image).not.toHaveAttribute("tabindex");
    expect(anchor).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(image);
    const dialog = await screen.findByRole("dialog", { name: "Linked image" });
    expect(onOpenImageLink).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Open original link" }));
    await waitFor(() => expect(onOpenImageLink).toHaveBeenCalledWith("https://example.com/original"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(anchor).toHaveFocus());

    anchor.focus();
    fireEvent.keyDown(anchor, { key: "Enter" });
    expect(await screen.findByRole("dialog", { name: "Linked image" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("focuses the preview popup itself so held Enter does not activate preview actions", async () => {
    const onOpenImageLink = vi.fn();
    render(
      <ArticleContentView
        onOpenImageLink={onOpenImageLink}
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p><a href='https://example.com/original'><img src='https://cdn.example.com/linked.jpg' alt='Linked image'></a></p><p><img src='https://cdn.example.com/plain.jpg' alt='Plain image'></p>",
        })}
      />,
    );

    const anchor = screen.getByRole("link", { name: "Linked image" });
    anchor.focus();
    fireEvent.keyDown(anchor, { key: "Enter" });
    const linkedDialog = await screen.findByRole("dialog", { name: "Linked image" });
    await waitFor(() => expect(linkedDialog).toHaveFocus());
    fireEvent.keyDown(linkedDialog, { key: "Enter", repeat: true });
    expect(onOpenImageLink).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Linked image" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const plainImage = screen.getByRole("img", { name: "Plain image" });
    plainImage.focus();
    fireEvent.keyDown(plainImage, { key: "Enter" });
    const plainDialog = await screen.findByRole("dialog", { name: "Plain image" });
    await waitFor(() => expect(plainDialog).toHaveFocus());
    fireEvent.keyDown(plainDialog, { key: "Enter", repeat: true });
    expect(screen.getByRole("dialog", { name: "Plain image" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("opens caption and multi-image links from each image via Enter and restores focus to the image or containing link", async () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p><a href='https://example.com/caption'><img src='https://cdn.example.com/caption.jpg' alt='Caption image'><span>Caption text</span></a></p><p><a href='https://example.com/gallery'><img src='https://cdn.example.com/gallery-1.jpg' alt='Gallery first'><img src='https://cdn.example.com/gallery-2.jpg' alt='Gallery second'></a></p>",
        })}
      />,
    );

    const captionImage = screen.getByRole("img", { name: "Caption image" });
    const galleryFirst = screen.getByRole("img", { name: "Gallery first" });
    const gallerySecond = screen.getByRole("img", { name: "Gallery second" });
    expect(captionImage).toHaveAttribute("tabindex", "0");
    expect(galleryFirst).toHaveAttribute("tabindex", "0");
    expect(gallerySecond).toHaveAttribute("tabindex", "0");

    captionImage.focus();
    fireEvent.keyDown(captionImage, { key: "Enter" });
    const captionDialog = await screen.findByRole("dialog", { name: "Caption image" });
    expect(within(captionDialog).getByRole("img", { name: "Caption image" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/caption.jpg",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(captionImage).toHaveFocus());

    gallerySecond.focus();
    fireEvent.keyDown(gallerySecond, { key: "Enter" });
    const galleryDialog = await screen.findByRole("dialog", { name: "Gallery second" });
    expect(within(galleryDialog).getByRole("img", { name: "Gallery second" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/gallery-2.jpg",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const galleryLink = gallerySecond.closest("a");
    expect(galleryLink).not.toBeNull();
    await waitFor(() => expect(galleryLink).toHaveFocus());
    expect(galleryFirst).not.toHaveFocus();
    expect(gallerySecond).not.toHaveFocus();
  });

  it("restores focus to the containing textless link when closing a preview opened from a non-first gallery image", async () => {
    render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            "<p><a href='https://example.com/gallery'><img src='https://cdn.example.com/gallery-1.jpg' alt='Gallery first'><img src='https://cdn.example.com/gallery-2.jpg' alt='Gallery second'></a></p>",
        })}
      />,
    );

    const galleryFirst = screen.getByRole("img", { name: "Gallery first" });
    const gallerySecond = screen.getByRole("img", { name: "Gallery second" });
    const galleryLink = gallerySecond.closest("a");
    if (!galleryLink) throw new Error("Expected the gallery images to be inside a link");

    fireEvent.click(gallerySecond);
    await screen.findByRole("dialog", { name: "Gallery second" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(galleryLink).toHaveFocus());
    expect(galleryFirst).not.toHaveFocus();
    expect(gallerySecond).not.toHaveFocus();
  });

  it("keeps reduced motion on the image preview to an opacity cross-fade without spatial movement", () => {
    const motionCss = readFileSync(join(process.cwd(), "src/styles/motion.css"), "utf8");
    const reducedMotionCss = motionCss.slice(motionCss.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reducedMotionCss).toContain(".article-image-preview-dialog");
    expect(reducedMotionCss).toContain(
      "transition: opacity var(--motion-duration-popup-exit) var(--motion-ease-standard);",
    );
    expect(reducedMotionCss).toMatch(
      /\.article-image-preview-dialog \.article-image-preview-media,[\s\S]*?transform: none;[\s\S]*?transition: none;/,
    );
    expect(reducedMotionCss).not.toMatch(/\.article-image-preview-media[^{]*\{[^}]*transform: translate/);
  });

  it("uses the reader content privacy policy for body links, images, and title tooltips", () => {
    const { container } = render(
      <ArticleContentView
        contentHtml={fromSanitizedArticleHtmlDto({
          content_sanitized:
            '<p><a href="https://user:pass@example.com/private" title="https://user:pass@example.com/private?token=raw">Credential link</a><a href="https://example.com/article" title="https://example.com/article?token=raw">Public link</a></p><img src="https://localhost/private.jpg" title="https://localhost/private.jpg?token=raw" alt="Private image"><img src="https://cdn.example.com/body.jpg" alt="Body image">',
        })}
      />,
    );

    const credentialAnchor = screen.getByText("Credential link").closest("a");
    expect(credentialAnchor).not.toBeNull();
    expect(credentialAnchor).not.toHaveAttribute("href");
    expect(credentialAnchor).toHaveAttribute("title", "External link");
    expect(screen.getByRole("link", { name: "Public link" })).toHaveAttribute("href", "https://example.com/article");
    expect(screen.getByRole("link", { name: "Public link" })).toHaveAttribute("title", "External link");
    expect(screen.getByRole("img", { name: "Private image" })).not.toHaveAttribute("src");
    expect(screen.getByRole("img", { name: "Private image" })).toHaveAttribute("title", "External image");
    expect(screen.getByRole("img", { name: "Body image" })).toHaveAttribute("src", "https://cdn.example.com/body.jpg");
    expect(container.innerHTML).not.toContain("user:pass");
    expect(container.innerHTML).not.toContain("localhost/private.jpg");
    expect(container.innerHTML).not.toContain("token=raw");
  });
});
