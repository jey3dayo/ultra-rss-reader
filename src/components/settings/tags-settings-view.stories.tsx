import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { TAG_COLOR_PRESETS } from "@/design-system";
import { TagNameCreateForm } from "./tag-name-create-form";
import { TagsSettingsView } from "./tags-settings-view";

const actions: Pick<ComponentProps<typeof TagsSettingsView>, "onEdit" | "onDelete"> = { onEdit: fn(), onDelete: fn() };

const meta = {
  title: "Settings/Category/TagsSettingsView",
  component: TagsSettingsView,
  loaders: [loadSettingsNamespace],
  tags: ["autodocs"],
  args: {
    title: "",
    feedTagsHint: "",
    savedHeading: "",
    emptyState: "",
    tags: [
      {
        id: "tag-1",
        name: "Later",
        color: TAG_COLOR_PRESETS[0],
      },
      {
        id: "tag-2",
        name: "Reference",
        color: null,
      },
    ],
    editAriaLabel: (name: string) => `Edit ${name}`,
    deleteAriaLabel: (name: string) => `Delete ${name}`,
    ...actions,
  },
  render: function TagsPreview(args) {
    const { t } = useTranslation("settings");
    return (
      <TagsSettingsView
        {...args}
        title={t("tags.heading")}
        feedTagsHint={t("tags.feed_tags_hint")}
        savedHeading={t("tags.saved")}
        emptyState={t("tags.empty_state")}
      />
    );
  },
  decorators: [
    (Story) => (
      <div className="h-[640px] w-full max-w-[760px] bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TagsSettingsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: {
    tags: [],
  },
};

export const TagsUnavailable: Story = {
  args: {
    ...Empty.args,
    loadFailureState: "Tags unavailable.",
  },
};

export const ReorderFailure: Story = {
  args: {
    reorderFailure: { message: "Tag list is out of date. Try again.", orderedIds: ["tag-2", "tag-1"] },
    onRetryReorder: fn(),
  },
};

export const WithCreateForm: Story = {
  render: function TagsWithCreateFormPreview(args) {
    const { t } = useTranslation("settings");
    return (
      <TagsSettingsView
        {...args}
        title={t("tags.heading")}
        feedTagsHint={t("tags.feed_tags_hint")}
        savedHeading={t("tags.saved")}
        emptyState={t("tags.empty_state")}
        createForm={
          <TagNameCreateForm
            label={t("tags.new_name")}
            pending={false}
            disabled={false}
            validate={() => null}
            onCreate={async () => undefined}
          />
        }
      />
    );
  },
};
