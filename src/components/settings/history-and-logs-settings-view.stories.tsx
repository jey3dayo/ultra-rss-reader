import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { type HistoryAndLogsEntryViewModel, HistoryAndLogsSettingsView } from "./history-and-logs-settings-view";
import { LogDirectorySection } from "./shared/log-directory-section";

const longUnbrokenName = "accountnamewithoutanybreaks".repeat(5);

function buildEntries(count: number): HistoryAndLogsEntryViewModel[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `2026-12-24T09:12:00+09:00-${index}`,
    recordedAt: "2026-12-24T09:12:00+09:00",
    recordedAtLabel: `Dec 24, 09:${String(index % 60).padStart(2, "0")}`,
    severity: index % 2 === 0 ? "error" : "warning",
    message: index === 0 ? `Sync failed for ${longUnbrokenName}` : `Sync failed: Network error ${index}`,
    accountName: index === 0 ? longUnbrokenName : "Demo Account",
    feedTitle: index % 3 === 0 ? longUnbrokenName : "Example Feed",
  }));
}

const actions: Pick<ComponentProps<typeof HistoryAndLogsSettingsView>, "onReload" | "onClear"> = {
  onReload: fn(),
  onClear: fn(),
};

const meta = {
  title: "Settings/Category/HistoryAndLogsSettingsView",
  component: HistoryAndLogsSettingsView,
  loaders: [loadSettingsNamespace],
  tags: ["autodocs"],
  args: {
    title: "",
    failuresHeading: "",
    description: "",
    status: "ready",
    entries: buildEntries(2),
    loadingLabel: "",
    emptyLabel: "",
    errorLabel: "",
    reloadLabel: "",
    reloading: false,
    clearLabel: "",
    clearingLabel: "",
    clearing: false,
    clearSuccessCount: 0,
    warningLabel: "",
    errorSeverityLabel: "",
    accountLabel: "",
    feedLabel: "",
    logDirectorySection: <LogDirectorySection />,
    ...actions,
  },
  render: function HistoryAndLogsPreview(args) {
    const { t } = useTranslation("settings");
    return (
      <HistoryAndLogsSettingsView
        {...args}
        title={t("history_and_logs.heading")}
        failuresHeading={t("history_and_logs.failures_heading")}
        description={t("history_and_logs.description")}
        loadingLabel={t("history_and_logs.loading")}
        emptyLabel={t("history_and_logs.empty")}
        errorLabel={t("history_and_logs.error")}
        reloadLabel={t("history_and_logs.reload")}
        clearLabel={t("history_and_logs.clear")}
        clearingLabel={t("history_and_logs.clearing")}
        warningLabel={t("history_and_logs.severity_warning")}
        errorSeverityLabel={t("history_and_logs.severity_error")}
        accountLabel={t("history_and_logs.account")}
        feedLabel={t("history_and_logs.feed")}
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
} satisfies Meta<typeof HistoryAndLogsSettingsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: {
    entries: [],
  },
};

export const LongHistory: Story = {
  args: {
    entries: buildEntries(100),
  },
};

export const Loading: Story = {
  args: {
    status: "loading",
    entries: [],
  },
};

export const LoadFailure: Story = {
  args: {
    status: "error",
    entries: [],
  },
};
