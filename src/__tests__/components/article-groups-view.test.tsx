import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { sampleArticles } from "@tests/helpers/fixtures";
import { getTestResizeObservers } from "@tests/setup";
import { useRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { ArticleGroupsView, type ArticleGroupsViewGroup } from "@/components/reader/article-groups-view";
import {
  ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX,
  ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT,
} from "@/components/reader/article-list-window";
import * as articleListItemPresentation from "@/lib/articles/article-list-item-presentation";

function makeLongGroups(itemCount: number, selectedIndex: number): ArticleGroupsViewGroup[] {
  return [
    {
      id: "article-list",
      label: "Articles",
      showLabel: false,
      items: Array.from({ length: itemCount }, (_, index) => ({
        article: { ...sampleArticles[0], id: `long-${index}`, title: `Long article ${index}` },
        feedName: "Tech Blog",
        isSelected: index === selectedIndex,
        isRecentlyRead: false,
      })),
    },
  ];
}

function WindowedGroupsView({ groups }: { groups: ArticleGroupsViewGroup[] }) {
  const scrollElementRef = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={scrollElementRef} data-testid="scroll-element">
      <ArticleGroupsView
        groups={groups}
        isActivePane
        dimArchived="true"
        textPreview="true"
        imagePreviews="off"
        selectionStyle="modern"
        onSelectArticle={vi.fn()}
        scrollElementRef={scrollElementRef}
      />
    </div>
  );
}

function reportRowHeights(options: HTMLElement[], height: number) {
  const entries = options.flatMap((option) =>
    option.parentElement
      ? [
          {
            target: option.parentElement,
            contentRect: new DOMRectReadOnly(0, 0, 0, height),
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          },
        ]
      : [],
  );
  const observesRows = (observe: () => void) => {
    const calls: readonly unknown[][] = vi.mocked(observe).mock.calls;
    return calls.some(([target]) => target === entries[0]?.target);
  };
  act(() => {
    for (const observer of getTestResizeObservers()) {
      if (observesRows(observer.observe)) {
        observer.flush(entries);
      }
    }
  });
}

describe("ArticleGroupsView", () => {
  it("does not rerender non-selected rows when the active pane changes", () => {
    const renderCounter = vi.spyOn(articleListItemPresentation, "resolveArticleListItemPresentation");
    const onSelectArticle = vi.fn();
    const groups = [
      {
        id: "article-list",
        label: "Articles",
        showLabel: false,
        items: [
          {
            article: sampleArticles[0],
            feedName: "Tech Blog",
            isSelected: true,
            isRecentlyRead: false,
          },
          {
            article: sampleArticles[1],
            feedName: "Tech Blog",
            isSelected: false,
            isRecentlyRead: false,
          },
          {
            article: sampleArticles[2],
            feedName: "News",
            isSelected: false,
            isRecentlyRead: false,
          },
        ],
      },
    ];
    const countRenders = (title: string) => renderCounter.mock.calls.filter(([input]) => input.title === title).length;

    try {
      const { rerender } = render(
        <ArticleGroupsView
          groups={groups}
          isActivePane
          dimArchived="true"
          textPreview="true"
          imagePreviews="off"
          selectionStyle="modern"
          onSelectArticle={onSelectArticle}
        />,
      );

      expect(countRenders("First Article")).toBe(1);
      expect(countRenders("Second Article")).toBe(1);
      expect(countRenders("Foldered FreshRSS Article")).toBe(1);

      rerender(
        <ArticleGroupsView
          groups={groups}
          isActivePane={false}
          dimArchived="true"
          textPreview="true"
          imagePreviews="off"
          selectionStyle="modern"
          onSelectArticle={onSelectArticle}
        />,
      );

      expect(countRenders("First Article")).toBe(2);
      expect(countRenders("Second Article")).toBe(1);
      expect(countRenders("Foldered FreshRSS Article")).toBe(1);
    } finally {
      renderCounter.mockRestore();
    }
  });

  it("renders group headers and article items, preserving selection state", async () => {
    const user = userEvent.setup();
    const onSelectArticle = vi.fn();

    render(
      <ArticleGroupsView
        groups={[
          {
            id: "tech-blog",
            label: "Tech Blog",
            showLabel: true,
            items: [
              {
                article: sampleArticles[0],
                feedName: "Tech Blog",
                isSelected: false,
                isRecentlyRead: false,
              },
              {
                article: sampleArticles[1],
                feedName: "Tech Blog",
                isSelected: true,
                isRecentlyRead: true,
              },
            ],
          },
        ]}
        isActivePane
        dimArchived="true"
        textPreview="true"
        imagePreviews="off"
        selectionStyle="modern"
        onSelectArticle={onSelectArticle}
        renderRow={({ articleId, content }) => <div data-testid={`row-${articleId}`}>{content}</div>}
      />,
    );

    const headings = screen.getAllByText("Tech Blog");
    expect(headings.length).toBeGreaterThan(0);
    expect(headings[0]).toHaveClass("system-micro", "text-foreground-soft");
    expect(headings[0].parentElement).toHaveClass("sticky", "top-0", "z-10", "h-7");
    expect(headings[0].parentElement).not.toHaveClass(
      "bg-[color-mix(in_srgb,var(--background)_64%,var(--surface-2)_36%)]",
    );
    expect(headings[0].parentElement).not.toHaveClass("border-b");
    expect(headings[0]).not.toHaveClass("rounded-sm");
    expect(headings[0]).not.toHaveClass("bg-[color-mix(in_srgb,var(--background)_70%,var(--surface-2)_30%)]");
    expect(screen.getByRole("option", { name: /Second Article/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId(`row-${sampleArticles[0].id}`)).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: /First Article/i }));

    expect(onSelectArticle).toHaveBeenCalledWith(sampleArticles[0].id);
  });

  it("omits the group heading when the group is configured without one", () => {
    render(
      <ArticleGroupsView
        groups={[
          {
            id: "ungrouped",
            label: "Unused",
            showLabel: false,
            items: [
              {
                article: sampleArticles[0],
                feedName: undefined,
                isSelected: false,
                isRecentlyRead: false,
              },
            ],
          },
        ]}
        isActivePane
        dimArchived="true"
        textPreview="false"
        imagePreviews="off"
        selectionStyle="classic"
        onSelectArticle={vi.fn()}
        renderRow={({ content }) => content}
      />,
    );

    expect(screen.queryByText("Unused")).not.toBeInTheDocument();
  });

  it("keeps the first, selected and neighboring rows mounted when a long list is windowed", () => {
    const itemCount = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 300;
    const selectedIndex = Math.floor(itemCount * 0.75);

    render(<WindowedGroupsView groups={makeLongGroups(itemCount, selectedIndex)} />);

    const options = screen.getAllByRole("option");
    expect(options.length).toBeLessThan(itemCount / 2);
    for (const index of [0, selectedIndex - 1, selectedIndex, selectedIndex + 1]) {
      expect(screen.getByRole("option", { name: new RegExp(`Long article ${index}\\b`) })).toBeInTheDocument();
    }
    expect(screen.queryByRole("option", { name: /Long article 100\b/ })).not.toBeInTheDocument();
    const selected = screen.getByRole("option", { name: new RegExp(`Long article ${selectedIndex}\\b`) });
    expect(selected).toHaveAttribute("aria-posinset", String(selectedIndex + 1));
    expect(selected).toHaveAttribute("aria-setsize", String(itemCount));
  });

  it("follows the scroll position of a list that is already long when it mounts", () => {
    const itemCount = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 300;
    render(<WindowedGroupsView groups={makeLongGroups(itemCount, -1)} />);
    const scrollElement = screen.getByTestId("scroll-element");
    const lastRow = new RegExp(`Long article ${itemCount - 1}\\b`);
    expect(screen.queryByRole("option", { name: lastRow })).not.toBeInTheDocument();

    scrollElement.scrollTop = itemCount * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
    fireEvent.scroll(scrollElement);

    expect(screen.getByRole("option", { name: lastRow })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Long article 0\b/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Long article 20\b/ })).not.toBeInTheDocument();
  });

  it("renders the rows a scroll brings into view before the scroll event returns", () => {
    const itemCount = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 300;
    render(<WindowedGroupsView groups={makeLongGroups(itemCount, -1)} />);
    const scrollElement = screen.getByTestId("scroll-element");
    const lastRow = new RegExp(`Long article ${itemCount - 1}\\b`);
    let isRenderedWithinEvent = false;

    act(() => {
      scrollElement.scrollTop = itemCount * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
      scrollElement.dispatchEvent(new Event("scroll"));
      isRenderedWithinEvent = screen.queryByRole("option", { name: lastRow }) !== null;
    });

    expect(isRenderedWithinEvent).toBe(true);
  });

  it("fills the viewport without a scroll event when rendered rows measure shorter than estimated", () => {
    const itemCount = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 300;
    render(<WindowedGroupsView groups={makeLongGroups(itemCount, -1)} />);
    const scrollElement = screen.getByTestId("scroll-element");
    Object.defineProperty(scrollElement, "clientHeight", { value: 6 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX });
    const firstRow = screen.getByRole("option", { name: /Long article 0\b/ });
    reportRowHeights(screen.getAllByRole("option"), ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX);
    scrollElement.scrollTop = 20 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
    fireEvent.scroll(scrollElement);
    const rowBelowEstimatedWindow = /Long article 45\b/;
    expect(screen.queryByRole("option", { name: rowBelowEstimatedWindow })).not.toBeInTheDocument();

    reportRowHeights(
      screen.getAllByRole("option").filter((option) => option !== firstRow),
      ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX / 8,
    );

    expect(screen.getByRole("option", { name: rowBelowEstimatedWindow })).toBeInTheDocument();
  });

  it("measures rows in the commit that renders them, without waiting for the resize observer", () => {
    const measuredHeight = ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX / 8;
    const getBoundingClientRect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 0, measuredHeight));
    try {
      const itemCount = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 300;
      render(<WindowedGroupsView groups={makeLongGroups(itemCount, -1)} />);
      const scrollElement = screen.getByTestId("scroll-element");
      const scrollTop = 20 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;

      scrollElement.scrollTop = scrollTop;
      fireEvent.scroll(scrollElement);

      const rowAtScrollTop = new RegExp(`Long article ${scrollTop / measuredHeight}\\b`);
      expect(screen.getByRole("option", { name: rowAtScrollTop })).toBeInTheDocument();
    } finally {
      getBoundingClientRect.mockRestore();
    }
  });

  it("stays at the end when rows rendered there measure taller, but does not follow rows appended afterwards", () => {
    const itemCount = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 300;
    const viewportHeight = 6 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
    const { rerender } = render(<WindowedGroupsView groups={makeLongGroups(itemCount, -1)} />);
    const scrollElement = screen.getByTestId("scroll-element");
    const layOut = (scrollHeight: number) => {
      Object.defineProperty(scrollElement, "scrollHeight", { configurable: true, value: scrollHeight });
      Object.defineProperty(scrollElement, "clientHeight", { configurable: true, value: viewportHeight });
    };
    const firstRow = screen.getByRole("option", { name: /Long article 0\b/ });
    const rowsExceptFirst = () => screen.getAllByRole("option").filter((option) => option !== firstRow);
    reportRowHeights(screen.getAllByRole("option"), ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX);
    const estimatedHeight = itemCount * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
    layOut(estimatedHeight);
    scrollElement.scrollTop = estimatedHeight - viewportHeight;
    fireEvent.scroll(scrollElement);

    const measuredHeight = estimatedHeight + 40 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
    layOut(measuredHeight);
    reportRowHeights(rowsExceptFirst(), 2 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX);

    expect(scrollElement.scrollTop).toBe(measuredHeight - viewportHeight);

    const appendedHeight = measuredHeight + 50 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX;
    layOut(appendedHeight);
    rerender(<WindowedGroupsView groups={makeLongGroups(itemCount + 50, -1)} />);
    reportRowHeights(rowsExceptFirst(), 3 * ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX);

    expect(scrollElement.scrollTop).toBeLessThan(appendedHeight - viewportHeight);
  });

  it("renders every row without set-size attributes when the list is at or below the window threshold", () => {
    render(<WindowedGroupsView groups={makeLongGroups(ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT, 150)} />);

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT);
    for (const option of options) {
      expect(option).not.toHaveAttribute("aria-setsize");
      expect(option).not.toHaveAttribute("aria-posinset");
    }
  });
});
