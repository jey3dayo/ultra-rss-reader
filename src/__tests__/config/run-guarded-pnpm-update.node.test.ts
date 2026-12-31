import { spawnSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("node:child_process", () => ({ spawnSync: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([
  { outcome: "nonzero status", status: 17, signal: null, error: undefined, expected: 17 },
  { outcome: "spawn error", status: null, signal: null, error: new Error("spawn failed"), expected: 1 },
  { outcome: "signal", status: null, signal: "SIGTERM", error: undefined, expected: 1 },
] as const)("runs pnpm non-interactively and reports $outcome", async ({ status, signal, error, expected }) => {
  vi.stubEnv("CI", undefined);
  vi.mocked(spawnSync).mockReturnValueOnce({
    status,
    signal,
    error,
    pid: 1,
    output: [],
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const stopped = new Error("exit");
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw stopped;
  });
  await expect(import("../../../scripts/run-guarded-pnpm-update")).rejects.toBe(stopped);
  expect(spawnSync).toHaveBeenCalledWith(
    "pnpm",
    ["update"],
    expect.objectContaining({
      env: expect.objectContaining({ CI: "true" }),
      stdio: ["ignore", "inherit", "inherit"],
    }),
  );
  expect(exit).toHaveBeenCalledWith(expected);
});
