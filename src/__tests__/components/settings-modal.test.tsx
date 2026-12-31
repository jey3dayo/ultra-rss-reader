import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import { holdToConfirmRealTime } from "@tests/helpers/hold-to-confirm";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AppConfirmDialog } from "@/components/app-confirm-dialog";
import { ActionsSettings } from "@/components/settings/actions-settings";
import { ReadingSettings } from "@/components/settings/reading-settings";
import { SettingsModal } from "@/components/settings/settings-modal";
import type { SettingsModalViewProps } from "@/components/settings/settings-modal-view";
import { MUTE_KEYWORD_QUERY_KEY } from "@/hooks/use-mute-keywords";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/constants", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/constants")>()),
  MOTION_HOLD_CONFIRM_DURATION_MS: 5,
}));

vi.mock("@/components/settings/settings-modal-view", () => ({
  SettingsModalView: ({
    open,
    title,
    closeLabel,
    navigation,
    accountsNavigation,
    content,
    footer,
    statusBanner,
    leaveConfirmation,
    contentResetKey,
    onClose,
  }: SettingsModalViewProps) =>
    open ? (
      <div>
        <h1>{title}</h1>
        <button type="button" onClick={onClose}>
          {closeLabel}
        </button>
        <div>{navigation}</div>
        <div>{accountsNavigation}</div>
        {statusBanner}
        <div key={contentResetKey}>{content}</div>
        {footer}
        {leaveConfirmation}
      </div>
    ) : null,
}));

describe("SettingsModal", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ pendingPreferenceSaves: 0, failedPreferenceSaveKeys: [] });
    useUiStore.getState().openSettings();
    setupTauriMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("closes the modal when the view requests it", async () => {
    const user = userEvent.setup();

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(screen.getByRole("button", { name: "Close settings" }));

    await waitFor(() => {
      expect(useUiStore.getState().settingsOpen).toBe(false);
    });
  });

  it("shows a save-failure alert in the modal while a preference save has failed, and retries from it", async () => {
    const user = userEvent.setup();
    usePreferencesStore.setState({ prefs: { theme: "dark" }, failedPreferenceSaveKeys: ["theme"] });

    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save your settings change.");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("shows no save-failure alert when no preference save has failed", () => {
    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps open modal chrome on one locale while language changes", async () => {
    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(document.documentElement).toHaveAttribute("lang", "en");
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close settings" })).toBeInTheDocument();

    await i18n.changeLanguage("ja");

    expect(document.documentElement).toHaveAttribute("lang", "ja");
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close settings" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "環境設定" })).not.toBeInTheDocument();
  });

  it("locks close and navigation while preference saves are pending", async () => {
    const user = userEvent.setup();
    usePreferencesStore.setState({ pendingPreferenceSaves: 1 });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    await user.click(screen.getByRole("button", { name: "Reading" }));

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        settingsOpen: true,
        settingsCategory: "general",
      }),
    );
    expect(screen.getByRole("button", { name: "Reading" })).toBeDisabled();
  });

  it("passes fetched accounts into the accounts navigation slot", async () => {
    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: /Local/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toBeInTheDocument();
  });

  it("opens account detail when selecting an account from general settings", async () => {
    const user = userEvent.setup();

    render(<SettingsModal />, { wrapper: createWrapper() });

    const accountButtons = await screen.findAllByRole("button", {
      name: /FreshRSS/i,
    });
    await user.click(accountButtons[accountButtons.length - 1] ?? accountButtons[0]);

    await waitFor(() => {
      expect(useUiStore.getState().settingsCategory).toBe("accounts");
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });

    expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
  });

  it("shows one Sync and data navigation entry instead of a separate Data entry", () => {
    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(screen.getByRole("button", { name: "Sync and data" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Data" })).not.toBeInTheDocument();
  });

  describe("with unsaved account edits", () => {
    const editedServerUrl = "https://freshrss.example.com/reader";

    function buildAccountsWithValidFreshRss() {
      return sampleAccounts.map((account) => (account.id === "acc-2" ? { ...account, kind: "FreshRss" } : account));
    }

    beforeEach(() => {
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") {
          return buildAccountsWithValidFreshRss();
        }
        return undefined;
      });
    });

    async function openFreshRssAccountDetail(user: ReturnType<typeof userEvent.setup>) {
      const accountButtons = await screen.findAllByRole("button", {
        name: /FreshRSS/i,
      });
      await user.click(accountButtons[accountButtons.length - 1] ?? accountButtons[0]);

      await waitFor(() => {
        expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
      });
      expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();

      const serverUrlInput = await screen.findByRole("textbox", { name: "Server URL" });
      await user.clear(serverUrlInput);
      await user.type(serverUrlInput, editedServerUrl);
      expect(serverUrlInput).toHaveValue(editedServerUrl);

      return serverUrlInput;
    }

    async function clickCloseSettings(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("button", { name: "Close settings" }));
      return await screen.findByRole("dialog", { name: "Save your changes?" });
    }

    it("asks to save changes when closing with edits and keeps settings open", async () => {
      const user = userEvent.setup();

      render(<SettingsModal />, { wrapper: createWrapper() });
      await openFreshRssAccountDetail(user);
      await clickCloseSettings(user);

      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    });

    it("closes the dialog on cancel, keeps settings open, and keeps the edited value", async () => {
      const user = userEvent.setup();

      render(<SettingsModal />, { wrapper: createWrapper() });
      const serverUrlInput = await openFreshRssAccountDetail(user);
      const confirmDialog = await clickCloseSettings(user);

      await user.click(within(confirmDialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(serverUrlInput).toHaveValue(editedServerUrl);
      expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
    });

    it("treats Escape inside the dialog like cancel", async () => {
      const user = userEvent.setup();

      render(<SettingsModal />, { wrapper: createWrapper() });
      await openFreshRssAccountDetail(user);
      await clickCloseSettings(user);

      await user.keyboard("{Escape}");

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
    });

    it("shows the pane action bar instead of the global unsaved-changes footer on the account detail pane", async () => {
      const user = userEvent.setup();

      render(<SettingsModal />, { wrapper: createWrapper() });
      await openFreshRssAccountDetail(user);

      const actionBar = screen.getByTestId("account-action-bar");
      expect(within(actionBar).getByText("You have unsaved changes")).toBeInTheDocument();
      expect(screen.getAllByText("You have unsaved changes")).toHaveLength(1);
      expect(screen.queryByTestId("settings-unsaved-changes-bar")).not.toBeInTheDocument();
    });

    it("guards the account detail sync link and keeps the target account", async () => {
      const user = userEvent.setup();

      render(<SettingsModal />, { wrapper: createWrapper() });
      await openFreshRssAccountDetail(user);
      await user.click(screen.getByRole("button", { name: "Open Sync and data settings" }));

      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      expect(useUiStore.getState().settingsCategory).toBe("accounts");

      await user.click(within(confirmDialog).getByRole("button", { name: "Discard" }));

      await waitFor(() => {
        expect(useUiStore.getState().settingsCategory).toBe("sync");
      });
      expect(useUiStore.getState().settingsSyncAccountId).toBe("acc-2");
    });

    it("discards the edits and closes settings when discard is chosen", async () => {
      const user = userEvent.setup();

      usePreferencesStore.setState({
        prefs: { selected_account_id: "acc-2" },
        loaded: true,
      });
      useUiStore.setState(useUiStore.getInitialState());
      useUiStore.getState().openSettings("accounts");

      render(<SettingsModal />, { wrapper: createWrapper() });

      const serverUrlInput = await screen.findByRole("textbox", { name: "Server URL" });
      await user.clear(serverUrlInput);
      await user.type(serverUrlInput, editedServerUrl);

      await user.click(screen.getByRole("button", { name: "Close settings" }));
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(confirmDialog).getByRole("button", { name: "Discard" }));

      await waitFor(() => {
        expect(useUiStore.getState().settingsOpen).toBe(false);
      });
    });

    it("saves the edits without checking the connection and closes settings", async () => {
      const user = userEvent.setup();
      const verifiedAccount = {
        ...buildAccountsWithValidFreshRss()[1],
        connection_verification_status: "verified",
        connection_verified_at: "2026-04-19T05:32:00Z",
        connection_verification_error: null,
      };
      const calls: string[] = [];

      setupTauriMocks((cmd, args) => {
        calls.push(cmd);
        if (cmd === "list_accounts") {
          return buildAccountsWithValidFreshRss();
        }
        if (cmd === "update_account_credentials") {
          return {
            ...verifiedAccount,
            server_url: typeof args.serverUrl === "string" ? args.serverUrl : verifiedAccount.server_url,
          };
        }
        if (cmd === "test_account_connection") {
          return { ...verifiedAccount, server_url: editedServerUrl };
        }
        return undefined;
      });

      usePreferencesStore.setState({
        prefs: { selected_account_id: "acc-2" },
        loaded: true,
      });
      useUiStore.setState(useUiStore.getInitialState());
      useUiStore.getState().openSettings("accounts");

      render(<SettingsModal />, { wrapper: createWrapper() });

      const serverUrlInput = await screen.findByRole("textbox", { name: "Server URL" });
      await user.clear(serverUrlInput);
      await user.type(serverUrlInput, editedServerUrl);

      await user.click(screen.getByRole("button", { name: "Close settings" }));
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(confirmDialog).getByRole("button", { name: "Save" }));

      await waitFor(() => {
        expect(calls).toContain("update_account_credentials");
        expect(calls).not.toContain("test_account_connection");
      });
      await waitFor(() => {
        expect(useUiStore.getState().settingsOpen).toBe(false);
      });
    });

    it("closes the dialog and keeps the draft when saving fails", async () => {
      const user = userEvent.setup();

      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") {
          return buildAccountsWithValidFreshRss();
        }
        if (cmd === "update_account_credentials") {
          throw new Error("Save failed");
        }
        return undefined;
      });

      usePreferencesStore.setState({
        prefs: { selected_account_id: "acc-2" },
        loaded: true,
      });
      useUiStore.setState(useUiStore.getInitialState());
      useUiStore.getState().openSettings("accounts");

      render(<SettingsModal />, { wrapper: createWrapper() });

      const serverUrlInput = await screen.findByRole("textbox", { name: "Server URL" });
      await user.clear(serverUrlInput);
      await user.type(serverUrlInput, editedServerUrl);

      await user.click(screen.getByRole("button", { name: "Close settings" }));
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(confirmDialog).getByRole("button", { name: "Save" }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(useUiStore.getState().settingsOpen).toBe(true);
      expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
      expect(serverUrlInput).toHaveValue(editedServerUrl);
    });

    it("guards the storage settings link and focuses the storage selector after discard", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      const user = userEvent.setup();
      render(<SettingsModal />, { wrapper: createWrapper() });
      const serverUrlInput = await openFreshRssAccountDetail(user);
      await user.click(await screen.findByRole("button", { name: "Password storage (keychain or file)" }));
      const dialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(serverUrlInput).toHaveValue(editedServerUrl);
      await user.click(screen.getByRole("button", { name: "Password storage (keychain or file)" }));
      await user.click(
        within(await screen.findByRole("dialog", { name: "Save your changes?" })).getByRole("button", {
          name: "Discard",
        }),
      );
      const selector = await screen.findByRole("combobox", { name: "Credential storage" });
      await waitFor(() => expect(selector).toHaveFocus());
      expect(selector).toBeVisible();
      expect(selector.closest("details")).toHaveAttribute("open");
      expect(selector.scrollIntoView).toHaveBeenCalled();
    });

    it("does not retain a storage focus request after loading fails and Sync and data is reopened", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      let failStorageLoad = false;
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return buildAccountsWithValidFreshRss();
        if (cmd === "get_credential_storage" && failStorageLoad) throw new Error("storage unavailable");
        return undefined;
      });
      const user = userEvent.setup();
      render(<SettingsModal />, { wrapper: createWrapper() });
      await openFreshRssAccountDetail(user);
      failStorageLoad = true;
      await user.click(await screen.findByRole("button", { name: "Password storage (keychain or file)" }));
      await user.click(
        within(await screen.findByRole("dialog", { name: "Save your changes?" })).getByRole("button", {
          name: "Discard",
        }),
      );
      expect(await screen.findByText(/Couldn't load the credential storage setting/)).toBeVisible();
      await user.click(screen.getByRole("button", { name: "General" }));
      failStorageLoad = false;
      await user.click(screen.getByRole("button", { name: "Sync and data" }));
      const maintenance = await screen.findByText("Maintenance");
      expect(maintenance.closest("details")).not.toHaveAttribute("open");
      await user.click(maintenance);
      const selector = await screen.findByRole("combobox", { name: "Credential storage" });
      expect(selector).not.toHaveFocus();
      expect(selector.scrollIntoView).not.toHaveBeenCalled();
    });

    it("opens Maintenance when credential storage fails to load", async () => {
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return buildAccountsWithValidFreshRss();
        if (cmd === "get_credential_storage") throw new Error("storage unavailable");
        return undefined;
      });
      const user = userEvent.setup();
      render(<SettingsModal />, { wrapper: createWrapper() });
      await user.click(await screen.findByRole("button", { name: "Sync and data" }));
      expect(await screen.findByText(/Couldn't load the credential storage setting/)).toBeVisible();
      const maintenance = await screen.findByText("Maintenance");
      expect(maintenance.closest("details")).toHaveAttribute("open");
    });

    it("drops the focus request when leaving Sync and data before storage finishes loading", async () => {
      Element.prototype.scrollIntoView = vi.fn();
      const storageLoad = createDeferred<unknown>();
      let delayStorageLoad = false;
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return buildAccountsWithValidFreshRss();
        if (cmd === "get_credential_storage" && delayStorageLoad) return storageLoad.promise;
        return undefined;
      });
      const user = userEvent.setup();
      useUiStore.getState().openSettingsAccount("acc-2");
      render(<SettingsModal />, { wrapper: createWrapper() });
      const openStorage = await screen.findByRole("button", { name: "Password storage (keychain or file)" });
      delayStorageLoad = true;
      await user.click(openStorage);
      await user.click(await screen.findByRole("button", { name: "General" }));
      await act(async () => storageLoad.resolve({ storage: "os_keychain", configurable: true }));
      delayStorageLoad = false;
      await user.click(screen.getByRole("button", { name: "Sync and data" }));
      const maintenance = await screen.findByText("Maintenance");
      expect(maintenance.closest("details")).not.toHaveAttribute("open");
      await user.click(maintenance);
      const selector = await screen.findByRole("combobox", { name: "Credential storage" });
      expect(selector).not.toHaveFocus();
      expect(selector.scrollIntoView).not.toHaveBeenCalled();
    });

    it("locks account edits and storage navigation while checking the connection", async () => {
      const connection = createDeferred<unknown>();
      const account = buildAccountsWithValidFreshRss()[1];
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return buildAccountsWithValidFreshRss();
        if (cmd === "test_account_connection") return connection.promise;
        return undefined;
      });
      useUiStore.getState().openSettingsAccount("acc-2");
      const user = userEvent.setup();
      render(<SettingsModal />, { wrapper: createWrapper() });
      await user.click(await screen.findByRole("button", { name: "Check connection" }));
      expect(await screen.findByRole("button", { name: "Checking…" })).toBeDisabled();
      expect(screen.getByRole("textbox", { name: "Name" })).toBeDisabled();
      expect(screen.getByRole("textbox", { name: "Server URL" })).toBeDisabled();
      expect(screen.getByRole("combobox", { name: "Sync interval" })).toBeDisabled();
      expect(screen.getByRole("switch", { name: "Sync on startup" })).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByRole("switch", { name: "Sync when waking from sleep" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      expect(screen.getByRole("combobox", { name: "Keep read items" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Password storage (keychain or file)" })).toBeDisabled();
      await act(async () => connection.resolve({ ...account, connection_verification_status: "verified" }));
      await waitFor(() => expect(screen.getByRole("textbox", { name: "Name" })).toBeEnabled());
    });

    it("saves the name before credentials when leaving with both drafts", async () => {
      const calls: string[] = [];
      const account = buildAccountsWithValidFreshRss()[1];
      setupTauriMocks((cmd, args) => {
        calls.push(cmd);
        if (cmd === "list_accounts") return buildAccountsWithValidFreshRss();
        if (cmd === "rename_account") return { ...account, name: "Renamed" };
        if (cmd === "update_account_credentials") return { ...account, name: "Renamed", server_url: args.serverUrl };
        return undefined;
      });
      const user = userEvent.setup();
      render(<SettingsModal />, { wrapper: createWrapper() });
      await openFreshRssAccountDetail(user);
      const name = screen.getByRole("textbox", { name: "Name" });
      await user.click(name);
      await user.clear(name);
      await user.type(name, "Renamed");
      const dialog = await clickCloseSettings(user);
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(useUiStore.getState().settingsOpen).toBe(false));
      expect(calls.indexOf("rename_account")).toBeLessThan(calls.indexOf("update_account_credentials"));
      expect(calls).not.toContain("test_account_connection");
    });
  });

  it("keeps modal open, category selection, and account navigation transitions stable", async () => {
    const user = userEvent.setup();

    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-2" },
      loaded: true,
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    render(<SettingsModal />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(useUiStore.getState()).toEqual(
        expect.objectContaining({
          settingsOpen: true,
          settingsCategory: "accounts",
          settingsAccountId: "acc-2",
          settingsAddAccount: false,
          settingsAddAccountInitialKind: null,
        }),
      );
    });

    expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^(Reading|nav\.reading)$/ }));

    await waitFor(() => {
      expect(useUiStore.getState()).toEqual(
        expect.objectContaining({
          settingsOpen: true,
          settingsCategory: "reading",
          settingsAccountId: null,
          settingsAddAccount: false,
          settingsAddAccountInitialKind: null,
        }),
      );
    });

    expect(screen.queryByTestId("account-detail-layout")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /FreshRSS/i }));

    await waitFor(() => {
      expect(useUiStore.getState()).toEqual(
        expect.objectContaining({
          settingsOpen: true,
          settingsCategory: "accounts",
          settingsAccountId: "acc-2",
          settingsAddAccount: false,
          settingsAddAccountInitialKind: null,
        }),
      );
    });

    expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
  });

  it("clears account navigation state when switching from account detail to a settings category", async () => {
    const user = userEvent.setup();

    render(<SettingsModal />, { wrapper: createWrapper() });

    const accountButtons = await screen.findAllByRole("button", {
      name: /FreshRSS/i,
    });
    await user.click(accountButtons[accountButtons.length - 1] ?? accountButtons[0]);

    await waitFor(() => {
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });

    await user.click(screen.getByRole("button", { name: /^(Reading|nav\.reading)$/ }));

    await waitFor(() => {
      expect(useUiStore.getState()).toEqual(
        expect.objectContaining({
          settingsCategory: "reading",
          settingsAccountId: null,
          settingsAddAccount: false,
          settingsAddAccountInitialKind: null,
        }),
      );
    });

    expect(screen.queryByTestId("account-detail-layout")).not.toBeInTheDocument();
  });

  it("opens add account form when selecting add account from general settings", async () => {
    const user = userEvent.setup();

    render(<SettingsModal />, { wrapper: createWrapper() });

    const addAccountButtons = await screen.findAllByRole("button", {
      name: /Add account/i,
    });
    await user.click(addAccountButtons[addAccountButtons.length - 1] ?? addAccountButtons[0]);

    await waitFor(() => {
      expect(useUiStore.getState().settingsCategory).toBe("accounts");
      expect(useUiStore.getState().settingsAddAccount).toBe(true);
    });

    expect(screen.getByRole("heading", { level: 2, name: /Add account/i })).toBeInTheDocument();
  });

  it("opens the FreshRSS config form directly when an initial provider is preset", async () => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(await screen.findByLabelText("Server URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(screen.queryByText("Local Feeds")).not.toBeInTheDocument();
  });

  it("asks before discarding typed add-account values when closing settings", async () => {
    const user = userEvent.setup();

    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.type(await screen.findByLabelText("Server URL"), "https://freshrss.example.com");

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });

    expect(within(confirmDialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(within(confirmDialog).getByRole("button", { name: "Discard" })).toBeInTheDocument();
    expect(within(confirmDialog).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();

    await user.click(within(confirmDialog).getByRole("button", { name: "Discard" }));

    await waitFor(() => {
      expect(useUiStore.getState().settingsOpen).toBe(false);
    });
  });

  describe("with the add-account config form", () => {
    function openAddAccountConfig(initialKind: "FreshRss" | "Local", destination?: "url" | "opml") {
      useUiStore.setState(useUiStore.getInitialState());
      useUiStore.getState().openSettingsAddAccount(initialKind, destination);
    }

    async function typeFreshRssFields(user: ReturnType<typeof userEvent.setup>) {
      await user.type(await screen.findByLabelText("Name"), "Work RSS");
      await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    }

    it("asks before discarding typed values when going back to service selection", async () => {
      const user = userEvent.setup();
      openAddAccountConfig("FreshRss");

      render(<SettingsModal />, { wrapper: createWrapper() });
      await typeFreshRssFields(user);

      const backButton = screen.getByRole("button", { name: "Back to service selection" });
      await user.click(backButton);
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });

      expect(within(confirmDialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(within(confirmDialog).getByRole("button", { name: "Discard" })).toBeInTheDocument();
      expect(within(confirmDialog).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();

      await user.click(within(confirmDialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(screen.getByLabelText("Name")).toHaveValue("Work RSS");
      expect(screen.getByLabelText("Server URL")).toHaveValue("https://freshrss.example.com");
      expect(screen.queryByText("Local Feeds")).not.toBeInTheDocument();
      expect(backButton).toHaveFocus();
    });

    it("treats Escape in the leave dialog like cancel and keeps typed values", async () => {
      const user = userEvent.setup();
      openAddAccountConfig("FreshRss");

      render(<SettingsModal />, { wrapper: createWrapper() });
      await typeFreshRssFields(user);

      await user.click(screen.getByRole("button", { name: "Back to service selection" }));
      await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.keyboard("{Escape}");

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(screen.getByLabelText("Name")).toHaveValue("Work RSS");
      expect(screen.getByLabelText("Server URL")).toHaveValue("https://freshrss.example.com");
    });

    it("returns to service selection after discarding typed values", async () => {
      const user = userEvent.setup();
      openAddAccountConfig("FreshRss");

      render(<SettingsModal />, { wrapper: createWrapper() });
      await typeFreshRssFields(user);

      await user.click(screen.getByRole("button", { name: "Back to service selection" }));
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(confirmDialog).getByRole("button", { name: "Discard" }));

      await waitFor(() => {
        expect(screen.getByText("Local Feeds")).toBeInTheDocument();
      });
      expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    });

    it("asks before discarding typed values when cancelling the form", async () => {
      const user = userEvent.setup();
      openAddAccountConfig("FreshRss");

      render(<SettingsModal />, { wrapper: createWrapper() });
      await typeFreshRssFields(user);

      await user.click(screen.getByRole("button", { name: "Cancel" }));
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      expect(within(confirmDialog).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();

      await user.click(within(confirmDialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(useUiStore.getState().settingsAddAccount).toBe(true);
      expect(screen.getByLabelText("Name")).toHaveValue("Work RSS");

      await user.click(screen.getByRole("button", { name: "Cancel" }));
      const secondDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(secondDialog).getByRole("button", { name: "Discard" }));

      await waitFor(() => {
        expect(useUiStore.getState().settingsAddAccount).toBe(false);
      });
    });

    it("leaves immediately without a dialog when no add-account values are typed", async () => {
      const user = userEvent.setup();
      openAddAccountConfig("FreshRss");

      render(<SettingsModal />, { wrapper: createWrapper() });

      await user.click(await screen.findByRole("button", { name: "Back to service selection" }));
      expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      expect(screen.getByText("Local Feeds")).toBeInTheDocument();

      const picker = screen.getByTestId("service-picker-surface");
      await user.click(within(picker).getByRole("button", { name: /FreshRSS/ }));
      await user.click(await screen.findByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      await waitFor(() => {
        expect(useUiStore.getState().settingsAddAccount).toBe(false);
      });
    });

    it("keeps the Local first-run choice when cancelling the leave dialog and clears it after discard", async () => {
      const user = userEvent.setup();
      openAddAccountConfig("Local", "opml");

      render(<SettingsModal />, { wrapper: createWrapper() });
      await user.type(await screen.findByLabelText("Name"), "First Local");

      await user.click(screen.getByRole("button", { name: "Back to service selection" }));
      const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(confirmDialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      });
      expect(useUiStore.getState().settingsFirstRunIntent).toEqual({ phase: "create", destination: "opml" });
      expect(screen.getByLabelText("Name")).toHaveValue("First Local");

      await user.click(screen.getByRole("button", { name: "Back to service selection" }));
      const secondDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
      await user.click(within(secondDialog).getByRole("button", { name: "Discard" }));

      await waitFor(() => {
        expect(screen.getByText("Local Feeds")).toBeInTheDocument();
      });
      expect(useUiStore.getState().settingsFirstRunIntent).toBeNull();
    });

    it("keeps back and cancel disabled while the account is being added", async () => {
      const user = userEvent.setup();
      let resolveAddAccount: ((value: unknown) => void) | undefined;
      setupTauriMocks((cmd) => {
        if (cmd === "add_account") {
          return new Promise((resolve) => {
            resolveAddAccount = resolve;
          });
        }
        return undefined;
      });
      openAddAccountConfig("FreshRss");

      render(<SettingsModal />, { wrapper: createWrapper() });
      await typeFreshRssFields(user);
      await user.type(screen.getByLabelText("Username"), "alice");
      await user.type(screen.getByLabelText("API password"), "secret");
      await user.click(screen.getByRole("button", { name: "Add" }));

      await waitFor(() => {
        expect(useUiStore.getState().accountSetupSession).toMatchObject({
          owner: "add-account",
          state: "verifying",
        });
      });
      const backButton = screen.getByRole("button", { name: "Back to service selection" });
      expect(backButton).toBeDisabled();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

      await user.click(backButton);
      expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
      expect(screen.getByLabelText("Server URL")).toHaveValue("https://freshrss.example.com");

      resolveAddAccount?.({
        ...sampleAccounts[1],
        id: "acc-new",
        kind: "FreshRss",
        name: "FreshRSS",
        username: "alice",
        server_url: "https://freshrss.example.com",
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
      });
    });
  });

  it("does not open the leave dialog when re-selecting the active add-account item", async () => {
    const user = userEvent.setup();

    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.type(await screen.findByLabelText("Server URL"), "https://freshrss.example.com");

    await user.click(screen.getByRole("button", { name: "Add account…" }));

    expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Server URL")).toHaveValue("https://freshrss.example.com");
  });

  it("prefers the active setup account detail over the add-account top screen", async () => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
      accountSetupSession: {
        attemptId: 1,
        accountId: "acc-2",
        owner: "add-account",
        state: "syncing",
      },
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
      expect(useUiStore.getState().settingsAddAccount).toBe(false);
    });

    expect(await screen.findByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: /Add account/i })).not.toBeInTheDocument();
  });

  it.each<["Local" | "FreshRss", (typeof sampleAccounts)[number]]>([
    ["Local", sampleAccounts[0]],
    ["FreshRss", sampleAccounts[1]],
  ])("opens unread for the new %s account after its first sync", async (kind, fixture) => {
    const user = userEvent.setup();
    const account = { ...fixture, id: "acc-new", kind, name: "New account", display_name: "New account" };
    const syncResult = { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] };
    const pendingSync = createDeferred<typeof syncResult>();
    const syncAccount = vi.fn();
    let accounts = [...sampleAccounts];
    setupTauriMocks((cmd, args) => {
      if (cmd === "list_accounts") return accounts;
      if (cmd === "add_account") {
        accounts = [...accounts, account];
        return account;
      }
      if (cmd === "trigger_sync_account") {
        syncAccount(args);
        return kind === "Local" ? syncResult : pendingSync.promise;
      }
      return undefined;
    });
    useUiStore.getState().openSettingsAddAccount(kind);

    render(<SettingsModal />, { wrapper: createWrapper() });

    if (kind === "FreshRss") {
      await user.type(await screen.findByLabelText("Server URL"), "https://freshrss.example.com");
      await user.type(screen.getByLabelText("Username"), "alice");
      await user.type(screen.getByLabelText("API password"), "secret");
    } else {
      await user.type(await screen.findByLabelText("Name"), account.name);
    }
    const addButton = screen.getByRole("button", { name: "Add" });
    await user.click(addButton);

    if (kind === "FreshRss") {
      expect(await screen.findByRole("heading", { level: 2, name: account.name })).toBeInTheDocument();
      expect(addButton).not.toBeInTheDocument();
      await act(async () => pendingSync.resolve(syncResult));
    }

    expect(syncAccount).toHaveBeenCalledExactlyOnceWith({ accountId: account.id, credentialAccess: "interactive" });
    await waitFor(() => expect(useUiStore.getState().accountSetupSession).toBeNull());
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: false,
      selectedAccountId: account.id,
      selection: { type: "smart", kind: "unread" },
    });
    expect(screen.queryByRole("heading", { name: "Settings" })).not.toBeInTheDocument();
  });

  it.each(["url", "opml"] as const)(
    "continues to the initial %s choice after retrying the same Local account",
    async (destination) => {
      const user = userEvent.setup();
      const account = { ...sampleAccounts[0], id: "acc-new", kind: "Local", name: "First Local" };
      let accounts: (typeof account)[] = [];
      const addAccount = vi.fn();
      const syncAccount = vi.fn();
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_accounts") return accounts;
        if (cmd === "add_account") {
          addAccount();
          accounts = [account];
          return account;
        }
        if (cmd === "trigger_sync_account") {
          syncAccount(args);
          if (syncAccount.mock.calls.length === 1) throw { type: "Retryable", message: "fixture sync failure" };
          return { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] };
        }
        return undefined;
      });
      useUiStore.getState().openSettingsAddAccount("Local", destination);
      render(<SettingsModal />, { wrapper: createWrapper() });

      expect(addAccount).not.toHaveBeenCalled();
      await user.click(await screen.findByRole("button", { name: "Add" }));
      const retry = await screen.findByRole("button", { name: "Retry setup" });
      expect(useUiStore.getState().isAddFeedDialogOpen).toBe(false);
      expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
      await user.click(retry);

      expect(addAccount).toHaveBeenCalledOnce();
      expect(syncAccount.mock.calls).toEqual([
        [{ accountId: account.id, credentialAccess: "interactive" }],
        [{ accountId: account.id, credentialAccess: "interactive" }],
      ]);
      await waitFor(() => expect(useUiStore.getState().accountSetupSession).toBeNull());
      if (destination === "url") {
        expect(useUiStore.getState()).toMatchObject({
          settingsOpen: false,
          subscriptionsWorkspace: { accountId: account.id },
          isAddFeedDialogOpen: true,
        });
      } else {
        expect(useUiStore.getState()).toMatchObject({
          settingsOpen: true,
          settingsCategory: "sync",
          settingsSyncAccountId: account.id,
          isAddFeedDialogOpen: false,
          subscriptionsWorkspace: null,
        });
        await waitFor(() => expect(screen.getByRole("button", { name: "Import OPML" })).toHaveFocus());
      }
      expect(useUiStore.getState().settingsFirstRunIntent).toBeNull();
    },
  );

  it("keeps OPML focus after resolving unsaved edits before the first-run handoff", async () => {
    const user = userEvent.setup();
    const local = { ...sampleAccounts[0], id: "acc-local", kind: "Local", name: "First Local" };
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [local];
      return undefined;
    });
    useUiStore.getState().openSettingsAccount(local.id);
    render(<SettingsModal />, { wrapper: createWrapper() });

    const nameInput = await screen.findByRole("textbox", { name: "Name" });
    await user.click(nameInput);
    await user.clear(nameInput);
    await user.type(nameInput, "Renamed Local");
    act(() => {
      useUiStore.setState({ settingsFirstRunIntent: { phase: "focus-opml", accountId: local.id } });
    });

    const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
    await user.click(within(confirmDialog).getByRole("button", { name: "Discard" }));

    await waitFor(() => expect(useUiStore.getState().settingsCategory).toBe("sync"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Import OPML" })).toHaveFocus());
    expect(useUiStore.getState().settingsFirstRunIntent).toBeNull();
  });

  it.each(["Cancel", "Back to service selection"])(
    "clears the Local first-run choice when using %s without creating anything",
    async (name) => {
      const user = userEvent.setup();
      const addAccount = vi.fn();
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return [];
        if (cmd === "add_account") addAccount();
        return undefined;
      });
      useUiStore.getState().openSettingsAddAccount("Local", "opml");
      render(<SettingsModal />, { wrapper: createWrapper() });

      await user.click(await screen.findByRole("button", { name }));
      expect(addAccount).not.toHaveBeenCalled();
      expect(useUiStore.getState().settingsFirstRunIntent).toBeNull();
      expect(useUiStore.getState().isAddFeedDialogOpen).toBe(false);
    },
  );

  it("does not continue first-run navigation after the reader switches accounts during setup", async () => {
    const user = userEvent.setup();
    const local = { ...sampleAccounts[0], id: "acc-new", kind: "Local" };
    const pendingSync = createDeferred<{
      synced: boolean;
      total: number;
      succeeded: number;
      failed: [];
      warnings: [];
    }>();
    let accounts: (typeof local)[] = [];
    const syncStarted = vi.fn();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return accounts;
      if (cmd === "add_account") {
        accounts = [local];
        return local;
      }
      if (cmd === "trigger_sync_account") {
        syncStarted();
        return pendingSync.promise;
      }
      return undefined;
    });
    useUiStore.getState().openSettingsAddAccount("Local", "url");
    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Add" }));
    await waitFor(() => expect(syncStarted).toHaveBeenCalledOnce());
    await act(async () => {
      useUiStore.getState().selectAccount("acc-other");
      pendingSync.resolve({ synced: true, total: 1, succeeded: 1, failed: [], warnings: [] });
    });

    expect(useUiStore.getState()).toMatchObject({
      selectedAccountId: "acc-other",
      settingsOpen: true,
      isAddFeedDialogOpen: false,
      subscriptionsWorkspace: null,
      settingsFirstRunIntent: null,
      accountSetupSession: null,
    });
  });

  it("locks settings navigation while add-account credential verification is pending", async () => {
    const user = userEvent.setup();
    let resolveAddAccount: ((value: unknown) => void) | undefined;

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        return new Promise((resolve) => {
          resolveAddAccount = resolve;
        });
      }
      return undefined;
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.type(await screen.findByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        owner: "add-account",
        state: "verifying",
      });
    });

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    await user.click(screen.getByRole("button", { name: "Reading" }));
    await user.click(screen.getByRole("button", { name: /FreshRSS/i }));

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        settingsOpen: true,
        settingsCategory: "accounts",
        settingsAccountId: null,
        settingsAddAccount: true,
      }),
    );
    expect(screen.getByRole("button", { name: "Reading" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toBeDisabled();

    resolveAddAccount?.({
      ...sampleAccounts[1],
      id: "acc-new",
      kind: "FreshRss",
      name: "FreshRSS",
      username: "alice",
      server_url: "https://freshrss.example.com",
      sync_interval_secs: 3600,
      sync_on_startup: true,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
    });
  });

  it("shows the mute settings category in navigation", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_mute_keywords") {
        return [];
      }
      return undefined;
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Mute" })).toBeInTheDocument();
  });

  it("shows the tags settings category in navigation", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_tags") {
        return [];
      }
      return undefined;
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Article tags" })).toBeInTheDocument();
  });

  it("renders the shortcuts category with an svg icon", async () => {
    render(<SettingsModal />, { wrapper: createWrapper() });

    const shortcutsButton = await screen.findByRole("button", {
      name: /Shortcuts/i,
    });

    expect(shortcutsButton.querySelector("svg")).not.toBeNull();
    expect(shortcutsButton).not.toHaveTextContent("⌘");
  });

  it("distinguishes loading and failure from an empty mute list, then retries without losing the draft", async () => {
    const user = userEvent.setup();
    const first = createDeferred<never>();
    const retryResult = createDeferred<never>();
    const list = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(retryResult.promise)
      .mockResolvedValue([]);
    setupTauriMocks((cmd) => (cmd === "list_mute_keywords" ? list() : undefined));
    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Mute" }));
    expect(screen.getByText("Loading…")).toHaveAttribute("role", "status");
    expect(screen.queryByText("No mute keywords yet.")).not.toBeInTheDocument();
    const field = screen.getByRole("textbox", { name: "Keyword" });
    await user.type(field, "spoiler");
    first.reject(new Error("unavailable"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load saved keywords.");
    expect(screen.queryByText("No mute keywords yet.")).not.toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Retry" });
    retry.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(retry).toHaveAttribute("aria-busy", "true"));
    expect(retry).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    await user.keyboard("{Enter}");
    expect(list).toHaveBeenCalledTimes(2);

    retryResult.reject(new Error("still unavailable"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load saved keywords.");
    expect(retry).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("No mute keywords yet.")).toBeInTheDocument();
    expect(field).toHaveValue("spoiler");
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("keeps the previous mute list visible when a refresh fails", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper();
    render(<SettingsModal />, { wrapper });
    await user.click(await screen.findByRole("button", { name: "Mute" }));
    expect(await screen.findByText("Kindle Unlimited")).toBeInTheDocument();

    setupTauriMocks((cmd) => {
      if (cmd === "list_mute_keywords") throw new Error("unavailable");
    });
    await act(() => queryClient.refetchQueries({ queryKey: MUTE_KEYWORD_QUERY_KEY }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh saved keywords.");
    expect(screen.getByText("Kindle Unlimited")).toBeInTheDocument();
  });

  it("keeps the previously loaded empty mute list visible when a refresh fails", async () => {
    const user = userEvent.setup();
    const list = vi.fn().mockResolvedValueOnce([]).mockRejectedValue(new Error("unavailable"));
    setupTauriMocks((cmd) => (cmd === "list_mute_keywords" ? list() : undefined));
    const { queryClient, wrapper } = createQueryWrapper();
    render(<SettingsModal />, { wrapper });
    await user.click(await screen.findByRole("button", { name: "Mute" }));
    expect(await screen.findByText("No mute keywords yet.")).toBeInTheDocument();

    await act(() => queryClient.refetchQueries({ queryKey: MUTE_KEYWORD_QUERY_KEY }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh saved keywords.");
    expect(screen.getByText("No mute keywords yet.")).toBeInTheDocument();
  });

  it("switches to mute settings and shows the empty state", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd) => {
      if (cmd === "list_mute_keywords") {
        return [];
      }
      return undefined;
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Mute" }));

    expect(await screen.findByText("No mute keywords yet.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Keyword" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Auto mark as read/ })).toHaveAttribute("aria-checked", "false");
  });

  it("toggles mute auto mark as read with the dedicated command", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "list_mute_keywords") {
        return [];
      }
      if (cmd === "set_mute_auto_mark_read") {
        return null;
      }
      return undefined;
    });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Mute" }));
    await user.click(screen.getByRole("switch", { name: /Auto mark as read/ }));

    expect(calls).toContainEqual({
      cmd: "set_mute_auto_mark_read",
      args: { enabled: true },
    });
  });

  it("shows saved mute keywords with editable scope select", async () => {
    const user = userEvent.setup();

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Mute" }));

    expect(screen.getByRole("combobox", { name: "Scope for Kindle Unlimited" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("guides users to labels when no tags exist", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => (cmd === "list_tags" ? [] : undefined));
    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Article tags" }));

    expect(await screen.findByRole("heading", { name: "Article tags" })).toBeVisible();
    expect(await screen.findByText("No tags.")).toBeInTheDocument();
    expect(screen.getByText(/tags are for articles.*shared across accounts/i)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "New tag" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Feed tags" }));
    expect(await screen.findByRole("heading", { name: "Feed tags" })).toBeVisible();
  });

  it("renames and deletes saved tags while preserving color state", async () => {
    const user = userEvent.setup();

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Article tags" }));

    expect(await screen.findByText("Tech")).toBeInTheDocument();
    expect(screen.getByText("Later")).toBeInTheDocument();
    expect(screen.getByTestId("tags-settings-row-tag-1")).toBeInTheDocument();
    expect(screen.getByTestId("tags-settings-icon-tag-1")).toBeInTheDocument();
    expect(screen.getByTestId("tags-settings-icon-tag-2")).toBeInTheDocument();
    expect(screen.queryByTestId("tags-settings-swatch-tag-1")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Edit Tech" }));

    const renameDialog = await screen.findByRole("dialog", {
      name: "Edit tag",
    });
    const renameInput = within(renameDialog).getByRole("textbox", {
      name: "Name",
    });

    await user.clear(renameInput);
    await user.type(renameInput, "Tech News");
    await user.click(within(renameDialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Tech News")).toBeInTheDocument();
    expect(screen.queryByText("Tech")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete Later" }));

    const deleteDialog = await screen.findByRole("dialog", {
      name: "Delete tag",
    });
    await user.click(
      within(deleteDialog).getByRole("button", {
        name: 'Delete "Later". This cannot be undone.',
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText("Later")).not.toBeInTheDocument();
    });
  });

  it("does not fall back to general settings on a cold accounts open while accounts are unresolved", () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return new Promise(() => {});
      }
      return null;
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(screen.queryByRole("switch", { name: "Show Unread" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("account-detail-layout")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add account/i })).toBeInTheDocument();
  });

  it("keeps account navigation and detail visible during reset and recovers stale selection to a valid account", async () => {
    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-1" },
      loaded: true,
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    const { queryClient, wrapper } = createQueryWrapper();
    render(<SettingsModal />, { wrapper });

    expect(await screen.findByRole("button", { name: /Local/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toBeInTheDocument();
    expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Local" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Local/i })).toHaveClass("text-[var(--sidebar-selection-foreground)]");
    expect(screen.getByRole("button", { name: /FreshRSS/i })).not.toHaveClass(
      "text-[var(--sidebar-selection-foreground)]",
    );

    await act(async () => {
      queryClient?.setQueryData(queryKeys.accounts.root, undefined);
    });

    expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Local" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Local/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toBeInTheDocument();

    await act(async () => {
      queryClient?.setQueryData(queryKeys.accounts.root, [sampleAccounts[1]]);
    });

    await waitFor(() => {
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });

    expect(screen.getByTestId("account-detail-layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Local/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toHaveClass("text-[var(--sidebar-selection-foreground)]");
  });

  it("hides an account that disappears by refetch before the adopted snapshot updates", async () => {
    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-1" },
      loaded: true,
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    const { queryClient, wrapper } = createQueryWrapper();
    render(<SettingsModal />, { wrapper });

    expect(await screen.findByRole("heading", { level: 2, name: "Local" })).toBeInTheDocument();

    await act(async () => {
      queryClient?.setQueryData(queryKeys.accounts.root, [sampleAccounts[1]]);
    });

    await waitFor(() => {
      expect(screen.queryByRole("heading", { level: 2, name: "Local" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Local/i })).not.toBeInTheDocument();
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
  });

  it("does not keep showing a deleted account while accounts are pending after delete", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper();
    let listedAccounts = [...sampleAccounts];
    let pauseAccountsQuery = false;

    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return pauseAccountsQuery ? new Promise(() => {}) : listedAccounts;
      }
      if (cmd === "delete_account") {
        listedAccounts = [sampleAccounts[1]];
        pauseAccountsQuery = true;
        return null;
      }
      return null;
    });

    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-1" },
      loaded: true,
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    render(
      <>
        <SettingsModal />
        <AppConfirmDialog />
      </>,
      { wrapper },
    );

    expect(await screen.findByRole("heading", { level: 2, name: "Local" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete account" }));
    // AppConfirmDialog titles the dialog with the pending action's label, so the
    // delete confirmation's accessible name is the delete action, not a generic word.
    const confirmDialog = await screen.findByRole("dialog", {
      name: "Delete",
    });
    const confirmDeleteButton = within(confirmDialog).getByRole("button", {
      name: /^Delete\b/,
    });
    expect(confirmDeleteButton).toHaveClass(
      "border-state-danger-border",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
    );
    await holdToConfirmRealTime(confirmDeleteButton);

    await waitFor(() => {
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });

    expect(screen.queryByRole("heading", { level: 2, name: "Local" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Local/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toHaveClass("text-[var(--sidebar-selection-foreground)]");

    await act(async () => {
      queryClient?.setQueryData(queryKeys.accounts.root, [sampleAccounts[1]]);
    });

    expect(screen.queryByRole("heading", { level: 2, name: "Local" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
  });

  it("does not resurrect a deleted account when reopening the modal while accounts are still pending", async () => {
    const user = userEvent.setup();
    let listedAccounts = [...sampleAccounts];
    let pauseAccountsQuery = false;

    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return pauseAccountsQuery ? new Promise(() => {}) : listedAccounts;
      }
      if (cmd === "delete_account") {
        listedAccounts = [sampleAccounts[1]];
        pauseAccountsQuery = true;
        return null;
      }
      return null;
    });

    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-1" },
      loaded: true,
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    render(
      <>
        <SettingsModal />
        <AppConfirmDialog />
      </>,
      { wrapper: createWrapper() },
    );

    expect(await screen.findByRole("heading", { level: 2, name: "Local" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete account" }));
    await holdToConfirmRealTime(
      within(await screen.findByRole("dialog", { name: "Delete" })).getByRole("button", { name: /^Delete\b/ }),
    );

    await waitFor(() => {
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });

    act(() => {
      useUiStore.getState().closeSettings();
    });

    act(() => {
      useUiStore.getState().openSettings();
    });

    expect(screen.queryByRole("heading", { level: 2, name: "Local" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Local/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/i })).toBeInTheDocument();
  });

  it("prefers the saved account when opening the accounts section", async () => {
    usePreferencesStore.setState({
      prefs: { selected_account_id: "acc-2" },
      loaded: true,
    });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    render(<SettingsModal />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    });
  });

  it("shows release notes in Information instead of General", async () => {
    const user = userEvent.setup();
    render(<SettingsModal />, { wrapper: createWrapper() });

    expect(screen.queryByRole("button", { name: "View release notes" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Information" }));
    expect(await screen.findByRole("button", { name: "View release notes" })).toBeInTheDocument();
  });

  it("shows the debug category in navigation outside development builds", async () => {
    const user = userEvent.setup();
    vi.stubEnv("DEV", false);

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(screen.getByRole("button", { name: "Development" }));

    expect(screen.getByRole("button", { name: "Development" })).toBeInTheDocument();
    expect(await screen.findByRole("switch", { name: "Developer mode" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Show layout HUD" })).not.toBeInTheDocument();
  });

  it("unlocks production-safe debug controls when developer mode is enabled", async () => {
    const user = userEvent.setup();
    vi.stubEnv("DEV", false);
    usePreferencesStore.setState({ prefs: { developer_mode: "true" }, loaded: true });

    render(<SettingsModal />, { wrapper: createWrapper() });

    await user.click(screen.getByRole("button", { name: "Development" }));

    expect(await screen.findByRole("switch", { name: "Show layout HUD" })).toBeInTheDocument();
    expect(screen.queryByText("Developer overlays")).not.toBeInTheDocument();
  });

  it("keeps MCP available outside development builds with developer mode off", async () => {
    const user = userEvent.setup();
    vi.stubEnv("DEV", false);
    usePreferencesStore.setState({ prefs: { developer_mode: "false" }, loaded: true });

    render(<SettingsModal />, { wrapper: createWrapper() });

    const mcpButton = await screen.findByRole("button", { name: "MCP" });
    const debugButton = screen.getByRole("button", { name: "Development" });
    expect(mcpButton.compareDocumentPosition(debugButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(mcpButton);

    expect(await screen.findByRole("heading", { name: "MCP" })).toBeVisible();
  });

  it("keeps direct debug selection on the debug page when developer mode is disabled", async () => {
    vi.stubEnv("DEV", true);
    usePreferencesStore.setState({ prefs: { developer_mode: "false" }, loaded: true });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("debug");

    render(<SettingsModal />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(useUiStore.getState().settingsCategory).toBe("debug");
    });

    expect(screen.getByRole("button", { name: "Development" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Developer mode" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Show layout HUD" })).not.toBeInTheDocument();
  });

  it("shows default enabled states in actions settings when preferences are unset", () => {
    usePreferencesStore.setState({ prefs: {}, loaded: true });

    render(<ActionsSettings />, { wrapper: createWrapper() });

    expect(screen.getByRole("switch", { name: "Show in toolbar: Copy link" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Show in toolbar: Open in external browser" })).toBeChecked();
  });

  it("shows default display mode options in reading settings", () => {
    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "true" },
      loaded: true,
    });

    render(<ReadingSettings />, { wrapper: createWrapper() });

    expect(screen.getByRole("combobox", { name: "Display when opening articles" })).toHaveTextContent(
      "Article text + Web Preview",
    );
  });

  it("opens the default display mode select on click during normal reading settings usage", async () => {
    const user = userEvent.setup();

    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "false" },
      loaded: true,
    });

    render(<ReadingSettings />, { wrapper: createWrapper() });

    const combobox = screen.getByRole("combobox", {
      name: "Display when opening articles",
    });
    expect(combobox).toHaveAttribute("aria-expanded", "false");

    await user.click(combobox);

    expect(await screen.findByRole("option", { name: "Article text only" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Article text + Web Preview" })).toBeInTheDocument();
    expect(combobox).toHaveAttribute("aria-expanded", "true");
  });

  it("opens the default display mode select for the display-mode showcase intent", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_DEV_INTENT", "open-settings-reading-display-mode");
    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "false" },
      loaded: true,
    });

    render(<ReadingSettings />, { wrapper: createWrapper() });

    expect(screen.getByRole("combobox", { name: "Display when opening articles" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(await screen.findByRole("option", { name: "Article text only" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Article text + Web Preview" })).toBeInTheDocument();
  });

  it("renders and updates the auto-open-first-article reading switch", async () => {
    const user = userEvent.setup();

    usePreferencesStore.setState({
      prefs: {},
      loaded: true,
    });

    render(<ReadingSettings />, { wrapper: createWrapper() });

    const autoOpenSwitch = screen.getByRole("switch", {
      name: "Open the first article when selecting a feed or folder",
    });
    expect(autoOpenSwitch).not.toBeChecked();

    await user.click(autoOpenSwitch);

    expect(usePreferencesStore.getState().prefs.open_first_article_on_feed_selection).toBe("true");
  });

  it("renders recent history clearing without a history recording preference", () => {
    usePreferencesStore.setState({
      prefs: {},
      loaded: true,
    });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "account-1",
    });

    render(<ReadingSettings />, { wrapper: createWrapper() });

    expect(screen.queryByRole("switch", { name: "Record recently viewed articles" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Clear recently viewed history for the current account. This cannot be undone.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("switch", {
        name: "Open the first article when selecting a feed or folder",
      }),
    ).toBeInTheDocument();
  });
});
