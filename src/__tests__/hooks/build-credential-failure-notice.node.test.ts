import i18n from "@tests/helpers/i18n-setup";
import { describe, expect, it, vi } from "vite-plus/test";
import { buildCredentialFailureNotice } from "@/components/settings/hooks/account-detail/build-credential-failure-notice";
import type { CredentialFailureNotice } from "@/lib/account/credential-failure";

const en = i18n.getFixedT("en", "settings");
const ja = i18n.getFixedT("ja", "settings");

function createHandlers() {
  return {
    retryCloudflareAccessLoad: vi.fn(),
    commitCredentials: vi.fn(async () => true),
    handleTestConnection: vi.fn(async () => true),
    testingConnection: false,
    credentialSavePending: false,
    savingName: false,
    syncSavePending: false,
  };
}

describe("buildCredentialFailureNotice", () => {
  it.each([
    "read_failed",
    "write_failed",
    "not_allowed",
    "unreadable",
    "unwritable",
  ] satisfies CredentialFailureNotice["cause"][])("offers storage settings for %s only with an opener", (cause) => {
    const notice: CredentialFailureNotice = { target: "password", cause, operation: "save" };
    const open = vi.fn();
    const view = buildCredentialFailureNotice(notice, "keychain", en, createHandlers(), open);

    expect(view.storageSettingsLabel).toBe(en("account.open_credential_storage"));
    view.onOpenCredentialStorage?.();
    expect(open).toHaveBeenCalledOnce();
    expect(buildCredentialFailureNotice(notice, "keychain", en, createHandlers()).storageSettingsLabel).toBeUndefined();
  });

  it.each(["canceled", "unverified"] satisfies CredentialFailureNotice["cause"][])(
    "hides storage settings for %s even with an opener",
    (cause) => {
      const notice: CredentialFailureNotice = { target: "password", cause, operation: "save" };

      expect(
        buildCredentialFailureNotice(notice, "keychain", en, createHandlers(), vi.fn()).storageSettingsLabel,
      ).toBeUndefined();
    },
  );

  it.each([
    ["load", "read_failed", en("account.credential_failure_saved_unchanged")],
    ["save", "unverified", en("account.credential_failure_save_next.unverified")],
    ["save", "write_failed", en("account.credential_failure_save_next.kept")],
  ] satisfies [CredentialFailureNotice["operation"], CredentialFailureNotice["cause"], string][])(
    "explains the next step after %s with %s",
    (operation, cause, expected) => {
      const notice: CredentialFailureNotice = { target: "cloudflare_access", cause, operation };
      const view = buildCredentialFailureNotice(notice, "keychain", en, createHandlers());

      expect(view.lines[1]).toBe(expected);
    },
  );

  it.each(["credentialSavePending", "savingName", "syncSavePending"])("disables retry during %s", (pending) => {
    const notice: CredentialFailureNotice = { target: "password", cause: "write_failed", operation: "save" };
    const handlers = createHandlers();

    expect(buildCredentialFailureNotice(notice, "keychain", en, handlers).retryDisabled).toBe(false);
    expect(buildCredentialFailureNotice(notice, "keychain", en, { ...handlers, [pending]: true }).retryDisabled).toBe(
      true,
    );
  });

  it("leads with the saved state when only the connection check failed after a save", () => {
    const notice: CredentialFailureNotice = { target: "password", cause: "not_allowed", operation: "check_after_save" };

    const { lines } = buildCredentialFailureNotice(notice, "keychain", ja, createHandlers());

    expect(lines[0]).toBe("保存しましたが、接続を確認できませんでした。");
    expect(lines[1]).toBe("キーチェーンへのアクセスが許可されなかったため、処理を続けられませんでした。");
  });

  it.each([
    ["load", "Try Again", "retryCloudflareAccessLoad"],
    ["save", "Retry Save", "commitCredentials"],
    ["check", "Retry Check", "handleTestConnection"],
    ["check_after_save", "Retry Check", "handleTestConnection"],
  ] as const)("retries the %s operation with the %s action", (operation, label, handler) => {
    const handlers = createHandlers();
    const notice: CredentialFailureNotice = { target: "cloudflare_access", cause: "canceled", operation };

    const view = buildCredentialFailureNotice(notice, "keychain", en, handlers);
    view.onRetry();

    expect(view.retryLabel).toBe(label);
    expect(handlers[handler]).toHaveBeenCalledTimes(1);
  });

  it("disables the retry while a connection test is running", () => {
    const notice: CredentialFailureNotice = { target: "password", cause: "canceled", operation: "save" };

    const view = buildCredentialFailureNotice(notice, "keychain", en, { ...createHandlers(), testingConnection: true });

    expect(view.retryDisabled).toBe(true);
  });
});
