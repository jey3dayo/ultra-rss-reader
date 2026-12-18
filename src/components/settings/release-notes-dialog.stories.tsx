import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, within } from "storybook/test";
import { getReleaseHistoryArgs } from "@/api/schemas";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import { Button } from "@/design-system";
import i18n from "@/lib/i18n";
import { parseWithSchema } from "@/schemas/parse";
import { openReleaseNotes, useReleaseNotesStore } from "@/stores/release-notes-store";
import { version } from "../../../package.json";
import { ReleaseNotesDialog } from "./release-notes-dialog";

const installed = {
  version,
  body: "## Features\n- フィードのラベルを端末間で同期できるようになりました。 (#1187)\n- ラベル名を変更できます。",
};
const releases = [
  installed,
  { version: "0.65.4", body: "- 長い記事を最後に読んだ位置から再開できます。" },
  {
    version: "0.65.3",
    body: "- サイドバーを折りたたんでいるときも、キーボードから購読中のフィードやフォルダを検索できます。",
  },
  { version: "0.65.2", body: "- フィードを追加するときのプレビューを改善しました。" },
  { version: "0.65.1", body: "- 設定画面でアプリのバージョンと更新情報を確認できます。" },
];

const meta = {
  title: "Settings/Shell/ReleaseNotesDialog",
  component: ReleaseNotesDialog,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen", docs: { story: { inline: false, height: "640px" } } },
  beforeEach: ({ parameters }) => {
    const restoreRuntime = installStoryRuntimeTauriInternals();
    const previous = useReleaseNotesStore.getState();
    const flag = "__URR_MICROSOFT_STORE_BUILD__";
    const original = Object.getOwnPropertyDescriptor(window, flag);
    Object.defineProperty(window, flag, { configurable: true, value: Boolean(parameters.store) });
    let failOnce = parameters.loadFailure;
    mockIPC((command, payload) => {
      if (command === "get_release_notes") return { body: installed.body };
      if (command === "plugin:opener|open_url") return null;
      if (command !== "get_release_history") throw new Error(`Unhandled story command: ${command}`);
      if (failOnce) {
        failOnce = false;
        throw { type: "Retryable", message: "Network unavailable" };
      }
      const { page } = parseWithSchema(getReleaseHistoryArgs, payload);
      return page === 1
        ? { releases, has_more: true }
        : { releases: [{ version: "0.65.0", body: null }], has_more: false };
    });
    openReleaseNotes(version, "history");
    return () => {
      useReleaseNotesStore.setState(previous);
      if (original) Object.defineProperty(window, flag, original);
      else Reflect.deleteProperty(window, flag);
      restoreRuntime();
    };
  },
  render: () => (
    <StoryQueryClientProvider>
      <Button onClick={() => openReleaseNotes(version, "history")}>
        {i18n.t("updater.release_notes_dialog.history")}
      </Button>
      <ReleaseNotesDialog />
    </StoryQueryClientProvider>
  ),
  play: async ({ canvasElement, parameters, userEvent }) => {
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    if (parameters.loadFailure) await expect(await dialog.findByRole("alert")).toBeVisible();
    else await expect(await dialog.findByRole("button", { name: /^v0\.65\.4 / })).toBeVisible();
    const github = dialog.queryByRole("button", { name: i18n.t("updater.release_notes_dialog.open_github") });
    if (parameters.store) await expect(github).not.toBeInTheDocument();
    else await expect(github).toBeVisible();
    if (!parameters.loadFailure && !parameters.skipHistoryNavigation) {
      await userEvent.click(dialog.getByRole("button", { name: /^v0\.65\.4 / }));
      await userEvent.click(
        dialog.getByRole("button", { name: i18n.t("updater.release_notes_dialog.back_to_history") }),
      );
      await expect(
        await dialog.findByRole("heading", { name: i18n.t("updater.release_notes_dialog.history") }),
      ).toBeVisible();
    }
  },
} satisfies Meta<typeof ReleaseNotesDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Direct: Story = {};
export const Pagination: Story = { parameters: { skipHistoryNavigation: true } };
export const MicrosoftStore: Story = { parameters: { store: true } };
export const Narrow: Story = { parameters: { ...denseNarrowViewportParameters, store: true } };
export const Retry: Story = {
  parameters: { ...denseNarrowViewportParameters, store: true, loadFailure: true },
};
