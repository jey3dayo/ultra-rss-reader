import { describe, expect, it } from "vite-plus/test";
import { parseAppErrorOrNull } from "@/api/schemas/error";

describe("AppError IPC compatibility", () => {
  it.each([null, { type: "Unknown", message: "Unexpected" }, { type: "UserVisible" }])(
    "returns null for malformed errors %j",
    (input) => {
      expect(parseAppErrorOrNull(input)).toBeNull();
    },
  );

  it("accepts zero delay and rejects negative, fractional or unsafe retry delays", () => {
    const error = { type: "Retryable", message: "Try again", retry_after_seconds: 0 };
    expect(parseAppErrorOrNull(error)).toEqual(error);
    for (const retry_after_seconds of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(parseAppErrorOrNull({ ...error, retry_after_seconds })).toBeNull();
    }
  });

  it("retains a known kind alongside the original error type and message", () => {
    const error = { type: "UserVisible", message: "お待ちください", kind: "database_maintenance_busy" };

    expect(parseAppErrorOrNull(error)).toEqual(error);
  });

  it.each([
    { type: "UserVisible", message: "Clipboard error: Permission denied", kind: "clipboard_write_failed" },
    {
      type: "UserVisible",
      message: "Failed to add to Reading List. Try again from Safari.",
      kind: "reading_list_command_failed",
    },
  ])("retains the share failure kind %s alongside its message", (error) => {
    expect(parseAppErrorOrNull(error)).toEqual(error);
  });

  describe.each([
    {
      type: "UserVisible",
      message: "Keychain operation failed",
      credential_failure: { target: "password", cause: "read_failed" },
    },
    { type: "Retryable", message: "Try again later", retry_after_seconds: 30 },
    { type: "Retryable", message: "Try again later", retry_after_seconds: null },
  ])("$type error", (error) => {
    it("preserves metadata when kind is omitted", () => {
      expect(parseAppErrorOrNull(error)).toStrictEqual(error);
    });

    it("preserves metadata when kind is newer than the client", () => {
      const parsed = parseAppErrorOrNull({ ...error, kind: "future_kind" });

      expect(parsed).toEqual(error);
      expect(parsed?.kind).toBeUndefined();
    });
  });
});
