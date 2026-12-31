import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { resetTauriRuntimeFlags, setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppError } from "@/api/schemas";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import { AccountConfigForm } from "@/components/settings/add-account/account-config-form";
import { resolveCredentialSaveFailureMessage } from "@/components/settings/hooks/account-detail/account-detail-credentials-editor-state";
import { useAccountDetailCredentialsEditor } from "@/components/settings/hooks/account-detail/use-account-detail-credentials-editor";
import { isCloudflareAccessRollbackFailure } from "@/lib/account/cloudflare-access-error";
import { useUiStore } from "@/stores/ui-store";

const passwordRecoveryCopy = {
  en: "FreshRSS password could not be restored after a failed save. Re-enter your FreshRSS API password before reconnecting.",
  ja: "保存失敗後に FreshRSS の API パスワードを復元できませんでした。再接続する前に FreshRSS の API パスワードを入力し直してください。",
};
const recoveryCopy = {
  en: "Credentials could not be restored after a failed save. Re-enter your FreshRSS API password and Cloudflare Access credentials, or remove Access, before reconnecting.",
  ja: "保存失敗後に認証情報を復元できませんでした。再接続する前に FreshRSS の API パスワードと Cloudflare Access の認証情報を入力し直すか、Access を削除してください。",
};

function throwRollbackFailure() {
  throw {
    type: "UserVisible",
    kind: "credential_rollback_failed",
    message: "復元失敗 current-dummy-secret previous-dummy-secret",
  };
}

describe("Cloudflare Access recovery through native command wrappers", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    setTauriRuntimePresent();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    resetTauriRuntimeFlags();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it.each([
    { targets: ["password"], key: "account.password_recovery_required" },
    { targets: ["cloudflare_access"], key: "account.cloudflare_access_only_recovery_required" },
    { targets: ["password", "cloudflare_access"], key: "account.cloudflare_access_recovery_required" },
    { targets: [], key: "account.cloudflare_access_recovery_required" },
  ] satisfies Array<{
    targets: ("password" | "cloudflare_access")[];
    key:
      | "account.password_recovery_required"
      | "account.cloudflare_access_only_recovery_required"
      | "account.cloudflare_access_recovery_required";
  }>)("shows target-specific recovery for $targets", ({ targets, key }) => {
    const error: AppError = {
      type: "UserVisible",
      kind: "credential_rollback_failed",
      message: "redacted",
      credential_rollback_targets: targets,
    };
    expect(resolveCredentialSaveFailureMessage(error, true, i18n.getFixedT("en", "settings"))).toBe(
      i18n.getFixedT("en", "settings")(key),
    );
  });

  it("rejects an unknown rollback target at the AppError schema boundary", () => {
    const raw: unknown = {
      type: "UserVisible",
      kind: "credential_rollback_failed",
      message: "redacted",
      credential_rollback_targets: ["unknown"],
    };
    expect(parseAppErrorOrNull(raw)).toBeNull();
    expect(
      parseAppErrorOrNull({
        type: "UserVisible",
        kind: "credential_rollback_failed",
        message: "redacted",
        credential_rollback_targets: ["password"],
      }),
    ).toMatchObject({ credential_rollback_targets: ["password"] });
  });

  it.each([
    { targets: ["password"], key: "account.password_recovery_required" },
    { targets: ["cloudflare_access"], key: "account.cloudflare_access_only_recovery_required" },
    { targets: ["password", "cloudflare_access"], key: "account.cloudflare_access_recovery_required" },
  ] satisfies Array<{
    targets: ("password" | "cloudflare_access")[];
    key:
      | "account.password_recovery_required"
      | "account.cloudflare_access_only_recovery_required"
      | "account.cloudflare_access_recovery_required";
  }>)("recovers from a non-redacted rollback variant without kind for $targets", ({ targets, key }) => {
    const error: AppError = {
      type: "UserVisible",
      message: "raw backend rollback text",
      credential_rollback_targets: targets,
    };
    expect(isCloudflareAccessRollbackFailure(error)).toBe(true);
    expect(resolveCredentialSaveFailureMessage(error, true, i18n.getFixedT("en", "settings"))).toBe(
      i18n.getFixedT("en", "settings")(key),
    );
  });

  it.each(["en", "ja"] satisfies Array<keyof typeof passwordRecoveryCopy>)(
    "shows password-specific recovery in the account editor for a no-kind update_account_credentials failure (%s)",
    async (language) => {
      setupTauriMocks((cmd) => {
        if (cmd === "get_account_cloudflare_access") {
          return { status: "loaded", client_id: "saved-dummy-id" };
        }
        if (cmd === "update_account_credentials") {
          throw {
            type: "UserVisible",
            message: "raw backend rollback text",
            credential_rollback_targets: ["password"],
          };
        }
        return undefined;
      });
      const { queryClient, wrapper } = createQueryWrapper({ includeToastHost: true });
      const { result } = renderHook(
        () =>
          useAccountDetailCredentialsEditor({
            account: sampleAccounts[1],
            queryClient,
            t: i18n.getFixedT(language, "settings"),
          }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe("ready"));
      act(() => result.current.setCredPassword("dummy-secret"));
      await act(async () => {
        expect(await result.current.commitCredentials()).toBe(false);
      });
      expect(useUiStore.getState().toastMessage?.message).toContain(passwordRecoveryCopy[language]);
      expect(document.body.textContent).toContain(passwordRecoveryCopy[language]);
      expect(document.body.textContent).not.toContain("raw backend rollback text");
    },
  );

  it("treats a mismatched present kind as authoritative over targets", () => {
    const error: AppError = {
      type: "UserVisible",
      kind: "validation",
      message: "redacted",
      credential_rollback_targets: ["password"],
    };
    expect(isCloudflareAccessRollbackFailure(error)).toBe(false);
    expect(resolveCredentialSaveFailureMessage(error, false, i18n.getFixedT("en", "settings"))).toBe("redacted");
  });

  it("shows recovery even if the redacted message changes", () => {
    const error = { type: "UserVisible", kind: "credential_rollback_failed", message: "復元失敗" } as const;
    expect(resolveCredentialSaveFailureMessage(error, true, i18n.getFixedT("ja", "settings"))).toBe(recoveryCopy.ja);
  });

  it.each([
    { language: "en", action: "replace", metadataFailed: false },
    { language: "ja", action: "replace", metadataFailed: false },
    { language: "en", action: "replace", metadataFailed: true },
    { language: "ja", action: "replace", metadataFailed: true },
    { language: "en", action: "remove", metadataFailed: false },
    { language: "ja", action: "remove", metadataFailed: false },
    { language: "en", action: "remove", metadataFailed: true },
    { language: "ja", action: "remove", metadataFailed: true },
  ] satisfies Array<{ language: keyof typeof recoveryCopy; action: "replace" | "remove"; metadataFailed: boolean }>)(
    "shows detail recovery ($language, $action, metadata failed: $metadataFailed)",
    async ({ language, action, metadataFailed }) => {
      const diagnostics = vi.spyOn(console, "error").mockImplementation(() => {});
      setupTauriMocks((cmd) => {
        if (cmd === "get_account_cloudflare_access") {
          if (metadataFailed) throw { type: "UserVisible", message: "Metadata unavailable" };
          return { status: "loaded", client_id: "saved-dummy-id" };
        }
        if (cmd === "update_account_credentials") throwRollbackFailure();
        return undefined;
      });
      const { queryClient, wrapper } = createQueryWrapper({ includeToastHost: true });
      const { result } = renderHook(
        () =>
          useAccountDetailCredentialsEditor({
            account: sampleAccounts[1],
            queryClient,
            t: i18n.getFixedT(language, "settings"),
          }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.cloudflareAccessStatus).toBe(metadataFailed ? "error" : "ready"));
      diagnostics.mockClear();
      act(() => {
        if (metadataFailed) result.current.setCloudflareAccessRecoveryAction(action);
        if (action === "replace") {
          result.current.setCloudflareAccessClientId("dummy-id");
          result.current.setCloudflareAccessSecret("current-dummy-secret");
        } else if (!metadataFailed) {
          result.current.setCloudflareAccessEnabled(false);
        }
      });
      await act(async () => {
        expect(await result.current.commitCredentials()).toBe(false);
      });
      expect(useUiStore.getState().toastMessage?.message).toContain(recoveryCopy[language]);
      expect(document.body.textContent).toContain(recoveryCopy[language]);
      expect(document.body.textContent).not.toMatch(/current-dummy-secret|previous-dummy-secret/);
      expect(diagnostics).not.toHaveBeenCalled();
      expect(result.current.cloudflareAccessSecret).toBe(action === "replace" ? "current-dummy-secret" : "");
    },
  );

  it.each(["en", "ja"] satisfies Array<keyof typeof passwordRecoveryCopy>)(
    "shows password-specific add recovery for a no-kind rollback failure (%s)",
    async (language) => {
      await i18n.changeLanguage(language);
      const diagnostics = vi.spyOn(console, "error").mockImplementation(() => {});
      setupTauriMocks((cmd) => {
        if (cmd === "add_account") {
          throw {
            type: "UserVisible",
            message: "raw backend rollback text",
            credential_rollback_targets: ["password"],
          };
        }
        return undefined;
      });
      const { wrapper } = createQueryWrapper();
      render(
        <AccountConfigForm
          kind="FreshRss"
          onBack={() => {}}
          debugState={{
            serverUrl: "https://reader.example.com",
            username: "alice",
            password: "dummy-password",
            cloudflareAccessEnabled: true,
            cloudflareAccessClientId: "dummy-id",
          }}
        />,
        { wrapper },
      );
      const t = i18n.getFixedT(language, "settings");
      fireEvent.change(screen.getByLabelText(t("account.cloudflare_access_secret")), {
        target: { value: "current-dummy-secret" },
      });
      await userEvent.setup().click(screen.getByRole("button", { name: i18n.getFixedT(language, "common")("add") }));
      await waitFor(() => expect(screen.getByText(passwordRecoveryCopy[language])).toBeInTheDocument());
      expect(useUiStore.getState().toastMessage?.message).toBe(passwordRecoveryCopy[language]);
      expect(document.body.textContent).not.toContain("raw backend rollback text");
      expect(document.body.textContent).not.toMatch(/current-dummy-secret|dummy-password/);
      expect(diagnostics).not.toHaveBeenCalled();
    },
  );

  it.each(["en", "ja"] satisfies Array<keyof typeof recoveryCopy>)(
    "shows localized add recovery after replacement rollback failure (%s)",
    async (language) => {
      await i18n.changeLanguage(language);
      const diagnostics = vi.spyOn(console, "error").mockImplementation(() => {});
      setupTauriMocks((cmd) => {
        if (cmd === "add_account") throwRollbackFailure();
        return undefined;
      });
      const { wrapper } = createQueryWrapper();
      render(
        <AccountConfigForm
          kind="FreshRss"
          onBack={() => {}}
          debugState={{
            serverUrl: "https://reader.example.com",
            username: "alice",
            password: "dummy-password",
            cloudflareAccessEnabled: true,
            cloudflareAccessClientId: "dummy-id",
          }}
        />,
        { wrapper },
      );
      const t = i18n.getFixedT(language, "settings");
      fireEvent.change(screen.getByLabelText(t("account.cloudflare_access_secret")), {
        target: { value: "current-dummy-secret" },
      });
      await userEvent.setup().click(screen.getByRole("button", { name: i18n.getFixedT(language, "common")("add") }));
      await waitFor(() => expect(screen.getByText(recoveryCopy[language])).toBeInTheDocument());
      expect(useUiStore.getState().toastMessage?.message).toBe(recoveryCopy[language]);
      expect(document.body.textContent).not.toMatch(/current-dummy-secret|previous-dummy-secret/);
      expect(diagnostics).not.toHaveBeenCalled();
    },
  );
});
