import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SettingsModal } from "@/components/settings/settings-modal";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { buildSettingsSearchItems, getSettingsSearchActionTarget } from "@/lib/settings/settings-search-catalog";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

describe("SyncSettings", () => {
  beforeEach(async () => {
    await loadI18nResourceNamespace(i18n, "settings");
    await i18n.changeLanguage("ja");
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true, pendingPreferenceSaves: 0, failedPreferenceSaveKeys: [] });
    setupTauriMocks();
  });

  afterEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState(usePreferencesStore.getInitialState());
    await i18n.changeLanguage("en");
  });

  it("places 同期 immediately before データ in settings navigation and renders its heading when selected", async () => {
    const user = userEvent.setup();
    useUiStore.getState().openSettings("general");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const dialog = await screen.findByRole("dialog", { name: "環境設定" });
    const nav = within(dialog).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent);
    const syncIndex = labels.indexOf("同期");

    expect(syncIndex).toBeGreaterThan(-1);
    expect(labels[syncIndex + 1]).toBe("データ");

    await user.click(within(nav).getByRole("button", { name: "同期" }));

    expect(within(dialog).getByRole("heading", { name: "同期" })).toBeInTheDocument();
    expect(
      within(dialog).getByText("同期フォルダとファイルを使った端末間の引き継ぎを管理します。"),
    ).toBeInTheDocument();
  });

  it("renders English Sync heading and subtitle when selected", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    useUiStore.getState().openSettings("general");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    const nav = within(dialog).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent);
    const syncIndex = labels.indexOf("Sync");

    expect(syncIndex).toBeGreaterThan(-1);
    expect(labels[syncIndex + 1]).toBe("Data");

    await user.click(within(nav).getByRole("button", { name: "Sync" }));

    expect(within(dialog).getByRole("heading", { name: "Sync" })).toBeInTheDocument();
    expect(
      within(dialog).getByText("Manage cross-device transfer through sync folders and files."),
    ).toBeInTheDocument();
  });

  it("retains the target account id on openSettings('sync', accountId) and clears it on category switch or close", () => {
    useUiStore.getState().openSettings("sync", "acc-2");

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: "acc-2",
      settingsLabelsAccountId: null,
      settingsAccountId: null,
    });

    useUiStore.getState().setSettingsCategory("data");
    expect(useUiStore.getState().settingsSyncAccountId).toBeNull();

    useUiStore.getState().openSettings("sync", "acc-3");
    expect(useUiStore.getState().settingsSyncAccountId).toBe("acc-3");

    useUiStore.getState().closeSettings();
    expect(useUiStore.getState().settingsSyncAccountId).toBeNull();
  });

  it("registers the sync category entry in the settings search catalog with sync folder synonyms", () => {
    expect(getSettingsSearchActionTarget("setting:sync")).toEqual({
      id: "sync",
      category: "sync",
    });

    const items = buildSettingsSearchItems(i18n.getFixedT("ja", "settings"));
    const syncItem = items.find((item) => item.id === "setting:sync");

    expect(syncItem).toEqual({
      id: "setting:sync",
      label: "同期",
      keywords: expect.arrayContaining(["sync folder", "同期フォルダ"]),
    });
  });
});
