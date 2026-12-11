import { describe, expect, it } from "vitest";
import { parseAppErrorOrNull } from "@/api/schemas/error";

describe("AppError IPC compatibility", () => {
  it("retains a known kind alongside the original error type and message", () => {
    const error = { type: "UserVisible", message: "お待ちください", kind: "database_maintenance_busy" };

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
