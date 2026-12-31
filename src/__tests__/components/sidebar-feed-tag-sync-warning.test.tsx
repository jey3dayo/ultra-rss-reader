import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { createRef, type RefObject } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { SidebarAccountSection } from "@/components/reader/sidebar-account-section";
import { STORAGE_KEYS } from "@/constants/storage";
import i18n from "@/lib/i18n";
import { useFeedTagSyncWarningStore } from "@/stores/feed-tag-sync-warning-store";
import { useUiStore } from "@/stores/ui-store";

function createProps(accounts: ReturnType<typeof createSampleAccounts>, selectedAccountId: string) {
  const itemRefs: RefObject<Array<HTMLButtonElement | null>> = { current: [] };
  return {
    containerRef: createRef<HTMLDivElement>(),
    title: "Ultra RSS",
    lastSyncedLabel: "Not synced yet",
    accounts,
    accountStatusLabels: {},
    selectedAccountId,
    isExpanded: false,
    menuId: "account-menu",
    menuLabel: "Accounts",
    triggerRef: createRef<HTMLButtonElement>(),
    itemRefs,
    onToggle: vi.fn(),
    onSelectAccount: vi.fn(),
    onClose: vi.fn(),
  };
}

function renderSection(accounts: ReturnType<typeof createSampleAccounts>, selectedAccountId = "acc-1") {
  const { wrapper } = createQueryWrapper();
  const props = createProps(accounts, selectedAccountId);
  const renderTree = (nextAccounts: ReturnType<typeof createSampleAccounts>) => (
    <SidebarAccountSection {...props} accounts={nextAccounts} />
  );
  const view = render(renderTree(accounts), { wrapper });
  return {
    ...view,
    rerenderAccounts: (nextAccounts: ReturnType<typeof createSampleAccounts>) =>
      view.rerender(renderTree(nextAccounts)),
  };
}

describe("SidebarAccountSection feed tag sync warning", () => {
  beforeEach(() => {
    useFeedTagSyncWarningStore.setState({ accountIds: new Set(), globalWarning: false });
    useUiStore.setState(useUiStore.getInitialState());
    setupTauriMocks();
  });

  it("shows the warning after remount and opens Sync settings for the warned account regardless of selection", async () => {
    const user = userEvent.setup();
    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");

    const first = renderSection(createSampleAccounts(), "acc-1");
    const warning = screen.getByRole("button", { name: /Feed tags failed to sync for FreshRSS/i });
    expect(warning).toBeVisible();
    expect(screen.queryByRole("button", { name: /Feed tags failed to sync for Local/i })).not.toBeInTheDocument();
    first.unmount();

    renderSection(createSampleAccounts(), "acc-1");
    const remountedWarning = screen.getByRole("button", { name: /Feed tags failed to sync for FreshRSS/i });
    await user.click(remountedWarning);

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: "acc-2",
    });
  });

  it("shows the warning copy in Japanese", async () => {
    await i18n.changeLanguage("ja");
    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");

    renderSection(createSampleAccounts(), "acc-1");

    expect(screen.getByRole("button", { name: /「FreshRSS」のフィードタグの同期に失敗しました/ })).toBeVisible();
  });

  it("hides the warning when the account is deleted and removes its persistent state", () => {
    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");
    const accounts = createSampleAccounts();
    const view = renderSection(accounts, "acc-1");
    expect(screen.getByRole("button", { name: /Feed tags failed to sync for FreshRSS/i })).toBeVisible();

    view.rerenderAccounts([accounts[0]]);
    expect(screen.queryByRole("button", { name: /Feed tags failed to sync for FreshRSS/i })).not.toBeInTheDocument();

    useUiStore.getState().handleAccountDeleted("acc-2", ["acc-1"]);

    expect(useFeedTagSyncWarningStore.getState().accountIds.has("acc-2")).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();
  });

  it("shows a global warning outside account rows and opens Sync settings without an account", async () => {
    const user = userEvent.setup();
    useFeedTagSyncWarningStore.getState().markGlobalUnresolved();

    const first = renderSection(createSampleAccounts(), "acc-1");
    const warning = screen.getByRole("button", {
      name: "Feed tags failed to sync — Open Sync and data to check your sync settings and try again.",
    });
    expect(warning).toBeVisible();
    expect(warning.textContent).not.toMatch(/FreshRSS|Local/);
    expect(screen.queryByRole("button", { name: /Feed tags failed to sync for/i })).not.toBeInTheDocument();
    first.unmount();

    renderSection(createSampleAccounts(), "acc-1");
    const remountedWarning = screen.getByRole("button", {
      name: "Feed tags failed to sync — Open Sync and data to check your sync settings and try again.",
    });
    await user.click(remountedWarning);

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: null,
    });
  });

  it("keeps the global warning separate from per-account warnings", async () => {
    const user = userEvent.setup();
    useFeedTagSyncWarningStore.getState().markGlobalUnresolved();
    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");

    renderSection(createSampleAccounts(), "acc-1");
    const globalWarning = screen.getByRole("button", { name: /^Feed tags failed to sync — / });
    const accountWarning = screen.getByRole("button", { name: /Feed tags failed to sync for FreshRSS/i });
    expect(globalWarning).toBeVisible();
    expect(accountWarning).toBeVisible();

    await user.click(accountWarning);
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: "acc-2",
    });

    useUiStore.setState(useUiStore.getInitialState());
    await user.click(globalWarning);
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: null,
    });
  });

  it("shows the global warning copy in Japanese without account attribution", async () => {
    await i18n.changeLanguage("ja");
    useFeedTagSyncWarningStore.getState().markGlobalUnresolved();

    renderSection(createSampleAccounts(), "acc-1");

    expect(
      screen.getByRole("button", {
        name: "フィードタグの同期に失敗しました — 同期とデータを開いて、同期設定を確認してください",
      }),
    ).toBeVisible();
  });
});
