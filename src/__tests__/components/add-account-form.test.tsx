import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { sampleAccounts } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AddAccountForm } from "@/components/settings/add-account/controller";
import { ServicePicker } from "@/components/settings/add-account/service-picker";
import { buildServicePickerCategories } from "@/components/settings/add-account/service-picker-categories";
import { runAccountSetupSync } from "@/components/settings/hooks/account-detail/use-account-detail-sync-controls";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import enSettings from "@/locales/en/settings.json";
import jaSettings from "@/locales/ja/settings.json";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const localeMockState = vi.hoisted(() => ({ language: "en" as "en" | "ja" }));

vi.mock("react-i18next", async () => {
  const [{ default: en }, { default: ja }] = await Promise.all([
    import("@/locales/en/settings.json"),
    import("@/locales/ja/settings.json"),
  ]);
  const settingsAccountTranslations: Record<"en" | "ja", Record<string, string>> = {
    en: {
      "account.heading": "Add account",
      "account.category_local": "Local",
      "account.setup_freshrss_saving": en.account.setup_freshrss_saving,
      "account.category_self_hosted": "Self-Hosted",
      "account.local_feeds": "Local Feeds",
      "account.local_desc": "On this device",
      "account.freshrss": "FreshRSS",
      "account.freshrss_desc": "freshrss.org",
      "account.coming_soon": "Coming soon",
      "account.back_to_services": "Back to services",
      "account.account": "Account",
      "account.name": "Name",
      "account.server_url": "Server URL",
      "account.server_url_placeholder": "https://example.com",
      "account.server": en.account.server,
      "account.username": en.account.username,
      "account.api_password": en.account.api_password,
      "account.cloudflare_access": "Cloudflare Access",
      "account.cloudflare_access_description": "Add Access authentication",
      "account.cloudflare_access_info": "About Cloudflare Access",
      "account.cloudflare_access_add_details":
        "Enter the Client ID and Client Secret. Credentials are stored securely in your OS keyring.",
      "account.cloudflare_access_client_id": "Client ID",
      "account.cloudflare_access_client_id_placeholder": "Cloudflare Access Client ID",
      "account.cloudflare_access_secret": "Client Secret",
      "account.cloudflare_access_secret_placeholder": "Leave blank to keep the saved Secret",
      "account.error_cloudflare_access_client_id_required": "Enter a Cloudflare Access Client ID",
      "account.error_cloudflare_access_secret_required":
        "Enter a Client Secret when changing the Client ID or server origin",
      "account.error_cloudflare_access_https_required": "Cloudflare Access requires an HTTPS server URL",
      "account.cloudflare_access_save_failed": "Cloudflare Access credentials could not be saved.",
      "account.error_server_url_required": "Server URL is required",
      "account.error_server_url_invalid": "Enter a valid server URL",
      "account.error_username_required": "Username is required",
      "account.error_password_required": en.account.error_password_required,
      "account.error_network": "Cannot connect to server. Check the URL.",
      "account.error_auth":
        "Authentication was rejected. Check FreshRSS credentials and, if configured, Cloudflare Access credentials.",
      "account.failed_to_add": "Failed to add account: {{message}}",
    },
    ja: {
      "account.heading": "アカウントを追加",
      "account.category_local": "ローカル",
      "account.category_self_hosted": "セルフホスト",
      "account.local_feeds": "ローカルフィード",
      "account.local_desc": "この端末",
      "account.freshrss": "FreshRSS",
      "account.freshrss_desc": "FreshRSS サーバー",
      "account.coming_soon": "準備中",
      "account.back_to_services": "サービス一覧に戻る",
      "account.account": "アカウント",
      "account.name": "名前",
      "account.server_url": "サーバーURL",
      "account.server_url_placeholder": "https://example.com",
      "account.server": ja.account.server,
      "account.username": ja.account.username,
      "account.api_password": ja.account.api_password,
      "account.cloudflare_access": "Cloudflare Access",
      "account.cloudflare_access_description": "Access 認証を追加",
      "account.cloudflare_access_info": "Cloudflare Access の説明",
      "account.cloudflare_access_add_details":
        "Client ID と Client Secret を入力します。認証情報は OS の安全な保存領域に保管されます。",
      "account.cloudflare_access_client_id": "Client ID",
      "account.cloudflare_access_client_id_placeholder": "Cloudflare Access の Client ID",
      "account.cloudflare_access_secret": "Client Secret",
      "account.cloudflare_access_secret_placeholder": "空欄なら保存済みの Secret を使います",
      "account.error_cloudflare_access_client_id_required": "Client ID を入力してください",
      "account.error_cloudflare_access_secret_required": "Client Secret を入力してください",
      "account.error_cloudflare_access_https_required": "HTTPS のサーバーURLが必要です",
      "account.cloudflare_access_save_failed": "Cloudflare Access の認証情報を保存できませんでした。",
      "account.error_server_url_required": "サーバーURLを入力してください",
      "account.error_server_url_invalid": "有効なサーバーURLを入力してください",
      "account.error_username_required": "ユーザー名を入力してください",
      "account.error_password_required": ja.account.error_password_required,
      "account.error_network": "サーバーに接続できません。URLを確認してください",
      "account.error_auth":
        "認証に失敗しました。FreshRSS と Cloudflare Access（設定している場合）の認証情報を確認してください",
      "account.failed_to_add": "アカウントの追加に失敗しました: {{message}}",
    },
  };
  const commonTranslations: Record<string, string> = {
    back: "Back",
    cancel: "Cancel",
    add: "Add",
    adding: "Adding…",
  };

  return {
    I18nextProvider: ({ children }: { children: ReactNode }) => children,
    initReactI18next: {
      type: "3rdParty",
      init: () => undefined,
    },
    useTranslation: (namespace?: string) => ({
      t: (key: string, options?: Record<string, string>) =>
        namespace === "common" && key in commonTranslations
          ? commonTranslations[key]
          : namespace === "settings" && key in settingsAccountTranslations[localeMockState.language]
            ? settingsAccountTranslations[localeMockState.language][key].replace("{{message}}", options?.message ?? "")
            : key,
    }),
  };
});

const servicePickerSource = readFileSync(
  join(process.cwd(), "src/components/settings/add-account/service-picker.tsx"),
  "utf8",
);
const addAccountControllerSource = readFileSync(
  join(process.cwd(), "src/components/settings/add-account/controller.tsx"),
  "utf8",
);
const servicePickerCategoriesSource = readFileSync(
  join(process.cwd(), "src/components/settings/add-account/service-picker-categories.ts"),
  "utf8",
);
const accountConfigFormSource = readFileSync(
  join(process.cwd(), "src/components/settings/add-account/account-config-form.tsx"),
  "utf8",
);
const accountConfigFormViewSource = readFileSync(
  join(process.cwd(), "src/components/settings/add-account/account-config-form-view.tsx"),
  "utf8",
);

async function selectService(user: ReturnType<typeof userEvent.setup>, serviceName: string) {
  await user.click(screen.getByRole("button", { name: new RegExp(serviceName) }));
}

function setupPendingAddAccount(onArgs?: (args: Record<string, unknown>) => void) {
  let resolveAddAccount: ((value: unknown) => void) | undefined;

  setupTauriMocks((cmd, args) => {
    if (cmd !== "add_account") {
      return null;
    }

    onArgs?.(args);
    return new Promise<unknown>((resolve) => {
      resolveAddAccount = resolve;
    });
  });

  return {
    resolve(value: unknown) {
      if (!resolveAddAccount) {
        throw new Error("add_account did not start");
      }

      resolveAddAccount(value);
    },
  };
}

function createI18nWrapper() {
  const QueryWrapper = createWrapper();

  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <I18nextProvider i18n={i18n}>
        <QueryWrapper>{children}</QueryWrapper>
      </I18nextProvider>
    );
  }

  return Wrapper;
}

describe("AddAccountForm", () => {
  beforeEach(() => {
    localeMockState.language = "en";
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true });
  });

  it("renders the service picker with categories", () => {
    const { container } = render(<AddAccountForm />, { wrapper: createI18nWrapper() });

    expect(container.firstElementChild).toHaveClass("flex", "min-h-0", "flex-1", "motion-content-swap");
    expect(container.firstElementChild).not.toHaveClass("overflow-y-auto", "p-6");
    expect(screen.getByRole("heading", { level: 2, name: "Add account" })).toBeInTheDocument();
    expect(screen.getByText("Local Feeds")).toBeInTheDocument();
    expect(screen.getByText("FreshRSS")).toBeInTheDocument();
    for (const unavailableService of ["Feedly", "Fever", "NewsBlur", "Feedbin"]) {
      expect(screen.queryByText(unavailableService)).not.toBeInTheDocument();
    }
  });

  it("renders the service picker from service and description props", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const TestIcon = ({ className }: { className?: string }) => <span className={className} data-testid="test-icon" />;

    render(
      <ServicePicker
        categories={[
          {
            id: "custom",
            label: "Custom category",
            services: [
              {
                kind: "Local",
                icon: TestIcon,
                iconBg: "bg-state-success",
                name: "Custom Local",
                description: "Custom local description",
              },
              {
                kind: "Feedly",
                icon: TestIcon,
                iconBg: "bg-state-warning",
                name: "Custom Feedly",
                description: "Custom feedly description",
                disabled: true,
                disabledLabel: "Unavailable",
              },
            ],
          },
        ]}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByText("Custom category")).toBeInTheDocument();
    expect(screen.getByText("Custom local description")).toBeInTheDocument();
    expect(screen.getByText("Custom feedly description")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Custom Local/ }));
    await user.click(screen.getByRole("button", { name: /Custom Feedly/ }));

    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith("Local");
  });

  it("derives service picker copy from settings translations in the category builder", () => {
    const translations: Record<string, string> = {
      "account.category_local": jaSettings.account.category_local,
      "account.category_self_hosted": jaSettings.account.category_self_hosted,
      "account.local_feeds": jaSettings.account.local_feeds,
      "account.local_desc": jaSettings.account.local_desc,
      "account.freshrss": jaSettings.account.freshrss,
      "account.freshrss_desc": jaSettings.account.freshrss_desc,
    };
    const categories = buildServicePickerCategories((key) => {
      return translations[key] ?? key;
    });

    expect(categories[0]).toEqual(
      expect.objectContaining({
        id: "account.category_local",
        label: jaSettings.account.category_local,
      }),
    );
    expect(categories.flatMap((category) => category.services)).toEqual([
      expect.objectContaining({
        kind: "Local",
        name: jaSettings.account.local_feeds,
        description: jaSettings.account.local_desc,
      }),
      expect.objectContaining({
        kind: "FreshRss",
        name: jaSettings.account.freshrss,
        description: jaSettings.account.freshrss_desc,
      }),
    ]);
    expect(categories.flatMap((category) => category.services).some((service) => service.disabled)).toBe(false);
  });

  it("can start directly on the provider config screen for debugging", async () => {
    const user = userEvent.setup();

    const { container } = render(<AddAccountForm initialKind="FreshRss" />, {
      wrapper: createWrapper(),
    });

    expect(container.firstElementChild).toHaveClass("flex", "min-h-0", "flex-1", "motion-content-swap");
    expect(container.firstElementChild).not.toHaveClass("overflow-y-auto");
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Server URL")).toBeInTheDocument();
    expect(screen.queryByText("Local Feeds")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Back/ }));

    await waitFor(() => {
      expect(screen.getByText("Local Feeds")).toBeInTheDocument();
    });
  });

  it("can render a fixed loading state for Storybook debugging", () => {
    render(
      <AddAccountForm
        initialKind="FreshRss"
        debugState={{
          name: "Work RSS",
          serverUrl: "https://freshrss.example.com",
          username: "alice",
          password: "secret",
          submitting: true,
        }}
      />,
      { wrapper: createWrapper() },
    );

    expect(screen.getByLabelText("Name")).toHaveValue("Work RSS");
    expect(screen.getByLabelText("Server URL")).toHaveValue("https://freshrss.example.com");
    expect(screen.getByLabelText("Username")).toHaveValue("alice");
    expect(screen.getByLabelText("API password")).toHaveValue("secret");
    expect(screen.getByRole("button", { name: "Adding…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });

  it("intercepts submit in Storybook debug mode instead of calling the Tauri command", async () => {
    const user = userEvent.setup();
    const addAccountCalls = vi.fn();

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        addAccountCalls();
      }
      return null;
    });

    render(
      <AddAccountForm
        initialKind="FreshRss"
        debugState={{
          name: "Work RSS",
          serverUrl: "https://freshrss.example.com",
          username: "alice",
          password: "secret",
          submitMessage: "Storybook preview only",
        }}
      />,
      { wrapper: createWrapper() },
    );

    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(addAccountCalls).not.toHaveBeenCalled();
    expect(screen.getByText("Storybook preview only")).toBeInTheDocument();
  });

  it.each([
    ["en", "Coming soon"],
    ["ja", "準備中"],
  ] as const)("advertises no coming-soon services in the %s picker", async (language, comingSoonLabel) => {
    localeMockState.language = language;
    await i18n.changeLanguage(language);

    render(<AddAccountForm />, { wrapper: createI18nWrapper() });

    // The label copy still exists for a future unavailable provider, but the shipped picker
    // must not render it: every advertised service has to be one the backend can create.
    expect(enSettings.account.coming_soon).toBe("Coming soon");
    expect(jaSettings.account.coming_soon).toBe("準備中");
    expect(screen.queryByText(comingSoonLabel)).not.toBeInTheDocument();
    for (const unavailableService of [/Fever/, /Feedly/, /NewsBlur/, /Feedbin/]) {
      expect(screen.queryByRole("button", { name: unavailableService })).not.toBeInTheDocument();
    }
    expect(screen.getAllByRole("button").every((button) => !button.hasAttribute("disabled"))).toBe(true);
  });

  it("keeps service picker free of translation and service catalog dependencies", () => {
    expect(servicePickerSource).not.toContain("useTranslation");
    expect(servicePickerSource).not.toContain("SERVICE_CATEGORIES");
    expect(addAccountControllerSource).toContain("useTranslation");
    expect(addAccountControllerSource).toContain("buildServicePickerCategories");
    expect(servicePickerCategoriesSource).toContain("SERVICE_CATEGORIES");
  });

  it("delegates hover styling to the shared nav row button", () => {
    expect(servicePickerSource).not.toContain("hover:border-border");
    expect(servicePickerSource).not.toContain("hover:bg-surface-2");

    render(<AddAccountForm />, { wrapper: createWrapper() });

    const freshrssButton = screen.getByRole("button", { name: /FreshRSS/ });

    expect(freshrssButton).toHaveClass("rounded-md", "px-3", "py-2.5");
    expect(freshrssButton.querySelector(".lucide-chevron-right")).toHaveClass("text-foreground-soft");
  });

  it("wraps the picker in a semantic surface shell", () => {
    render(<AddAccountForm />, { wrapper: createWrapper() });

    expect(screen.getByTestId("service-picker-surface")).toHaveClass(
      "rounded-md",
      "border",
      "border-[var(--settings-shell-section-border)]",
      "bg-surface-1/72",
      "shadow-[var(--settings-shell-section-shadow)]",
    );
  });

  it("keeps the service row and icon badge on the rounded-md baseline", () => {
    expect(servicePickerSource).toContain('className={cn("items-center rounded-md px-3 py-2.5")}');
    expect(servicePickerSource).toContain('"flex size-9 shrink-0 items-center justify-center rounded-md"');
    expect(servicePickerSource).toContain("size-4.5");
    expect(servicePickerSource).toContain("service.iconBg");
    expect(accountConfigFormViewSource).toContain(
      'className={cn("flex size-10 shrink-0 items-center justify-center rounded-md", serviceSummary.iconBg)}',
    );
    expect(accountConfigFormViewSource).toContain("size-5");
  });

  it("keeps the config controller focused on view props and submit effects", () => {
    expect(accountConfigFormSource).toContain("AccountConfigFormView");
    expect(accountConfigFormSource).not.toContain("<form");
    expect(accountConfigFormSource).not.toContain("SurfaceCard");
  });

  it("navigates to config form on service selection and back", async () => {
    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");

    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Name").closest("[data-motion-phase='entering']")).toHaveClass("motion-content-swap");
    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Back/ }).closest("form")).toBeNull();
    expect(screen.getByLabelText("Server URL")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Back/ })).toHaveClass("text-foreground-soft");
    expect(screen.getByText("freshrss.org")).toHaveClass("text-foreground-soft");
    expect(screen.getByLabelText("Name")).toHaveClass("w-full");
    expect(screen.getByLabelText("Server URL")).toHaveClass("w-full");
    expect(screen.getByLabelText("Server URL")).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByLabelText("Username")).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByLabelText("API password")).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByLabelText("Server URL")).toHaveAttribute("autocomplete", "url");
    expect(screen.getByLabelText("Username")).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("API password")).toHaveAttribute("autocomplete", "current-password");
    for (const label of ["Server URL", "Username", "API password"]) {
      const input = screen.getByLabelText(label);
      expect(input).not.toHaveAttribute("data-1p-ignore");
      expect(input).not.toHaveAttribute("data-lpignore");
      expect(input).not.toHaveAttribute("data-form-type");
    }
    expect(screen.getByText("Server URL")).toHaveClass("sm:w-40");

    await user.click(screen.getByRole("button", { name: /Back/ }));

    await waitFor(() => {
      expect(screen.getByText("Local Feeds")).toBeInTheDocument();
    });
    expect(screen.getByTestId("service-picker-surface").closest("[data-motion-phase='entering']")).toHaveClass(
      "motion-content-swap",
    );
  });

  it("routes back and cancel through the leave guard while keeping typed values", async () => {
    const user = userEvent.setup();
    const pendingLeaves: Array<() => void> = [];
    const guardLeave = vi.fn((leave: () => void) => {
      pendingLeaves.push(leave);
    });
    useUiStore.setState({ settingsAddAccount: true });

    render(<AddAccountForm initialKind="FreshRss" guardLeave={guardLeave} />, { wrapper: createWrapper() });

    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.click(screen.getByRole("button", { name: /Back/ }));

    expect(guardLeave).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Name")).toHaveValue("Work RSS");
    expect(screen.getByLabelText("Server URL")).toHaveValue("https://freshrss.example.com");
    expect(screen.queryByText("Local Feeds")).not.toBeInTheDocument();

    act(() => pendingLeaves.shift()?.());
    await waitFor(() => {
      expect(screen.getByText("Local Feeds")).toBeInTheDocument();
    });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(guardLeave).toHaveBeenCalledTimes(2);
    expect(useUiStore.getState().settingsAddAccount).toBe(true);
    expect(screen.getByLabelText("Name")).toHaveValue("Work RSS");

    act(() => pendingLeaves.shift()?.());
    await waitFor(() => {
      expect(useUiStore.getState().settingsAddAccount).toBe(false);
    });
  });

  it("leaves immediately through the guard when no values are typed", async () => {
    const user = userEvent.setup();
    const guardLeave = vi.fn((leave: () => void) => leave());
    useUiStore.setState({ settingsAddAccount: true });

    const { unmount } = render(<AddAccountForm initialKind="FreshRss" guardLeave={guardLeave} />, {
      wrapper: createWrapper(),
    });

    await user.click(screen.getByRole("button", { name: /Back/ }));
    expect(guardLeave).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Local Feeds")).toBeInTheDocument();
    unmount();

    render(<AddAccountForm initialKind="FreshRss" guardLeave={guardLeave} />, { wrapper: createWrapper() });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(guardLeave).toHaveBeenCalledTimes(2);
    expect(useUiStore.getState().settingsAddAccount).toBe(false);
  });

  it("clears the first-run choice only when the guarded back leave runs", async () => {
    const user = userEvent.setup();
    const pendingLeaves: Array<() => void> = [];
    const guardLeave = vi.fn((leave: () => void) => {
      pendingLeaves.push(leave);
    });
    useUiStore.getState().openSettingsAddAccount("Local", "opml");

    render(<AddAccountForm initialKind="Local" guardLeave={guardLeave} />, { wrapper: createWrapper() });

    await user.type(screen.getByLabelText("Name"), "First Local");
    await user.click(screen.getByRole("button", { name: /Back/ }));

    expect(useUiStore.getState().settingsFirstRunIntent).toEqual({ phase: "create", destination: "opml" });
    expect(screen.getByLabelText("Name")).toHaveValue("First Local");

    act(() => pendingLeaves.shift()?.());
    await waitFor(() => {
      expect(useUiStore.getState().settingsFirstRunIntent).toBeNull();
    });
    expect(screen.getByText("Local Feeds")).toBeInTheDocument();
  });

  it("keeps FreshRSS submit disabled until required connection fields are valid", async () => {
    let addAccountCalls = 0;
    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        addAccountCalls += 1;
      }
      return null;
    });

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    expect(screen.queryByText("Local Feeds")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Server URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(screen.getByLabelText("API password")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    const serverUrlInput = screen.getByLabelText("Server URL");

    await user.type(serverUrlInput, "https://freshrss.example.com");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(addAccountCalls).toBe(0);
    const usernameInput = screen.getByLabelText("Username");
    expect(usernameInput).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(usernameInput.getAttribute("aria-errormessage") ?? "")).toHaveTextContent(
      "Username is required",
    );

    await user.type(usernameInput, "alice");
    expect(usernameInput).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    const passwordInput = screen.getByLabelText("API password");
    expect(passwordInput).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(passwordInput.getAttribute("aria-errormessage") ?? "")).toHaveTextContent(
      "API password is required",
    );

    await user.type(passwordInput, "secret");
    expect(passwordInput).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Add" })).not.toBeDisabled();
    expect(addAccountCalls).toBe(0);
  });

  it("shows FreshRSS server URL validation while editing", async () => {
    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    const serverUrlInput = screen.getByLabelText("Server URL");

    await user.type(serverUrlInput, "not a url");

    expect(serverUrlInput).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(serverUrlInput.getAttribute("aria-errormessage") ?? "")).toHaveTextContent(
      "Enter a valid server URL",
    );
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });

  it("shows network error toast when connection to FreshRSS server fails", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        throw {
          type: "Retryable",
          message: "Network error: connection refused",
        };
      }
      return null;
    });

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://bad-server.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "Cannot connect to server. Check the URL.",
        severity: "error",
      });
      expect(useUiStore.getState().accountSetupSession).toBeNull();
    });
  });

  it("uses generic auth guidance when FreshRSS or Cloudflare Access authentication fails", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        throw {
          type: "UserVisible",
          message: "Auth error: Authentication failed: 403",
        };
      }
      return null;
    });

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      const toast = useUiStore.getState().toastMessage;
      expect(toast?.message).toContain("Authentication was rejected");
      expect(toast?.message).toContain("Cloudflare Access credentials");
      expect(toast?.message).not.toContain("API password");
      expect(useUiStore.getState().accountSetupSession).toBeNull();
    });
  });

  it("keeps Cloudflare Access optional and forwards a validated replacement on FreshRSS add", async () => {
    const addAccountCalls = vi.fn();
    setupTauriMocks((cmd, args) => {
      if (cmd === "add_account") {
        addAccountCalls(args);
      }
      return undefined;
    });

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    const accessSwitch = screen.getByRole("switch", { name: "Cloudflare Access" });
    expect(accessSwitch).not.toBeChecked();
    expect(screen.queryByLabelText("Client ID")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Client Secret")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.type(screen.getByLabelText("Server URL"), "http://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "fresh-password");
    await user.click(accessSwitch);

    expect(screen.getByLabelText("Client ID")).toBeInTheDocument();
    expect(screen.getByLabelText("Client Secret")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Client ID"), "client-id");
    const clientSecretInput = screen.getByLabelText("Client Secret");
    expect(screen.getByLabelText("Server URL")).toHaveAttribute("aria-invalid", "true");
    await user.clear(screen.getByLabelText("Server URL"));
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    expect(clientSecretInput).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(clientSecretInput.getAttribute("aria-errormessage") ?? "")).toHaveTextContent(
      "Enter a Client Secret when changing the Client ID or server origin",
    );
    await user.type(clientSecretInput, "dummy-access-secret");
    await user.clear(screen.getByLabelText("Server URL"));
    await user.type(screen.getByLabelText("Server URL"), "http://freshrss.example.com");
    expect(screen.getByLabelText("Server URL")).toHaveAttribute("aria-invalid", "true");
    expect(
      document.getElementById(screen.getByLabelText("Server URL").getAttribute("aria-errormessage") ?? ""),
    ).toHaveTextContent("Cloudflare Access requires an HTTPS server URL");

    await user.clear(screen.getByLabelText("Server URL"));
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();
    const info = screen.getByRole("button", { name: "About Cloudflare Access" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cloudflare Access" })).not.toBeInTheDocument());
    await user.click(info);
    const popup = screen.getByRole("dialog", { name: "Cloudflare Access" });
    expect(popup).toHaveTextContent("OS keyring");
    expect(info.closest("form")).not.toContainElement(popup);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cloudflare Access" })).not.toBeInTheDocument());
    expect(addAccountCalls).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(addAccountCalls).toHaveBeenCalledWith({
        kind: "FreshRss",
        name: "Work RSS",
        serverUrl: "https://freshrss.example.com",
        username: "alice",
        password: "fresh-password",
        cloudflareAccess: { action: "replace", clientId: "client-id", clientSecret: "dummy-access-secret" },
      });
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Client Secret")).toHaveValue("");
    });
  });

  it("reports saving rather than connecting while FreshRSS credentials are being stored", async () => {
    const addAccount = setupPendingAddAccount();

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        owner: "add-account",
        state: "verifying",
      });
    });
    expect(screen.getByRole("button", { name: "Adding…" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("1 of 2: Saving credentials…");

    addAccount.resolve({
      ...sampleAccounts[1],
      id: "acc-new",
      kind: "FreshRss",
      name: "FreshRSS",
      username: "alice",
      server_url: "https://freshrss.example.com",
      sync_interval_secs: 3600,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add" })).not.toBeDisabled();
    });
  });

  it("submits Local account and disables controls while the request is pending", async () => {
    const addAccountCalls = vi.fn();
    const addAccount = setupPendingAddAccount(addAccountCalls);

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "Local Feeds");
    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.keyboard("{Enter}");

    const addButton = screen.getByRole("button", { name: "Adding…" });
    expect(addAccountCalls).toHaveBeenCalledTimes(1);
    expect(addButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByLabelText("Name")).toBeDisabled();

    addAccount.resolve({
      ...sampleAccounts[0],
      id: "acc-new",
      kind: "Local",
      name: "Work RSS",
      server_url: null,
      sync_interval_secs: 3600,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add" })).not.toBeDisabled();
    });
  });

  it("does not submit Local account twice while the first submit is pending", async () => {
    const addAccountCalls = vi.fn();
    const addAccount = setupPendingAddAccount(addAccountCalls);

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "Local Feeds");
    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.dblClick(screen.getByRole("button", { name: "Add" }));
    await user.keyboard("{Enter}");

    expect(addAccountCalls).toHaveBeenCalledTimes(1);

    addAccount.resolve({
      ...sampleAccounts[0],
      id: "acc-new",
      kind: "Local",
      name: "Work RSS",
      server_url: null,
      sync_interval_secs: 3600,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
    });
  });

  it("drops FreshRSS-only fields when switching providers before Local submit", async () => {
    const addAccountCalls = vi.fn();

    setupTauriMocks((cmd, args) => {
      if (cmd === "add_account") {
        addAccountCalls(args);
        return {
          ...sampleAccounts[0],
          id: "acc-local",
          kind: "Local",
          name: "Local",
          server_url: null,
          sync_interval_secs: 3600,
          sync_on_startup: true,
          sync_on_wake: false,
          sync_enabled: true,
          keep_read_items_days: 30,
        };
      }
      if (cmd === "trigger_sync_account") {
        return new Promise(() => {});
      }
      return null;
    });

    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: /Back/ }));
    await selectService(user, "Local Feeds");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(addAccountCalls).toHaveBeenCalledWith({
        kind: "Local",
        name: "Local",
      });
    });
  });

  it("ignores add account success after switching away from the provider snapshot", async () => {
    const addAccount = setupPendingAddAccount();
    const user = userEvent.setup();

    const { unmount } = render(<AddAccountForm />, {
      wrapper: createWrapper(),
    });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        owner: "add-account",
        state: "verifying",
      });
    });

    unmount();
    useUiStore.getState().openSettingsAccount("acc-existing");

    addAccount.resolve({
      ...sampleAccounts[1],
      id: "acc-stale",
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

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Adding…" })).not.toBeInTheDocument();
    });
    expect(useUiStore.getState().selectedAccountId).not.toBe("acc-stale");
    expect(useUiStore.getState().settingsAccountId).toBe("acc-existing");
    expect(useUiStore.getState().accountSetupSession).toBeNull();
  });

  it("does not let stale setup sync completion override later navigation", async () => {
    const user = userEvent.setup();
    let releaseSync = () => {};

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        return {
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
        };
      }
      if (cmd === "trigger_sync_account") {
        return new Promise((resolve) => {
          releaseSync = () =>
            resolve({
              synced: true,
              total: 1,
              succeeded: 1,
              failed: [],
              warnings: [],
            });
        });
      }
      return null;
    });

    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        accountId: "acc-new",
        owner: "add-account",
        state: "syncing",
      });
    });

    useUiStore.getState().openSettingsAccount("acc-existing");
    releaseSync();

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toBeNull();
    });
    expect(useUiStore.getState().selectedAccountId).toBe("acc-new");
    expect(useUiStore.getState().settingsAccountId).toBe("acc-existing");
    expect(useUiStore.getState().settingsOpen).toBe(true);
  });

  it("keeps setup sync ownership stable across duplicate submit, navigation away, rejection, and retry", async () => {
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let rejectSetupSync = (_error: unknown) => {};
    let resolveSetupSync = (_value: unknown) => {};

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      if (cmd === "add_account") {
        return {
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
        };
      }

      if (cmd === "trigger_sync_account") {
        return new Promise((resolve, reject) => {
          rejectSetupSync = reject;
          resolveSetupSync = resolve;
        });
      }

      return null;
    });

    const { unmount } = render(<AddAccountForm />, {
      wrapper: createWrapper(),
    });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.dblClick(screen.getByRole("button", { name: "Add" }));
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(calls.filter((call) => call.cmd === "add_account")).toHaveLength(1);
      expect(calls.filter((call) => call.cmd === "trigger_sync_account")).toHaveLength(1);
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        accountId: "acc-new",
        owner: "add-account",
        state: "syncing",
      });
      expect(calls.find((call) => call.cmd === "trigger_sync_account")?.args).toEqual({
        accountId: "acc-new",
        credentialAccess: "interactive",
      });
    });

    unmount();
    rejectSetupSync(new Error("setup sync failed"));

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        accountId: "acc-new",
        owner: "add-account",
        state: "failed",
        errorMessage: "account.sync_failed",
      });
    });

    const retry = runAccountSetupSync({
      accountId: "acc-new",
      queryClient: createQueryWrapper().queryClient,
      t: i18n.getFixedT("en", "settings"),
      owner: "add-account",
    });

    await waitFor(() => {
      expect(calls.filter((call) => call.cmd === "trigger_sync_account")).toHaveLength(2);
    });
    resolveSetupSync({
      synced: true,
      total: 1,
      succeeded: 1,
      failed: [],
      warnings: [],
    });
    await retry;

    await waitFor(() => {
      expect(useUiStore.getState().accountSetupSession).toBeNull();
    });
  });

  it("localizes a backend maintenance-busy add-account failure in the ja locale", async () => {
    const user = userEvent.setup();
    const DATABASE_MAINTENANCE_BUSY_MESSAGE =
      "Database maintenance is unavailable while syncing. Try again after sync completes.";
    localeMockState.language = "ja";
    await i18n.changeLanguage("ja");

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        throw { type: "UserVisible", message: DATABASE_MAINTENANCE_BUSY_MESSAGE };
      }
      return null;
    });

    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("サーバーURL"), "https://freshrss.example.com");
    expect(screen.getByRole("heading", { name: "サーバー" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("ユーザー名"), "alice");
    await user.type(screen.getByLabelText("API パスワード"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    const localizedBusyMessage = i18n.t("errors.database_maintenance_busy", { ns: "common" });
    await waitFor(() => {
      expect(screen.getByText(`アカウントの追加に失敗しました: ${localizedBusyMessage}`)).toBeInTheDocument();
    });
  });

  it("starts an account setup session after successful registration", async () => {
    const user = userEvent.setup();
    let releaseSync = () => {};

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        return {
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
        };
      }
      if (cmd === "trigger_sync_account") {
        return new Promise((resolve) => {
          releaseSync = () =>
            resolve({
              synced: true,
              total: 1,
              succeeded: 1,
              failed: [],
              warnings: [],
            });
        });
      }
      return null;
    });

    render(<AddAccountForm />, { wrapper: createWrapper() });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().selectedAccountId).toBe("acc-new");
      expect(useUiStore.getState().settingsAccountId).toBe("acc-new");
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        accountId: "acc-new",
        owner: "add-account",
        state: "syncing",
      });
    });

    releaseSync();
  });

  it("adds the new account to the accounts query cache immediately after registration", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper();

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        return {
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
        };
      }
      if (cmd === "trigger_sync_account") {
        return new Promise(() => {});
      }
      return null;
    });

    render(<AddAccountForm />, { wrapper });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(queryClient?.getQueryData(queryKeys.accounts.root)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "acc-new",
            name: "FreshRSS",
          }),
        ]),
      );
    });
  });

  it("keeps the created account selected when post-success invalidation fails", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidationError = new Error("cache refresh failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(invalidationError);

    setupTauriMocks((cmd) => {
      if (cmd === "add_account") {
        return {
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
        };
      }
      if (cmd === "trigger_sync_account") {
        return new Promise(() => {});
      }
      return null;
    });

    render(<AddAccountForm />, { wrapper });

    await selectService(user, "FreshRSS");
    await user.type(screen.getByLabelText("Server URL"), "https://freshrss.example.com");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("API password"), "secret");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(useUiStore.getState().selectedAccountId).toBe("acc-new");
      expect(useUiStore.getState().settingsAccountId).toBe("acc-new");
      expect(useUiStore.getState().accountSetupSession).toMatchObject({
        accountId: "acc-new",
        owner: "add-account",
        state: "syncing",
      });
    });
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith("Query invalidation failed:", {
        failures: expect.arrayContaining([
          expect.objectContaining({
            actionOwner: "unknown",
            queryKey: queryKeys.accounts.root,
            error: invalidationError,
          }),
        ]),
      });
    });
  });
});
