import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AccountDetail } from "@/components/settings/account-detail";
import { SettingsDirtyStateRegistryProvider } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { SettingsModal } from "@/components/settings/settings-modal";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

function buildFreshRssAccounts() {
  return sampleAccounts.map((account) => (account.id === "acc-2" ? { ...account, kind: "FreshRss" } : account));
}

function freshRssAccount() {
  const account = buildFreshRssAccounts().find((candidate) => candidate.id === "acc-2");
  if (account === undefined) {
    throw new Error("Expected the FreshRSS sample account");
  }
  return account;
}

const scrollIntoViewMock = vi.fn();
let originalScrollIntoView: typeof Element.prototype.scrollIntoView;

function renderAccountDetail() {
  return render(
    <SettingsDirtyStateRegistryProvider>
      <AccountDetail />
    </SettingsDirtyStateRegistryProvider>,
    { wrapper: createWrapper() },
  );
}

async function findPasswordInput() {
  const input = await screen.findByLabelText("API password");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("Expected password field to be an input element");
  }
  return input;
}

describe("AccountDetail connection failure visibility", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    scrollIntoViewMock.mockReset();
    useUiStore.setState(useUiStore.getInitialState());
    usePlatformStore.setState(usePlatformStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState({ settingsAccountId: "acc-2" });
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it("reveals the inline connection failure after the fixed bar check and keeps it once the toast clears", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return { status: "loaded", client_id: null };
      if (cmd === "test_account_connection") throw new Error("timeout");
      return undefined;
    });

    renderAccountDetail();
    await user.click(await screen.findByRole("button", { name: "Check connection" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Connection failed: timeout");
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    expect(scrollIntoViewMock.mock.contexts.at(-1)).toBe(alert);
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: "nearest" });

    act(() => useUiStore.setState({ toastMessage: null }));
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(alert).toHaveTextContent("Connection failed: timeout");
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
  });

  it("reveals the saved-but-unconfirmed warning without showing the fixed bar as unsaved", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return { status: "loaded", client_id: null };
      if (cmd === "update_account_credentials") return freshRssAccount();
      if (cmd === "test_account_connection") throw new Error("invalid credentials");
      return undefined;
    });

    renderAccountDetail();
    await user.type(await findPasswordInput(), "new-secret");
    await user.click(await screen.findByRole("button", { name: "Save & test connection" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Saved, but the connection couldn’t be confirmed: invalid credentials");
    expect(screen.getByRole("button", { name: "Check connection" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Save & test connection" })).not.toBeInTheDocument();
    expect(screen.queryByText("You have unsaved changes")).not.toBeInTheDocument();
    const actionBar = screen.getByTestId("account-action-bar");
    expect(within(actionBar).queryByText(/Saved, but the connection/)).not.toBeInTheDocument();
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    expect(scrollIntoViewMock.mock.contexts.at(-1)).toBe(alert);
  });

  it("reveals the password notice with its retry action for a structured failure after saving", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return { status: "loaded", client_id: null };
      if (cmd === "update_account_credentials") return freshRssAccount();
      if (cmd === "test_account_connection") {
        throw {
          type: "UserVisible",
          message: "Keychain error: dummy",
          credential_failure: { target: "password", cause: "not_allowed" },
        };
      }
      return undefined;
    });

    renderAccountDetail();
    await user.type(await findPasswordInput(), "new-secret");
    await user.click(await screen.findByRole("button", { name: "Save & test connection" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Saved, but the connection couldn’t be confirmed.");
    expect(alert).toHaveTextContent(/Couldn’t continue because access to .+ wasn’t allowed\./);
    expect(within(alert).getByRole("button", { name: "Retry Check" })).toBeEnabled();
    expect(alert).toHaveAttribute("data-credential-failure-notice", "password");
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    expect(scrollIntoViewMock.mock.contexts.at(-1)).toBe(alert);
    expect(screen.getByRole("button", { name: "Check connection" })).toBeEnabled();
  });

  it("reveals again when the same connection failure recurs", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return { status: "loaded", client_id: null };
      if (cmd === "test_account_connection") throw new Error("timeout");
      return undefined;
    });

    renderAccountDetail();
    const checkButton = await screen.findByRole("button", { name: "Check connection" });
    await user.click(checkButton);
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));

    await waitFor(() => expect(screen.getByRole("button", { name: "Check connection" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Check connection" }));
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(2));
    expect(scrollIntoViewMock.mock.contexts.at(-1)).toBe(screen.getByRole("alert"));
  });

  it("reveals the Cloudflare Access failure notice once its metadata finishes loading", async () => {
    const user = userEvent.setup();
    const metadata = createDeferred<unknown>();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return metadata.promise;
      if (cmd === "test_account_connection") {
        throw {
          type: "UserVisible",
          message: "Keychain error: dummy",
          credential_failure: { target: "cloudflare_access", cause: "not_allowed" },
        };
      }
      return undefined;
    });

    renderAccountDetail();
    expect(await screen.findByText("Checking Cloudflare Access settings…")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Check connection" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check connection" })).toBeEnabled());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    await act(async () => {
      metadata.resolve({ status: "loaded", client_id: null });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-credential-failure-notice", "cloudflare_access");
    await waitFor(() => expect(scrollIntoViewMock).toHaveBeenCalledTimes(1));
    expect(scrollIntoViewMock.mock.contexts.at(-1)).toBe(alert);
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: "nearest" });
  });

  it("does not scroll to a later Access notice after a successful check resolved the original failure", async () => {
    const user = userEvent.setup();
    const metadata = createDeferred<unknown>();
    let connectionAttempts = 0;
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return metadata.promise;
      if (cmd === "test_account_connection") {
        connectionAttempts += 1;
        if (connectionAttempts === 1) {
          throw {
            type: "UserVisible",
            message: "Keychain error: dummy",
            credential_failure: { target: "cloudflare_access", cause: "not_allowed" },
          };
        }
        return freshRssAccount();
      }
      return undefined;
    });

    renderAccountDetail();
    expect(await screen.findByText("Checking Cloudflare Access settings…")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Check connection" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check connection" })).toBeEnabled());
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Check connection" }));
    await act(async () => {
      metadata.reject(new Error("metadata load failed"));
    });

    await waitFor(() => expect(useUiStore.getState().toastMessage?.message).toBe("Connection successful"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-credential-failure-notice", "cloudflare_access");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it("does not move the view when copying the server URL fails", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return { status: "loaded", client_id: null };
      if (cmd === "copy_to_clipboard") throw new Error("Clipboard unavailable");
      return undefined;
    });

    renderAccountDetail();
    await user.click(await screen.findByRole("button", { name: "Copy server URL" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Failed to copy server URL: Clipboard unavailable");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it("waits for the leave confirmation dialog to close before revealing a failed save", async () => {
    const user = userEvent.setup();
    const scrollCalls: Array<{ element: Element; inert: boolean }> = [];
    scrollIntoViewMock.mockImplementation(function (this: Element) {
      scrollCalls.push({ element: this, inert: this.closest("[inert]") !== null });
    });
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return buildFreshRssAccounts();
      if (cmd === "get_account_cloudflare_access") return { status: "loaded", client_id: null };
      if (cmd === "update_account_credentials") throw new Error("Save failed");
      return undefined;
    });
    usePreferencesStore.setState({ prefs: { selected_account_id: "acc-2" }, loaded: true });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openSettings("accounts");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const serverUrlInput = await screen.findByRole("textbox", { name: "Server URL" });
    await user.clear(serverUrlInput);
    await user.type(serverUrlInput, "https://freshrss.example.com/reader");
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Save your changes?" });
    await user.click(within(confirmDialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Save your changes?" })).not.toBeInTheDocument();
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn’t save credentials: Save failed");
    await waitFor(() => expect(scrollCalls).toHaveLength(1));
    expect(scrollCalls[0]?.element).toBe(alert);
    expect(scrollCalls[0]?.inert).toBe(false);
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    expect(serverUrlInput).toHaveValue("https://freshrss.example.com/reader");
  });
});
