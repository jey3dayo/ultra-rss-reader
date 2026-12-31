import { resetDiagnosticsReporterModuleGlobalsForTests } from "@tests/helpers/diagnostics-reporters";
import { describe, expect, it } from "vite-plus/test";

describe("diagnostics reporter test helper", () => {
  it.concurrent.each([0, 1, 2])("keeps diagnostics reporter resets idempotent for parallel test cleanup %#", () => {
    expect(() => resetDiagnosticsReporterModuleGlobalsForTests()).not.toThrow();
  });
});
