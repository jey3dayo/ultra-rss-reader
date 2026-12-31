import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import i18n from "@/lib/i18n";
import { getErrorMessage, projectUiErrorToast } from "@/lib/ui/errors";
import {
  classifyAppRecoveryCategory,
  classifyQueryTransientFailureUx,
  classifyRuntimeActionErrorCategory,
  classifySchemaParseErrorSurface,
  createSchemaParseAppError,
  getAppRecoveryActionsForCategory,
  isDevCredentialStoreRecoveryError,
  validationKind,
} from "@/lib/ui-errors";

describe("runtime action error identity", () => {
  it.each(["unsupported_http_url", "private_or_loopback_url", "embedded_credentials_url"] as const)(
    "classifies %s before permission wording",
    (kind) => {
      const error = createSchemaParseAppError("args", "not allowed", kind);
      expect(classifyRuntimeActionErrorCategory(error)).toBe("invalid_url");
    },
  );

  it("preserves an explicit category even when other signals disagree", () => {
    const error = { category: "unknown", name: "NotAllowedError", message: "invalid text" };
    expect(classifyRuntimeActionErrorCategory(error)).toBe("unknown");
  });

  it("recognizes unavailable browser capabilities", () => {
    expect(classifyRuntimeActionErrorCategory(new DOMException("denied", "NotSupportedError"))).toBe(
      "runtime_unavailable",
    );
  });

  it("falls back to the message for unrecognized metadata", () => {
    const error = {
      category: "future",
      name: "FutureError",
      [validationKind]: "future",
      message: "plugin unavailable",
    };
    expect(classifyRuntimeActionErrorCategory(error)).toBe("runtime_unavailable");
  });
});

describe("ui error projection", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("classifies command schema parse errors by user-facing surface", () => {
    expect(classifySchemaParseErrorSurface("args")).toBe("user-facing");
    expect(classifySchemaParseErrorSurface("response")).toBe("diagnostics");
    expect(createSchemaParseAppError("args", "accountId: Command id must not be blank")).toEqual({
      type: "UserVisible",
      message: "Command validation failed: accountId: Command id must not be blank",
    });
    expect(createSchemaParseAppError("response", "name: Required")).toEqual({
      type: "Diagnostics",
      message: "Response validation failed. See diagnostics for details.",
      [validationKind]: "response_validation",
    });
  });

  it("keeps support code and diagnostics id out of user-facing error copy", () => {
    expect(createSchemaParseAppError("response", "name: Required").message).toBe(
      "Response validation failed. See diagnostics for details.",
    );
    expect(createSchemaParseAppError("response", "name: Required").message).not.toMatch(
      /\b(?:support|diagnostics?)\s*[-_ ]?(?:code|id)\b/i,
    );
  });

  it("classifies transient query failures separately from permanent user errors", () => {
    expect(
      classifyQueryTransientFailureUx({
        type: "Retryable",
        message: "network timeout",
      }),
    ).toBe("manual-retry");
    expect(
      classifyQueryTransientFailureUx({
        type: "UserVisible",
        message: "Database is busy. Wait for the current operation to finish and try again.",
      }),
    ).toBe("manual-retry");
    expect(
      classifyQueryTransientFailureUx({
        type: "Diagnostics",
        message: "schema mismatch",
      }),
    ).toBe("diagnostics");
    expect(
      classifyQueryTransientFailureUx({
        type: "UserVisible",
        message: "Feed not found",
      }),
    ).toBe("none");
  });

  it.each([
    ["database_locked", "manual-retry", "unknown"],
    ["database_permission_denied", "none", "permission"],
    ["database_corrupt", "none", "storage"],
    ["database_disk_full", "none", "unknown"],
  ] as const)("prioritizes %s over localized or conflicting messages", (kind, retry, recovery) => {
    for (const message of ["処理に失敗しました", "Database is locked: network timeout"]) {
      const error = { type: "UserVisible", kind, message } as const;
      expect(classifyQueryTransientFailureUx(error)).toBe(retry);
      expect(classifyAppRecoveryCategory(error)).toBe(recovery);
    }
  });

  it("uses legacy message rules when the IPC schema receives an unknown kind", () => {
    const error = parseAppErrorOrNull({
      type: "UserVisible",
      kind: "database_future",
      message: "Database is busy: permission denied",
    });
    expect.assert(error);
    expect(classifyQueryTransientFailureUx(error)).toBe("manual-retry");
    expect(classifyAppRecoveryCategory(error)).toBe("permission");
  });

  it.each([
    {
      kind: "auth",
      message: "Authentication failed",
      transient: "none",
      recovery: "auth",
    },
    {
      kind: "auth",
      message: "認証に失敗しました",
      transient: "none",
      recovery: "auth",
    },
    {
      kind: "persistence",
      message: "Persistence error: Database is busy",
      transient: "manual-retry",
      recovery: "unknown",
    },
    {
      kind: "persistence",
      message: "Persistence error: attempt to write a readonly database",
      transient: "none",
      recovery: "permission",
    },
    {
      kind: "keychain",
      message: "Keychain error: Dev store exceeds maximum size of 65536 bytes",
      transient: "none",
      recovery: "storage",
    },
    {
      kind: "keychain",
      message: "Keychain error: Failed to restrict dev store permissions: permission denied",
      transient: "none",
      recovery: "permission",
    },
    {
      kind: "parse",
      message: "Parse error: malformed provider response",
      transient: "none",
      recovery: "storage",
    },
    {
      kind: "validation",
      message: "Validation error: Requests are temporarily delayed",
      transient: "manual-retry",
      recovery: "unknown",
    },
  ] as const)(
    "keeps recovery heuristics for coarse kind $kind with message $message",
    ({ kind, message, transient, recovery }) => {
      const error = parseAppErrorOrNull({ type: "UserVisible", kind, message });
      expect.assert(error);
      expect(classifyQueryTransientFailureUx(error)).toBe(transient);
      expect(classifyAppRecoveryCategory(error)).toBe(recovery);
    },
  );

  it("classifies runtime action errors shared by clipboard and article actions", () => {
    expect(classifyRuntimeActionErrorCategory("unknown command copy_to_clipboard")).toBe("runtime_unavailable");
    expect(classifyRuntimeActionErrorCategory("clipboard plugin not available")).toBe("runtime_unavailable");
    expect(classifyRuntimeActionErrorCategory("Browser permission denied")).toBe("permission_denied");
    expect(classifyRuntimeActionErrorCategory("Only http:// and https:// URLs are supported")).toBe("invalid_url");
    expect(classifyRuntimeActionErrorCategory("Clipboard text validation failed")).toBe("invalid_text");
    expect(
      classifyRuntimeActionErrorCategory("URL validation failed", {
        validationCategory: "invalid_url",
      }),
    ).toBe("invalid_url");
    expect(classifyRuntimeActionErrorCategory("Unexpected failure")).toBe("unknown");
  });

  it("maps app errors to recovery categories instead of treating everything as retryable", () => {
    expect(
      classifyAppRecoveryCategory({
        type: "Retryable",
        message: "network timeout",
      }),
    ).toBe("network");
    expect(
      classifyAppRecoveryCategory({
        type: "UserVisible",
        message: "Authentication failed",
      }),
    ).toBe("auth");
    expect(
      classifyAppRecoveryCategory({
        type: "UserVisible",
        message: "permission denied",
      }),
    ).toBe("permission");
    expect(
      classifyAppRecoveryCategory({
        type: "Diagnostics",
        message: "Response validation failed",
      }),
    ).toBe("schema");
    expect(
      classifyAppRecoveryCategory({
        type: "UserVisible",
        message: "database disk image is malformed",
      }),
    ).toBe("storage");
    expect(
      classifyAppRecoveryCategory({
        type: "UserVisible",
        message: "Keychain error: Dev store exceeds maximum size of 65536 bytes",
      }),
    ).toBe("storage");
    expect(
      classifyAppRecoveryCategory({
        type: "UserVisible",
        message: "unexpected failure",
      }),
    ).toBe("unknown");
  });

  it("detects dev credential store recovery errors without matching diagnostics failures", () => {
    expect(
      isDevCredentialStoreRecoveryError({
        type: "UserVisible",
        message: "Keychain error: Dev store exceeds maximum size of 65536 bytes",
      }),
    ).toBe(true);
    expect(
      isDevCredentialStoreRecoveryError({
        type: "Diagnostics",
        message: "Dev store exceeds maximum size of 65536 bytes",
      }),
    ).toBe(false);
  });

  it("keeps app-level recovery actions category-specific", () => {
    expect(getAppRecoveryActionsForCategory("network")).toEqual(["retry", "open-settings"]);
    expect(getAppRecoveryActionsForCategory("auth")).toEqual(["open-settings"]);
    expect(getAppRecoveryActionsForCategory("permission")).toEqual(["open-settings", "open-log-dir"]);
    expect(getAppRecoveryActionsForCategory("schema")).toEqual(["open-log-dir", "contact-support"]);
    expect(getAppRecoveryActionsForCategory("storage")).toEqual(["open-log-dir", "restore-backup"]);
    expect(getAppRecoveryActionsForCategory("unknown")).toEqual(["retry", "open-log-dir", "contact-support"]);
  });

  it("normalizes unknown error messages for caller fallbacks", () => {
    expect(getErrorMessage(new Error("network down"))).toBe("network down");
    expect(getErrorMessage({ message: "permission denied" })).toBe("permission denied");
    expect(getErrorMessage("failed")).toBe("Unknown error");
  });

  it("falls back for blank error messages", () => {
    expect(getErrorMessage(new Error(""))).toBe("Unknown error");
    expect(getErrorMessage(new Error("   "))).toBe("Unknown error");
    expect(getErrorMessage({ message: "\n\t " })).toBe("Unknown error");
  });

  it("falls back when error message access is unsafe or non-string", () => {
    const errorWithThrowingMessage = {};
    Object.defineProperty(errorWithThrowingMessage, "message", {
      get() {
        throw new Error("message unavailable");
      },
    });

    expect(getErrorMessage(errorWithThrowingMessage)).toBe("Unknown error");
    expect(getErrorMessage({ message: Symbol("symbol message") })).toBe("Unknown error");
    expect(getErrorMessage({ message: 123 })).toBe("Unknown error");
    expect(getErrorMessage({ message: { text: "network down" } })).toBe("Unknown error");
  });

  it("falls back when fallback stringification would be unsafe", () => {
    const errorWithThrowingToString = {
      toString() {
        throw new Error("toString unavailable");
      },
    };

    expect(getErrorMessage(errorWithThrowingToString)).toBe("Unknown error");
  });

  it("keeps retry and dismiss actions explicit in the toast payload", () => {
    const onRetry = vi.fn();
    const onDismiss = vi.fn();

    const toast = projectUiErrorToast({
      message: "同期に失敗しました",
      retryLabel: "再試行",
      onRetry,
      dismissLabel: "閉じる",
      onDismiss,
    });

    expect(toast).toMatchObject({
      message: "同期に失敗しました",
      severity: "error",
    });
    expect(toast.actions?.map((action) => action.label)).toEqual(["再試行", "閉じる"]);

    toast.actions?.[0]?.onClick();
    toast.actions?.[1]?.onClick();

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("falls back when toast messages are blank", () => {
    expect(
      projectUiErrorToast({
        message: "   ",
      }),
    ).toEqual({
      message: "Unknown error",
      severity: "error",
    });
  });

  it("does not project inert action labels without handlers", () => {
    expect(
      projectUiErrorToast({
        message: "クリップボードを利用できません",
        retryLabel: "再試行",
        dismissLabel: "閉じる",
      }),
    ).toEqual({
      message: "クリップボードを利用できません",
      severity: "error",
    });
  });

  it("does not project action handlers without non-blank labels", () => {
    const onRetry = vi.fn();
    const onDismiss = vi.fn();

    expect(
      projectUiErrorToast({
        message: "クリップボードを利用できません",
        onRetry,
        onDismiss,
      }),
    ).toEqual({
      message: "クリップボードを利用できません",
      severity: "error",
    });

    expect(onRetry).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("does not project action labels that are blank after trimming", () => {
    const onRetry = vi.fn();
    const onDismiss = vi.fn();

    expect(
      projectUiErrorToast({
        message: "クリップボードを利用できません",
        retryLabel: "   ",
        onRetry,
        dismissLabel: "\n\t",
        onDismiss,
      }),
    ).toEqual({
      message: "クリップボードを利用できません",
      severity: "error",
    });

    expect(onRetry).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("trims projected action labels", () => {
    const onRetry = vi.fn();

    expect(
      projectUiErrorToast({
        message: "クリップボードを利用できません",
        retryLabel: "  再試行  ",
        onRetry,
      }).actions?.[0]?.label,
    ).toBe("再試行");
  });
});
