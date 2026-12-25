import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleFeeds } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { AccountDto } from "@/api/tauri-commands";
import { AccountDetail } from "@/components/settings/account-detail";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
import { SettingsDirtyStateRegistryProvider } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { i18nResourceLocales } from "@/lib/i18n-resources";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

type AccountDetailViewMockProps = {
  title: string;
  subtitle?: string;
  generalSection: {
    nameValue: string;
    disabled?: boolean;
    isEditingName: boolean;
    nameDraft: string;
    infoRows?: Array<{ label: string; value: string }>;
    nameInputRef?: React.RefObject<HTMLInputElement | null>;
    onStartEditingName: () => void;
    onNameDraftChange: (value: string) => void;
    onCommitName: () => void;
    onNameKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
    errorMessage?: string | null;
  };
  credentialsSection?: ReactNode;
  footer?: ReactNode;
  syncSection: {
    heading: string;
    note?: string;
    setupProgressNote?: string;
    errorMessage?: string | null;
    isSyncing?: boolean;
    actionsDisabled?: boolean;
    syncNowLabel?: string;
    syncingLabel?: string;
    onSyncNow?: () => void;
    secondaryActionLabel?: string;
    onSecondaryAction?: () => void;
    devCredentialsRecoveryActionLabel?: string;
    devCredentialsRecoveryLoadingLabel?: string;
    onDevCredentialsRecoveryAction?: () => void;
    isDevCredentialsRecoveryInFlight?: boolean;
    statusRows?: Array<{ label: string; value: string }>;
    syncOnStartup: {
      onChange: (checked: boolean) => void;
      disabled?: boolean;
    };
    keepReadItems: {
      options: Array<{ value: string; label: string }>;
      onChange: (value: string) => void;
      disabled?: boolean;
    };
  };
  dangerZone: {
    importLabel: string;
    exportLabel: string;
    onImport: (file: File) => Promise<void>;
    onExport: () => void;
    disabled?: boolean;
    dataSectionErrorMessage?: string | null;
    localSyncNotice?: string;
    localSyncOpenLabel?: string;
    feedTagTransferNotice?: string;
    openSyncLabel?: string;
    onOpenSync?: () => void;
  };
};

const accountDetailViewSpy = vi.fn<(props: AccountDetailViewMockProps) => void>();
const accountDetailCopyFailureLocaleMessages = {
  en: "Failed to copy server URL: Clipboard unavailable",
  ja: "サーバーURLのコピーに失敗しました: Clipboard unavailable",
} satisfies Record<(typeof i18nResourceLocales)[number], string>;
const accountDetailCopyFailureLocaleCases = i18nResourceLocales.map(
  (language) => [language, accountDetailCopyFailureLocaleMessages[language]] as const,
);

async function findPasswordInput() {
  const input = await screen.findByLabelText("API password");

  if (!(input instanceof HTMLInputElement)) {
    throw new Error("Expected password field to be an input element");
  }

  return input;
}

function AccountDetailWithSaveBarHarness() {
  return (
    <SettingsDirtyStateRegistryProvider>
      <AccountDetail />
    </SettingsDirtyStateRegistryProvider>
  );
}

const { showSaveDialogMock } = vi.hoisted(() => ({ showSaveDialogMock: vi.fn() }));
vi.mock("@/lib/platform/save-dialog", () => ({ showSaveDialog: showSaveDialogMock }));

vi.mock("@/components/settings/account-detail/view", () => ({
  AccountDetailView: (props: AccountDetailViewMockProps) => {
    accountDetailViewSpy(props);

    return (
      <div>
        <h2>{props.title}</h2>
        {props.generalSection.isEditingName ? (
          <input
            aria-label="Account name"
            ref={props.generalSection.nameInputRef}
            value={props.generalSection.nameDraft}
            onChange={(event) => props.generalSection.onNameDraftChange(event.target.value)}
            onBlur={props.generalSection.onCommitName}
            onKeyDown={props.generalSection.onNameKeyDown}
          />
        ) : (
          <button
            type="button"
            onClick={props.generalSection.onStartEditingName}
            disabled={props.generalSection.disabled}
          >
            {props.generalSection.nameValue}
          </button>
        )}
        {props.generalSection.errorMessage ? <p role="alert">{props.generalSection.errorMessage}</p> : null}
        {props.credentialsSection}
        {props.footer}
        <div>{props.syncSection.heading}</div>
        {props.syncSection.note ? <p>{props.syncSection.note}</p> : null}
        {props.syncSection.setupProgressNote && <p role="status">{props.syncSection.setupProgressNote}</p>}
        {props.syncSection.errorMessage ? <p role="alert">{props.syncSection.errorMessage}</p> : null}
        <button type="button" onClick={() => props.syncSection.syncOnStartup.onChange(true)}>
          Enable startup sync
        </button>
        <button type="button" onClick={() => props.syncSection.keepReadItems.onChange("60")}>
          Select 60 days
        </button>
        {props.syncSection.onSyncNow && (
          <button
            type="button"
            onClick={props.syncSection.onSyncNow}
            disabled={props.syncSection.isSyncing || props.syncSection.actionsDisabled}
          >
            {props.syncSection.isSyncing ? props.syncSection.syncingLabel : props.syncSection.syncNowLabel}
          </button>
        )}
        {props.syncSection.onSecondaryAction && props.syncSection.secondaryActionLabel ? (
          <button
            type="button"
            onClick={props.syncSection.onSecondaryAction}
            disabled={props.syncSection.isSyncing || props.syncSection.actionsDisabled}
          >
            {props.syncSection.secondaryActionLabel}
          </button>
        ) : null}
        {props.syncSection.onDevCredentialsRecoveryAction && props.syncSection.devCredentialsRecoveryActionLabel ? (
          <button
            type="button"
            onClick={props.syncSection.onDevCredentialsRecoveryAction}
            disabled={props.syncSection.isDevCredentialsRecoveryInFlight}
          >
            {props.syncSection.isDevCredentialsRecoveryInFlight
              ? props.syncSection.devCredentialsRecoveryLoadingLabel
              : props.syncSection.devCredentialsRecoveryActionLabel}
          </button>
        ) : null}
        <ul>
          {props.syncSection.keepReadItems.options.map((option) => (
            <li key={option.value}>{option.label}</li>
          ))}
        </ul>
        <dl>
          {props.syncSection.statusRows?.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
          {props.generalSection.infoRows?.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        <input
          data-testid="opml-import-input"
          type="file"
          accept=".opml,.xml"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) {
              props.dangerZone.onImport(file);
            }
          }}
        />
        {props.dangerZone.dataSectionErrorMessage ? (
          <p role="alert">{props.dangerZone.dataSectionErrorMessage}</p>
        ) : null}
        <button type="button" onClick={() => {}} disabled={props.dangerZone.disabled}>
          {props.dangerZone.importLabel}
        </button>
        <button type="button" onClick={props.dangerZone.onExport} disabled={props.dangerZone.disabled}>
          {props.dangerZone.exportLabel}
        </button>
        {props.dangerZone.localSyncNotice ? <p>{props.dangerZone.localSyncNotice}</p> : null}
        {props.dangerZone.onOpenSync && props.dangerZone.localSyncOpenLabel ? (
          <button type="button" onClick={props.dangerZone.onOpenSync}>
            {props.dangerZone.localSyncOpenLabel}
          </button>
        ) : null}
        {props.dangerZone.feedTagTransferNotice ? <p>{props.dangerZone.feedTagTransferNotice}</p> : null}
        {props.dangerZone.onOpenSync && props.dangerZone.openSyncLabel ? (
          <button type="button" onClick={props.dangerZone.onOpenSync}>
            {props.dangerZone.openSyncLabel}
          </button>
        ) : null}
      </div>
    );
  },
}));

async function findLatestImportHandler() {
  await waitFor(() => {
    expect(accountDetailViewSpy.mock.calls.at(-1)?.[0].dangerZone.onImport).toEqual(expect.any(Function));
  });

  const call = accountDetailViewSpy.mock.calls.at(-1);
  if (!call) {
    throw new Error("Expected account detail view props to be recorded");
  }

  return call[0].dangerZone.onImport;
}

describe("AccountDetail", () => {
  beforeEach(async () => {
    accountDetailViewSpy.mockClear();
    await i18n.changeLanguage("en");
    useUiStore.setState(useUiStore.getInitialState());
    usePlatformStore.setState(usePlatformStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState({ settingsAccountId: "acc-1" });
  });

  it("keeps the account detail account contract schema-derived", () => {
    expectTypeOf<AccountDetailAccount>().toEqualTypeOf<AccountDto>();
  });

  it("links the data section to feed tag JSON transfer on the sync screen", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [{ ...sampleAccounts[0], id: "acc-1", name: "Local fixture", kind: "Local", server_url: null }];
      }
      return undefined;
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Feed tag JSON transfer is available from Sync and data.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open Sync and data settings" }));

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: "acc-1",
    });
  });

  it("links the data section to local sync folder settings on the sync screen", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [{ ...sampleAccounts[0], id: "acc-1", name: "Local fixture", kind: "Local", server_url: null }];
      }
      return undefined;
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("The local sync folder can be set up from Sync and data.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open Sync and data" }));

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: "acc-1",
    });
  });

  it("resets Secret edit and reveal state when switching FreshRSS accounts", async () => {
    const user = userEvent.setup();
    const accounts = [
      { ...sampleAccounts[1], id: "acc-1", name: "First FreshRSS", kind: "FreshRss" },
      { ...sampleAccounts[1], id: "acc-2", name: "Second FreshRSS", kind: "FreshRss" },
    ];
    const metadataReads: string[] = [];
    setupTauriMocks((command, args) => {
      if (command === "list_accounts") return accounts;
      if (command === "get_account_cloudflare_access") {
        metadataReads.push(String(args.accountId));
        return { status: "loaded", client_id: `${String(args.accountId)}-client-id` };
      }
      return undefined;
    });

    render(<AccountDetail />, { wrapper: createWrapper() });
    expect(await screen.findByRole("heading", { name: "First FreshRSS" })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Change saved Client Secret" }));
    const secretInput = screen.getByLabelText("Client Secret");
    await user.type(secretInput, "new-dummy-secret");
    await user.click(screen.getByRole("button", { name: "Show new Secret" }));
    expect(secretInput).toHaveAttribute("type", "text");

    act(() => useUiStore.setState({ settingsAccountId: "acc-2" }));

    expect(await screen.findByRole("heading", { name: "Second FreshRSS" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Change saved Client Secret" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Client Secret")).not.toBeInTheDocument();
    expect(metadataReads).toContain("acc-2");
  });

  it("offers a 60 day retention option and persists it through update_account_sync", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "Local",
              name: "Local",
              username: null,
              server_url: null,
              sync_interval_secs: 3600,
              sync_on_startup: false,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "update_account_sync":
          return {
            id: "acc-1",
            kind: "Local",
            name: "Local",
            username: null,
            server_url: null,
            sync_interval_secs: Number(args.syncIntervalSecs),
            sync_on_startup: Boolean(args.syncOnStartup),
            sync_on_wake: Boolean(args.syncOnWake),
            sync_enabled: Boolean(args.syncEnabled),
            keep_read_items_days: Number(args.keepReadItemsDays),
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("60 days")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Select 60 days" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "update_account_sync",
        args: {
          accountId: "acc-1",
          syncIntervalSecs: 3600,
          syncOnStartup: false,
          syncOnWake: false,
          keepReadItemsDays: 60,
          syncEnabled: true,
        },
      });
    });

    expect(accountDetailViewSpy).toHaveBeenCalled();
  });

  it("persists the startup sync toggle through update_account_sync", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "Local",
              name: "Local",
              username: null,
              server_url: null,
              sync_interval_secs: 3600,
              sync_on_startup: false,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "update_account_sync":
          return {
            id: "acc-1",
            kind: "Local",
            name: "Local",
            username: null,
            server_url: null,
            sync_interval_secs: Number(args.syncIntervalSecs),
            sync_on_startup: Boolean(args.syncOnStartup),
            sync_on_wake: Boolean(args.syncOnWake),
            sync_enabled: Boolean(args.syncEnabled),
            keep_read_items_days: Number(args.keepReadItemsDays),
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Enable startup sync" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "update_account_sync",
        args: {
          accountId: "acc-1",
          syncIntervalSecs: 3600,
          syncOnStartup: true,
          syncOnWake: false,
          keepReadItemsDays: 30,
          syncEnabled: true,
        },
      });
    });
  });

  it("shows setup recovery choices as separate credential, server URL, and cache clear rows", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    useUiStore.setState({
      accountSetupSession: {
        accountId: "acc-1",
        owner: "add-account",
        state: "failed",
        errorMessage: "Sync failed: unauthorized",
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Credential reset")).toBeInTheDocument();
    expect(screen.getByText("Update the username or API password, then test the connection.")).toBeInTheDocument();
    expect(screen.getByText("Server URL fix")).toBeInTheDocument();
    expect(screen.getByText("Cache clear")).toBeInTheDocument();
    expect(screen.getByText("Retry setup clears stale account status and feed cache first.")).toBeInTheDocument();
  });

  it("keeps malformed provider accounts visible as read-only quarantine state", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "DebugProvider",
            name: "Debug account",
            username: "debug-user",
            server_url: "not a url",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Debug account" })).toBeDisabled();
    expect(screen.getByText("Configuration needs attention")).toBeInTheDocument();
    expect(screen.getByText("Quarantined")).toBeInTheDocument();
    expect(screen.getByText("Delete this account, then add it again.")).toBeInTheDocument();

    await waitFor(() => {
      const lastCall = accountDetailViewSpy.mock.calls.at(-1)?.[0];
      expect(lastCall?.subtitle).toBe("Unknown provider kind: DebugProvider");
      expect(lastCall?.syncSection.syncOnStartup.disabled).toBe(true);
      expect(lastCall?.syncSection.keepReadItems.disabled).toBe(true);
      expect(lastCall?.syncSection.onSyncNow).toBeUndefined();
      expect(lastCall?.dangerZone.disabled).toBe(false);
    });
  });

  it("marks the sync section as syncing while global sync progress is active", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "Local",
            name: "Local",
            username: null,
            server_url: null,
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    useUiStore.setState({
      syncProgress: {
        active: true,
        sessionId: 1,
        kind: "manual_all",
        stage: "account_started",
        total: 2,
        completed: 1,
        currentAccountName: "Local",
        activeAccountIds: new Set(),
        lastSettledSessionId: 0,
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(accountDetailViewSpy).toHaveBeenCalled();
      const lastCall = accountDetailViewSpy.mock.calls[accountDetailViewSpy.mock.calls.length - 1];
      expect(lastCall?.[0].syncSection.isSyncing).toBe(true);
    });
  });

  it("shows scheduler retry details in the sync section when the account is in backoff", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      if (cmd === "get_account_sync_status") {
        return {
          last_success_at: "2026-04-13T03:00:00Z",
          last_error: "Network timeout",
          error_count: 2,
          next_retry_at: "2099-04-13T03:15:00Z",
        };
      }
      return null;
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await waitFor(() => {
      const lastCall = accountDetailViewSpy.mock.calls[accountDetailViewSpy.mock.calls.length - 1];
      expect(lastCall?.[0].syncSection.statusRows).toEqual([
        expect.objectContaining({ label: "Last synced" }),
        expect.objectContaining({
          label: "Next automatic retry",
          value: expect.any(String),
        }),
        { label: "Consecutive sync failures", value: "2 failures" },
        { label: "Last sync error", value: "Network timeout" },
      ]);
    });
  });

  it("shows dev credential recovery only when dev file credentials failed because the store is oversized", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "get_platform_info":
          return {
            kind: "macos",
            capabilities: {
              supports_reading_list: true,
              supports_background_browser_open: true,
              supports_runtime_window_icon_replacement: true,
              supports_native_browser_navigation: true,
              uses_dev_file_credentials: true,
            },
          };
        case "get_account_sync_status":
          return {
            last_success_at: null,
            last_error:
              "Keychain error: Dev store exceeds maximum size of 65536 bytes Dev credential store may be corrupted or inaccessible.",
            error_count: 3,
            next_retry_at: null,
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Recover Dev credentials" })).toBeInTheDocument();
  });

  it("does not show dev credential recovery for native keyring oversized-looking errors", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "get_account_sync_status":
          return {
            last_success_at: null,
            last_error: "Keychain error: Dev store exceeds maximum size of 65536 bytes",
            error_count: 3,
            next_retry_at: null,
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await screen.findByText("Last sync error");
    expect(screen.queryByRole("button", { name: "Recover Dev credentials" })).not.toBeInTheDocument();
  });

  it("calls the dev credential reset command from the sync error recovery action", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "get_platform_info":
          return {
            kind: "macos",
            capabilities: {
              supports_reading_list: true,
              supports_background_browser_open: true,
              supports_runtime_window_icon_replacement: true,
              supports_native_browser_navigation: true,
              uses_dev_file_credentials: true,
            },
          };
        case "get_account_sync_status":
          return {
            last_success_at: null,
            last_error:
              "Keychain error: Dev store exceeds maximum size of 65536 bytes Dev credential store may be corrupted or inaccessible.",
            error_count: 3,
            next_retry_at: null,
          };
        case "reset_oversized_dev_credentials_store":
          return true;
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Recover Dev credentials" }));

    await waitFor(() => {
      expect(calls.some((call) => call.cmd === "reset_oversized_dev_credentials_store")).toBe(true);
    });
    expect(useUiStore.getState().toastMessage).toEqual({
      message: "Dev credentials were moved aside. Restart the app and reconnect accounts.",
    });
  });

  it("refreshes the sync status after a successful manual sync", async () => {
    const user = userEvent.setup();
    let statusCallCount = 0;

    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "get_account_sync_status":
          statusCallCount += 1;
          return statusCallCount === 1
            ? {
                last_success_at: "2026-04-13T03:00:00Z",
                last_error: "Network timeout",
                error_count: 2,
                next_retry_at: "2026-04-13T03:15:00Z",
              }
            : {
                last_success_at: "2026-04-13T03:20:00Z",
                last_error: null,
                error_count: 0,
                next_retry_at: null,
              };
        case "trigger_sync_account":
          return {
            synced: true,
            total: 1,
            succeeded: 1,
            failed: [],
            warnings: [],
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await waitFor(() => {
      const firstResolvedCall = accountDetailViewSpy.mock.calls[accountDetailViewSpy.mock.calls.length - 1];
      expect(firstResolvedCall?.[0].syncSection.statusRows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            label: "Last sync error",
            value: "Network timeout",
          }),
        ]),
      );
    });

    await user.click(await screen.findByRole("button", { name: "Sync now" }));

    await waitFor(() => {
      const lastCall = accountDetailViewSpy.mock.calls[accountDetailViewSpy.mock.calls.length - 1];
      expect(lastCall?.[0].syncSection.statusRows).toEqual([expect.objectContaining({ label: "Last synced" })]);
    });
    expect(statusCallCount).toBeGreaterThanOrEqual(2);
  });

  it("marks the sync section as syncing for the active manual account", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "Local",
            name: "Local",
            username: null,
            server_url: null,
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    useUiStore.setState({
      syncProgress: {
        active: true,
        sessionId: 2,
        kind: "manual_account",
        stage: "account_started",
        total: 1,
        completed: 0,
        currentAccountName: "Local",
        activeAccountIds: new Set(["acc-1"]),
        lastSettledSessionId: 0,
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await waitFor(() => {
      const lastCall = accountDetailViewSpy.mock.calls[accountDetailViewSpy.mock.calls.length - 1];
      expect(lastCall?.[0].syncSection.isSyncing).toBe(true);
    });
  });

  it("shows setup mode messaging while the first sync is in progress", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    useUiStore.setState({
      accountSetupSession: {
        accountId: "acc-1",
        owner: "add-account",
        state: "syncing",
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Initial setup in progress")).toBeInTheDocument();
    expect(screen.getByText("2 of 2: Credentials saved. Connecting and fetching subscriptions…")).toBeInTheDocument();
    expect(
      screen.getByText(
        "We are finishing the first sync so this account is ready for the unread view. This screen cannot be closed until sync finishes.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Setting up…" })).toBeDisabled();
  });

  it("shows retry and credential-edit actions after setup failure", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    useUiStore.setState({
      accountSetupSession: {
        accountId: "acc-1",
        owner: "add-account",
        state: "failed",
        errorMessage: "Sync failed: Authentication failed",
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Could not finish setup")).toBeInTheDocument();
    expect(screen.getByText("Sync failed: Authentication failed")).toBeInTheDocument();
    expect(screen.getByText(/Credentials were saved when you added this account/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry setup" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit credentials" })).toBeInTheDocument();
  });

  it.each(["username", "password", "server-url", "client-secret", "access-removal"])(
    "blocks setup retry until the %s draft is saved and its connection check finishes",
    async (field) => {
      const user = userEvent.setup();
      const calls: string[] = [];
      const verification = createDeferred<AccountDto>();
      let account: AccountDto = {
        id: "acc-1",
        kind: "FreshRss",
        name: "FreshRSS",
        username: "user",
        server_url: "https://freshrss.example.com",
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
      };
      setupTauriMocks((cmd, args) => {
        calls.push(cmd);
        switch (cmd) {
          case "list_accounts":
            return [account];
          case "get_account_cloudflare_access":
            return { status: "loaded", client_id: "dummy-id" };
          case "update_account_credentials":
            account = {
              ...account,
              server_url: typeof args.serverUrl === "string" ? args.serverUrl : account.server_url,
              username: typeof args.username === "string" ? args.username : account.username,
            };
            return account;
          case "test_account_connection":
            return verification.promise;
          case "trigger_sync_account":
            return { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] };
          default:
            return null;
        }
      });
      useUiStore.setState({
        accountSetupSession: {
          accountId: account.id,
          owner: "add-account",
          state: "failed",
          errorMessage: "Authentication failed",
        },
      });
      render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });
      await screen.findByRole("button", { name: "Retry setup" });
      if (field === "password") {
        await user.type(await findPasswordInput(), "dummy-new-password");
      } else if (field === "username") {
        const input = screen.getByRole("textbox", { name: "Username" });
        await user.clear(input);
        await user.type(input, "new-user");
      } else if (field === "server-url") {
        const input = await screen.findByRole("textbox", { name: "Server URL" });
        await user.clear(input);
        await user.type(input, "https://freshrss.example.com/reader");
      } else if (field === "client-secret") {
        await user.click(await screen.findByRole("button", { name: "Change saved Client Secret" }));
        await user.type(await screen.findByLabelText("Client Secret"), "dummy-new-secret");
      } else {
        await user.click(await screen.findByRole("switch", { name: "Cloudflare Access" }));
      }

      await user.click(screen.getByRole("button", { name: "Retry setup" }));
      expect(calls).not.toContain("trigger_sync_account");
      expect(calls).not.toContain("update_account_credentials");
      expect(useUiStore.getState().accountSetupSession?.state).toBe("failed");
      expect(useUiStore.getState().toastMessage?.message).toContain("Save & test connection");
      expect(screen.getByRole("textbox", { name: "Server URL" })).toHaveFocus();
      expect(screen.queryByRole("button", { name: "Check connection" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Save & test connection" }));
      await waitFor(() => expect(calls).toContain("test_account_connection"));
      expect(screen.getByRole("button", { name: "Retry setup" })).toBeDisabled();
      expect(screen.getByRole("textbox", { name: "Server URL" })).toBeDisabled();
      expect(calls).not.toContain("trigger_sync_account");

      await act(async () => verification.resolve({ ...account, connection_verification_status: "verified" }));
      await screen.findByRole("button", { name: "Connection verified" });
      await user.click(screen.getByRole("button", { name: "Retry setup" }));
      await waitFor(() => expect(calls).toContain("trigger_sync_account"));
      expect(calls.indexOf("update_account_credentials")).toBeLessThan(calls.indexOf("trigger_sync_account"));
    },
  );

  it("closes settings and lands on unread after setup retry succeeds", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "trigger_sync_account":
          return {
            synced: true,
            total: 1,
            succeeded: 1,
            failed: [],
            warnings: [],
          };
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "acc-1",
      selectedAccountId: "acc-1",
      accountSetupSession: {
        accountId: "acc-1",
        owner: "add-account",
        state: "failed",
        errorMessage: "Sync failed: Authentication failed",
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Retry setup" }));

    await waitFor(() => {
      expect(useUiStore.getState().settingsOpen).toBe(false);
      expect(useUiStore.getState().selection).toEqual({
        type: "smart",
        kind: "unread",
      });
      expect(useUiStore.getState().viewMode).toBe("unread");
      expect(useUiStore.getState().accountSetupSession).toBeNull();
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "Setup complete",
      });
    });
  });

  it("waits for credential persistence before testing the connection", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    const resolveCredentialSaves: Array<() => void> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "update_account_credentials":
          return new Promise((resolve) => {
            resolveCredentialSaves.push(() =>
              resolve({
                id: "acc-1",
                kind: "FreshRss",
                name: "FreshRSS",
                username: "user",
                server_url: "https://freshrss.example.com",
                sync_interval_secs: 3600,
                sync_on_startup: true,
                sync_on_wake: false,
                sync_enabled: true,
                keep_read_items_days: 30,
              }),
            );
          });
        case "test_account_connection":
          return {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
            connection_verification_status: "verified",
            connection_verified_at: "2026-04-19T05:32:00Z",
            connection_verification_error: null,
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });

    const passwordInput = await findPasswordInput();
    expect(passwordInput).toHaveAttribute("placeholder", "Enter new API password");
    expect(passwordInput).toHaveValue("••••••••");
    await user.click(passwordInput);
    await user.type(passwordInput, "new-secret");

    const clickPromise = user.click(screen.getByRole("button", { name: "Save & test connection" }));

    await waitFor(() => {
      expect(calls.filter((call) => call.cmd === "update_account_credentials")).toHaveLength(1);
    });
    expect(calls.some((call) => call.cmd === "test_account_connection")).toBe(false);
    expect(useUiStore.getState().settingsLoading).toBe(false);

    if (!resolveCredentialSaves[0]) {
      throw new Error("credential save promise was never created");
    }
    resolveCredentialSaves[0]();
    await clickPromise;

    await waitFor(() => {
      expect(calls.filter((call) => call.cmd === "test_account_connection")).toHaveLength(1);
    });
  });

  describe("pane action bar", () => {
    const freshRssAccount = {
      id: "acc-1",
      kind: "FreshRss",
      name: "FreshRSS",
      username: "user",
      server_url: "https://freshrss.example.com",
      sync_interval_secs: 3600,
      sync_on_startup: true,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
    };

    it("offers only the connection check while nothing is unsaved", async () => {
      setupTauriMocks((cmd) => (cmd === "list_accounts" ? [freshRssAccount] : undefined));

      render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });

      expect(await screen.findByRole("button", { name: "Check connection" })).toBeEnabled();
      expect(screen.queryByText("You have unsaved changes")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Discard" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save & test connection" })).not.toBeInTheDocument();
    });

    it("swaps to discard and save-and-test with a status message once a draft exists, and discard restores the saved state", async () => {
      const user = userEvent.setup();
      setupTauriMocks((cmd) => (cmd === "list_accounts" ? [freshRssAccount] : undefined));

      render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });

      const passwordInput = await findPasswordInput();
      await user.click(passwordInput);
      await user.type(passwordInput, "new-secret");

      expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save & test connection" })).toBeEnabled();
      expect(screen.queryByRole("button", { name: "Check connection" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Discard" }));

      expect(await screen.findByRole("button", { name: "Check connection" })).toBeEnabled();
      expect(screen.queryByText("You have unsaved changes")).not.toBeInTheDocument();
      expect(await findPasswordInput()).toHaveValue("••••••••");
    });

    it("keeps the unsaved layout while saving, locks both buttons, and ignores a second press", async () => {
      const user = userEvent.setup();
      const calls: string[] = [];
      const credentialSave = createDeferred<unknown>();

      setupTauriMocks((cmd) => {
        calls.push(cmd);
        switch (cmd) {
          case "list_accounts":
            return [freshRssAccount];
          case "update_account_credentials":
            return credentialSave.promise;
          case "test_account_connection":
            return { ...freshRssAccount, connection_verification_status: "verified" };
          default:
            return undefined;
        }
      });

      render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });

      const passwordInput = await findPasswordInput();
      await user.click(passwordInput);
      await user.type(passwordInput, "new-secret");
      await user.click(screen.getByRole("button", { name: "Save & test connection" }));

      const testingButton = await screen.findByRole("button", { name: "Saving…" });
      expect(testingButton).toBeDisabled();
      expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: "Check connection" })).not.toBeInTheDocument();

      await user.click(testingButton);
      expect(calls.filter((cmd) => cmd === "update_account_credentials")).toHaveLength(1);

      await act(async () => credentialSave.resolve({ ...freshRssAccount, connection_verification_status: "verified" }));

      expect(await screen.findByRole("button", { name: "Connection verified" })).toBeEnabled();
      expect(screen.queryByText("You have unsaved changes")).not.toBeInTheDocument();
      expect(calls.filter((cmd) => cmd === "test_account_connection")).toHaveLength(1);
    });
  });

  it("shows a masked password after credential changes are saved", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "update_account_credentials":
          return {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          };
        case "test_account_connection":
          return {
            id: "acc-1",
            kind: "FreshRss",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
            connection_verification_status: "verified",
            connection_verified_at: "2026-04-19T05:32:00Z",
            connection_verification_error: null,
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });

    const passwordInput = await findPasswordInput();
    await user.click(passwordInput);
    await user.type(passwordInput, "new-secret");
    await user.click(await screen.findByRole("button", { name: "Save & test connection" }));

    await waitFor(() => {
      expect(calls.filter((call) => call.cmd === "update_account_credentials")).toHaveLength(1);
      expect(calls.filter((call) => call.cmd === "test_account_connection")).toHaveLength(1);
      expect(passwordInput).toHaveValue("••••••••");
    });

    await user.click(passwordInput);
    await waitFor(() => {
      expect(passwordInput).toHaveValue("");
    });
  });

  it("locks credential fields while saving", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    const resolveCredentialSaves: Array<() => void> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "update_account_credentials":
          return new Promise((resolve) => {
            resolveCredentialSaves.push(() =>
              resolve({
                id: "acc-1",
                kind: "FreshRss",
                name: "FreshRSS",
                username: "saved-user",
                server_url: "https://saved.example.com",
                sync_interval_secs: 3600,
                sync_on_startup: true,
                sync_on_wake: false,
                sync_enabled: true,
                keep_read_items_days: 30,
              }),
            );
          });
        case "copy_to_clipboard":
          return null;
        case "test_account_connection":
          return {
            id: "acc-1",
            kind: "FreshRss",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
            connection_verification_status: "verified",
            connection_verified_at: "2026-04-19T05:32:00Z",
            connection_verification_error: null,
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetailWithSaveBarHarness />, { wrapper: createWrapper() });

    const serverUrlInput = await screen.findByRole("textbox", {
      name: "Server URL",
    });
    await user.clear(serverUrlInput);
    await user.type(serverUrlInput, "https://first-draft.example.com");
    const firstSaveClick = user.click(await screen.findByRole("button", { name: "Save & test connection" }));

    await waitFor(() => {
      expect(calls.filter((call) => call.cmd === "update_account_credentials")).toHaveLength(1);
      expect(calls.filter((call) => call.cmd === "test_account_connection")).toHaveLength(0);
    });

    expect(serverUrlInput).toBeDisabled();
    if (!resolveCredentialSaves[0]) throw new Error("credential save promise was never created");
    resolveCredentialSaves[0]();
    await firstSaveClick;
    await waitFor(() => expect(calls.filter((call) => call.cmd === "test_account_connection")).toHaveLength(1));
  });

  it("lists the last successful sync in the sync section without a header connection status", async () => {
    const now = new Date();
    const localTodayAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 1, 6).toISOString();

    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [buildFreshRssAccountFixture({ connection_verification_status: "verified" })];
        case "get_account_sync_status":
          return { last_success_at: localTodayAt, last_error: null, error_count: 0, next_retry_at: null };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Last synced")).toBeInTheDocument();
    expect(screen.getByText("Today 01:06")).toBeInTheDocument();
    expect(screen.queryByText("Verified")).not.toBeInTheDocument();
  });

  const pastSyncSuccessAt = "2020-01-06T01:06:00Z";
  const pastSyncSuccessDate = new Date(pastSyncSuccessAt);
  // Derived, not a literal: the formatter renders in the machine's local timezone and the
  // test environment pins none.
  const pastSyncSuccessDetail = `${pastSyncSuccessDate.toLocaleDateString("en", { month: "short", day: "numeric" })} ${pastSyncSuccessDate.toLocaleTimeString(
    "en",
    { hour: "2-digit", minute: "2-digit", hour12: false },
  )}`;

  function buildFreshRssAccountFixture(
    overrides: Partial<
      Pick<AccountDto, "connection_verification_status" | "connection_verified_at" | "connection_verification_error">
    >,
  ): AccountDto {
    return {
      id: "acc-1",
      kind: "FreshRss",
      name: "FreshRSS",
      username: "user",
      server_url: "https://freshrss.example.com",
      sync_interval_secs: 3600,
      sync_on_startup: true,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
      ...overrides,
    };
  }

  it("lists a past last successful sync with its date", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [buildFreshRssAccountFixture({ connection_verification_status: "verified" })];
        case "get_account_sync_status":
          return { last_success_at: pastSyncSuccessAt, last_error: null, error_count: 0, next_retry_at: null };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Last synced")).toBeInTheDocument();
    expect(screen.getByText(pastSyncSuccessDetail)).toBeInTheDocument();
  });

  it("omits the last synced row when nothing has synced yet but other status rows load", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [buildFreshRssAccountFixture({})];
        case "get_account_sync_status":
          return { last_success_at: null, last_error: null, error_count: 2, next_retry_at: null };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Consecutive sync failures")).toBeInTheDocument();
    expect(screen.queryByText("Last synced")).not.toBeInTheDocument();
  });

  it("lists the last successful sync for a Local account", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "Local",
              name: "Local",
              username: null,
              server_url: null,
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "get_account_sync_status":
          return { last_success_at: pastSyncSuccessAt, last_error: null, error_count: 0, next_retry_at: null };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByText("Last synced")).toBeInTheDocument();
    expect(screen.getByText(pastSyncSuccessDetail)).toBeInTheDocument();
  });

  it("shows the stored authentication failure in the server section after a failed verification", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            buildFreshRssAccountFixture({
              connection_verification_status: "error",
              connection_verified_at: null,
              connection_verification_error: "Authentication failed",
            }),
          ];
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("Authentication failed");
    expect(within(notice).getByRole("button", { name: "Retry Check" })).toBeInTheDocument();
  });

  it("lets a current Cloudflare Access failure replace the stored authentication failure notice", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            buildFreshRssAccountFixture({
              connection_verification_status: "error",
              connection_verified_at: null,
              connection_verification_error: "Authentication failed",
            }),
          ];
        case "get_account_cloudflare_access":
          throw new Error("keychain read failed");
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    const notice = await screen.findByRole("alert");
    expect(notice).not.toHaveTextContent("Authentication failed");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it.each(["verified", "unverified"] as const)(
    "shows no authentication failure notice for a %s account",
    async (status) => {
      setupTauriMocks((cmd) => {
        switch (cmd) {
          case "list_accounts":
            return [buildFreshRssAccountFixture({ connection_verification_status: status })];
          default:
            return undefined;
        }
      });

      render(<AccountDetail />, { wrapper: createWrapper() });

      await screen.findByRole("button", { name: "Enable startup sync" });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("treats an unsuccessful connection test result as a failure toast", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "test_account_connection":
          throw {
            type: "UserVisible",
            message: "Connection failed: connection could not be verified",
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Check connection" }));

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage).not.toBeNull();
    });
    expect(useUiStore.getState().toastMessage?.message).toContain("Connection failed");
    expect(useUiStore.getState().toastMessage?.message).not.toBe("Connection successful");
  });

  it("copies the server URL from account credentials", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "copy_to_clipboard":
          return null;
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Copy server URL" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "copy_to_clipboard",
        args: { text: "https://freshrss.example.com" },
      });
    });
  });

  it("shows a failure toast without invoking clipboard when server URL is empty", async () => {
    const user = userEvent.setup();
    const showToast = vi.fn();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    useUiStore.setState({ showToast });

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "   ",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Copy server URL" }));

    expect(calls.some((call) => call.cmd === "copy_to_clipboard")).toBe(false);
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed to copy server URL: Server URL is required", severity: "error" }),
    );
  });

  it.each(accountDetailCopyFailureLocaleCases)(
    "wraps server URL copy failures in the %s locale toast",
    async (language, expectedMessage) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      const showToast = vi.fn();
      useUiStore.setState({ showToast });

      setupTauriMocks((cmd) => {
        switch (cmd) {
          case "list_accounts":
            return [
              {
                id: "acc-1",
                kind: "FreshRss",
                name: "FreshRSS",
                username: "user",
                server_url: "https://freshrss.example.com",
                sync_interval_secs: 3600,
                sync_on_startup: true,
                sync_on_wake: false,
                sync_enabled: true,
                keep_read_items_days: 30,
              },
            ];
          case "copy_to_clipboard":
            throw { type: "UserVisible", message: "Clipboard unavailable" };
          default:
            return undefined;
        }
      });

      render(<AccountDetail />, { wrapper: createWrapper() });

      await user.click(
        await screen.findByRole("button", {
          name: i18n.t("settings:account.copy_server_url"),
        }),
      );

      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith(
          expect.objectContaining({ message: expectedMessage, severity: "error" }),
        );
      });
      expect(showToast).not.toHaveBeenCalledWith(expect.objectContaining({ message: "Clipboard unavailable" }));
    },
  );

  it("reports the actual OPML filename and opens the save location only when requested", async () => {
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    showSaveDialogMock.mockReset();
    showSaveDialogMock.mockResolvedValue("/tmp/private/FreshRSS-feeds.txt");

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "export_opml_to_file":
          return { file_name: "FreshRSS-feeds.txt.opml", export_id: "de305d54-75b4-431b-adb2-eb6b9e546014" };
        case "reveal_exported_opml":
          return null;
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });
    const exportButton = await screen.findByRole("button", {
      name: "Export OPML",
    });

    fireEvent.click(exportButton);

    await waitFor(() => {
      expect(calls).toContainEqual(
        expect.objectContaining({
          cmd: "export_opml_to_file",
          args: expect.objectContaining({ accountId: "acc-1", path: "/tmp/private/FreshRSS-feeds.txt" }),
        }),
      );
    });
    expect(showSaveDialogMock).toHaveBeenCalledWith({
      defaultPath: "FreshRSS-feeds.opml",
      filters: [{ name: "OPML", extensions: ["opml"] }],
    });
    await waitFor(() => expect(useUiStore.getState().toastMessage?.message).toBe("Saved to FreshRSS-feeds.txt.opml"));
    expect(calls.some(({ cmd }) => cmd === "reveal_exported_opml")).toBe(false);
    const [action] = useUiStore.getState().toastMessage?.actions ?? [];
    expect(action?.label).toBe("Open save location");
    await act(async () => action?.onClick());
    expect(calls).toContainEqual(
      expect.objectContaining({
        cmd: "reveal_exported_opml",
        args: { exportId: "de305d54-75b4-431b-adb2-eb6b9e546014" },
      }),
    );
  });

  it("summarizes OPML results and opens subscriptions for the importing Local account", async () => {
    useUiStore.setState({ settingsOpen: true, settingsCategory: "accounts", selectedAccountId: "acc-2" });
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "Local",
              name: "Local",
              username: null,
              server_url: null,
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "import_opml":
          return { feeds: [sampleFeeds[0]], duplicate_count: 2 };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    const onImport = await findLatestImportHandler();
    await act(async () => {
      await onImport(new File(['<opml version="2.0"><body /></opml>'], "feeds.opml", { type: "text/xml" }));
    });

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "import_opml",
        args: {
          accountId: "acc-1",
          opmlContent: '<opml version="2.0"><body /></opml>',
        },
      });
    });
    expect(useUiStore.getState().toastMessage).toEqual({
      message: "OPML imported: 1 added, 2 duplicates skipped.",
    });
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: false,
      subscriptionsWorkspace: { accountId: "acc-1", kind: "index" },
    });
  });

  it("wraps OPML import failures in the localized account toast", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });

    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "Local",
              name: "Local",
              username: null,
              server_url: null,
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "import_opml":
          throw { type: "UserVisible", message: "Invalid OPML" };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    const onImport = await findLatestImportHandler();
    await act(async () => {
      await onImport(new File(["not opml"], "broken.opml", { type: "text/xml" }));
    });

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Failed to import OPML: Invalid OPML", severity: "error" }),
      );
      expect(screen.getByRole("alert")).toHaveTextContent("Failed to import OPML: Invalid OPML");
    });
  });

  it("shows a warning toast when account sync completes with anomalies", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    const originalShowToast = useUiStore.getState().showToast;
    const showToast = vi.fn(originalShowToast);
    useUiStore.setState({ showToast });

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "trigger_sync_account":
          return {
            synced: true,
            total: 1,
            succeeded: 1,
            failed: [],
            warnings: [
              {
                account_id: "acc-1",
                account_name: "FreshRSS",
                message: "Skipped 3 entries.",
              },
            ],
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Sync now" }));

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Sync completed with warnings.",
          severity: "warning",
          context: expect.objectContaining({ accountName: "FreshRSS" }),
          actions: expect.arrayContaining([expect.objectContaining({ label: "History and logs" })]),
        }),
      );
    });
    expect(calls.map((call) => call.cmd)).toEqual(
      expect.arrayContaining(["trigger_sync_account", "record_notification_history_entry"]),
    );
  });

  it("shows a retry-pending toast when account sync queues another attempt", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    const originalShowToast = useUiStore.getState().showToast;
    const showToast = vi.fn(originalShowToast);
    useUiStore.setState({ showToast });

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "trigger_sync_account":
          return {
            synced: true,
            total: 1,
            succeeded: 1,
            failed: [],
            warnings: [
              {
                account_id: "acc-1",
                account_name: "FreshRSS",
                message: "Local change will retry on the next sync.",
                kind: "retry_pending",
              },
            ],
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Sync now" }));

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Some changes will retry on the next sync.",
          severity: "warning",
          context: expect.objectContaining({ accountName: "FreshRSS" }),
          actions: expect.arrayContaining([expect.objectContaining({ label: "History and logs" })]),
        }),
      );
    });
    expect(calls.map((call) => call.cmd)).toEqual(
      expect.arrayContaining(["trigger_sync_account", "record_notification_history_entry"]),
    );
  });

  it("does not toggle settings-wide loading for manual account sync", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "trigger_sync_account":
          return {
            synced: true,
            total: 1,
            succeeded: 1,
            failed: [],
            warnings: [],
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Sync now" }));

    expect(useUiStore.getState().settingsLoading).toBe(false);
  });

  it("guards manual sync against duplicate in-flight actions", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let resolveSync: (() => void) | undefined;

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "trigger_sync_account":
          return new Promise((resolve) => {
            resolveSync = () =>
              resolve({
                synced: true,
                total: 1,
                succeeded: 1,
                failed: [],
                warnings: [],
              });
          });
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Sync now" }));
    expect(await screen.findByRole("button", { name: /Syncing/ })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /Syncing/ }));

    expect(calls.filter((call) => call.cmd === "trigger_sync_account")).toHaveLength(1);

    if (!resolveSync) {
      throw new Error("sync promise was never created");
    }
    resolveSync();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sync now" })).not.toBeDisabled();
    });
  });

  it("guards setup retry against duplicate in-flight actions and disables edit credentials", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let resolveSync: (() => void) | undefined;

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: "FreshRSS",
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "trigger_sync_account":
          return new Promise((resolve) => {
            resolveSync = () =>
              resolve({
                synced: true,
                total: 1,
                succeeded: 1,
                failed: [],
                warnings: [],
              });
          });
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "acc-1",
      selectedAccountId: "acc-1",
      accountSetupSession: {
        accountId: "acc-1",
        owner: "add-account",
        state: "failed",
        errorMessage: "Sync failed: Authentication failed",
      },
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Retry setup" }));
    expect(await screen.findByRole("button", { name: "Setting up…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Edit credentials" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Setting up…" }));

    expect(calls.filter((call) => call.cmd === "trigger_sync_account")).toHaveLength(1);

    if (!resolveSync) {
      throw new Error("sync promise was never created");
    }
    resolveSync();

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toBeNull();
    });
  });

  it("uses the localized server heading for FreshRSS credentials", async () => {
    await i18n.changeLanguage("ja");

    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return [
          {
            id: "acc-1",
            kind: "FreshRss",
            name: "FreshRSS",
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ];
      }
      return null;
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { level: 3, name: "サーバー" })).toBeInTheDocument();
  });

  it("renames the account and updates the visible title", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let accountName = "FreshRSS";

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_accounts":
          return [
            {
              id: "acc-1",
              kind: "FreshRss",
              name: accountName,
              username: "user",
              server_url: "https://freshrss.example.com",
              sync_interval_secs: 3600,
              sync_on_startup: true,
              sync_on_wake: false,
              sync_enabled: true,
              keep_read_items_days: 30,
            },
          ];
        case "rename_account":
          accountName = String(args.name);
          return {
            id: "acc-1",
            kind: "FreshRss",
            name: accountName,
            username: "user",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          };
        default:
          return undefined;
      }
    });

    render(<AccountDetail />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "FreshRSS" }));
    const input = await screen.findByRole("textbox", { name: "Account name" });
    await user.clear(input);
    await user.type(input, "  Team FreshRSS  ");
    fireEvent.blur(input);

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "rename_account",
        args: { accountId: "acc-1", name: "Team FreshRSS" },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "Team FreshRSS" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Team FreshRSS" })).toBeInTheDocument();
    });
  });
});
