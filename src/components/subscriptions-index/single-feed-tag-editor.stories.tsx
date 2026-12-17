import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import { useRef, useState } from "react";
import { expect, within } from "storybook/test";
import { addFeedTagLinksArgs, createFeedTagArgs } from "@/api/schemas";
import type { FeedTagDto } from "@/api/tauri-commands";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import { Button } from "@/design-system";
import { useFeedTags } from "@/hooks/use-feed-tags";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { parseWithSchema } from "@/schemas/parse";
import { SingleFeedTagEditor } from "./single-feed-tag-editor";

type Scenario = "empty" | "assigned-and-available" | "unavailable";
type StoryProps = { scenario: Scenario };

const feed = { account_id: "story-account", id: "story-feed", title: "週末に読みたい技術とデザインの記事" };

function setupFeedTags(scenario: Scenario) {
  let tags: FeedTagDto[] =
    scenario === "assigned-and-available"
      ? [
          { id: "design", account_id: feed.account_id, name: "デザイン", feed_ids: [feed.id] },
          {
            id: "long",
            account_id: feed.account_id,
            name: "LongUnbrokenSubscriptionTagForNarrowScreens",
            feed_ids: [],
          },
        ]
      : [];
  const restore = installStoryRuntimeTauriInternals();
  mockIPC((command, payload) => {
    if (command === "list_feed_tags") {
      if (scenario === "unavailable") throw { type: "UserVisible", message: "Story fixture unavailable" };
      return tags;
    }
    if (command === "create_feed_tag") {
      const { accountId, name } = parseWithSchema(createFeedTagArgs, payload);
      const tag = { id: `story-tag-${tags.length}`, account_id: accountId, name, feed_ids: [] };
      tags = [...tags, tag];
      return tag;
    }
    if (command === "add_feed_tag_links" || command === "remove_feed_tag_links") {
      const { tagIds, feedIds } = parseWithSchema(addFeedTagLinksArgs, payload);
      const add = command === "add_feed_tag_links";
      tags = tags.map((tag) =>
        tagIds.includes(tag.id)
          ? {
              ...tag,
              feed_ids: add
                ? [...new Set([...tag.feed_ids, ...feedIds])]
                : tag.feed_ids.filter((id) => !feedIds.includes(id)),
            }
          : tag,
      );
      return null;
    }
    throw new Error(`Unhandled story command: ${command}`);
  });
  return restore;
}

function EditorStory() {
  const [open, setOpen] = useState(true);
  const button = useRef<HTMLButtonElement>(null);
  const query = useFeedTags(feed.account_id);
  return (
    <>
      <Button ref={button} type="button" onClick={() => setOpen(true)}>
        {i18n.t("reader:feed_tags.edit")}
      </Button>
      {open ? (
        <SingleFeedTagEditor
          feed={feed}
          query={query}
          isTargetActive={() => true}
          close={() => setOpen(false)}
          getReturnFocus={() => button.current}
        />
      ) : null}
    </>
  );
}

const meta = {
  title: "Subscriptions/Dialogs/SingleFeedTagEditor",
  component: EditorStory,
  tags: ["autodocs"],
  parameters: { docs: { story: { inline: false, height: "500px" } } },
  args: { scenario: "empty" },
  beforeEach: async ({ args }) => {
    await loadI18nResourceNamespace(i18n, "subscriptions");
    return setupFeedTags(args.scenario);
  },
  render: () => (
    <StoryQueryClientProvider>
      <EditorStory />
    </StoryQueryClientProvider>
  ),
} satisfies Meta<StoryProps>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FirstTag: Story = {
  play: async ({ canvasElement }) => {
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    await expect(await dialog.findByRole("textbox")).toBeVisible();
  },
};

export const AssignedAndAvailable: Story = {
  args: { scenario: "assigned-and-available" },
  play: async ({ canvasElement }) => {
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    const checkboxes = await dialog.findAllByRole("checkbox");
    await expect(checkboxes[0]).toBeChecked();
    await expect(checkboxes[1]).not.toBeChecked();
  },
};

export const LoadFailure: Story = {
  args: { scenario: "unavailable" },
  play: async ({ canvasElement }) => {
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    await expect(await dialog.findByRole("button", { name: i18n.t("subscriptions:feed_tags.retry") })).toBeVisible();
    await expect(dialog.queryByRole("textbox")).not.toBeInTheDocument();
  },
};
