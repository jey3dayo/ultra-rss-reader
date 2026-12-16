import type { Meta, StoryObj } from "@storybook/react-vite";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import enReader from "@/locales/en/reader.json";
import jaReader from "@/locales/ja/reader.json";
import { ArticleNotFoundStateView } from "./article-view-state";

const meta = {
  title: "Reader/Article/ArticleNotFoundStateView",
  component: ArticleNotFoundStateView,
  tags: ["autodocs"],
  args: { message: enReader.article_not_found },
  decorators: [
    (Story) => (
      <div className="flex h-80 w-full max-w-3xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ArticleNotFoundStateView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const JapaneseNarrowPane: Story = {
  args: { message: jaReader.article_not_found },
  parameters: denseNarrowViewportParameters,
  decorators: [
    (Story) => (
      <div className="w-full max-w-xs">
        <Story />
      </div>
    ),
  ],
};
