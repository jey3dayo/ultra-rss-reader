import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import viteConfig from "../../../vite.config";

const stubAliases = {
  "@/dev/scenario-ids": fileURLToPath(new URL("../../../src/dev/prod-stubs/scenario-ids.ts", import.meta.url)),
  "@/dev/use-dev-intent": fileURLToPath(new URL("../../../src/dev/prod-stubs/use-dev-intent.ts", import.meta.url)),
  "@/dev/use-resolved-dev-intent": fileURLToPath(
    new URL("../../../src/dev/prod-stubs/use-resolved-dev-intent.ts", import.meta.url),
  ),
};

function getAliases(command: "build" | "serve", mode: string) {
  const aliases = viteConfig({ command, mode }).resolve?.alias ?? {};
  return Array.isArray(aliases)
    ? Object.fromEntries(aliases.map(({ find, replacement }) => [find, replacement]))
    : aliases;
}

describe("production dev aliases", () => {
  beforeEach(() => {
    vi.stubEnv("SENTRY_AUTH_TOKEN", undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("replaces dev-intent runtime modules with production stubs during production builds", () => {
    expect(getAliases("build", "production")).toMatchObject(stubAliases);
  });

  it.each([
    ["build", "development"],
    ["serve", "production"],
    ["serve", "development"],
  ] as const)("keeps dev-intent runtime modules available for %s in %s mode", (command, mode) => {
    const aliases = getAliases(command, mode);

    for (const specifier of Object.keys(stubAliases)) {
      expect(aliases).not.toHaveProperty(specifier);
    }
  });
});
