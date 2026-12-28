import type { Meta, StoryObj } from "@storybook/react-vite";
import type { MouseEvent } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { TooltipProvider } from "@/design-system";
import enReader from "@/locales/en/reader.json";
import jaReader from "@/locales/ja/reader.json";
import { ArticleShareMenu } from "./article-share-menu";

function shareLabels(reader: typeof enReader | typeof jaReader) {
  return {
    share: reader.share,
    copyLink: reader.copy_link,
    copyTitleAndLink: reader.copy_title_and_link,
    copyMarkdownLink: reader.copy_markdown_link,
    openInExternalBrowser: reader.open_in_external_browser,
    addToReadingList: reader.add_to_reading_list,
    addedToReadingList: reader.added_to_reading_list,
    shareViaEmail: reader.share_via_email,
    linkCopied: reader.link_copied,
  };
}

function preventExternalShare(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('[role="menuitem"]')) {
    event.preventDefault();
    event.stopPropagation();
  }
}

const meta = {
  title: "Reader/Menu/ArticleShareMenu",
  component: ArticleShareMenu,
  tags: ["autodocs"],
  args: {
    article: {
      id: "article-1",
      feed_id: "feed-1",
      title: "Reading offline",
      content_sanitized: "<p>Save articles for the train.</p>",
      summary: null,
      url: "https://example.com/reading-offline",
      author: null,
      published_at: "2026-03-25T10:00:00Z",
      thumbnail: null,
      is_read: false,
      is_starred: false,
    },
    supportsReadingList: false,
    showToast: fn(),
    labels: shareLabels(enReader),
  },
  decorators: [
    (Story) => (
      <TooltipProvider>
        <div
          className="flex min-h-80 items-start justify-center bg-background pt-6"
          onClickCapture={preventExternalShare}
        >
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof ArticleShareMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithReadingList: Story = {
  args: { supportsReadingList: true, onOpenInExternalBrowser: fn(), labels: shareLabels(jaReader) },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: args.labels.share }));
    const page = within(canvasElement.ownerDocument.body);
    const item = await page.findByRole("menuitem", { name: args.labels.addToReadingList });
    await waitFor(() => expect(item).toBeVisible());
  },
};

export const NoArticle: Story = {
  args: { article: null },
};
