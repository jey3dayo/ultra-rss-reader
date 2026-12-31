import { describe, expect, it } from "vite-plus/test";

import { testDiagnosticsAppError, testRetryableAppError, testUserVisibleAppError } from "./app-error";

describe("app-error test fixtures", () => {
  it("creates UserVisible app errors for nonblank messages", () => {
    expect(testUserVisibleAppError("sync failed")).toEqual({
      type: "UserVisible",
      message: "sync failed",
    });
  });

  it("creates Retryable app errors for nonblank messages", () => {
    expect(testRetryableAppError("network timeout")).toEqual({
      type: "Retryable",
      message: "network timeout",
    });
  });

  it("creates Diagnostics app errors for nonblank messages", () => {
    expect(testDiagnosticsAppError("response validation failed")).toEqual({
      type: "Diagnostics",
      message: "response validation failed",
    });
  });

  it("rejects blank or whitespace-only messages", () => {
    expect(() => testUserVisibleAppError("")).toThrow("AppError message must not be empty");
    expect(() => testUserVisibleAppError("   ")).toThrow("AppError message must not be empty");
    expect(() => testRetryableAppError("")).toThrow("AppError message must not be empty");
    expect(() => testRetryableAppError("   ")).toThrow("AppError message must not be empty");
    expect(() => testDiagnosticsAppError("")).toThrow("AppError message must not be empty");
    expect(() => testDiagnosticsAppError("   ")).toThrow("AppError message must not be empty");
  });
});
