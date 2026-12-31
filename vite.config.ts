import path from "node:path";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

const host = process.env.TAURI_DEV_HOST;
const resolveRepoPath = (target: string) => path.resolve(import.meta.dirname, target);
const productionDevAliases = {
  "@/dev/scenario-ids": resolveRepoPath("./src/dev/prod-stubs/scenario-ids.ts"),
  "@/dev/use-dev-intent": resolveRepoPath("./src/dev/prod-stubs/use-dev-intent.ts"),
  "@/dev/use-resolved-dev-intent": resolveRepoPath("./src/dev/prod-stubs/use-resolved-dev-intent.ts"),
};

const unitTestFileGlobs = ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"] as const;
const jsdomSetupFiles = ["tests/setup.ts"] as const;
const nodeProjectName = "node";
const jsdomProjectName = "jsdom";
const nodeProjectGroupOrder = 0;
const jsdomProjectGroupOrder = 1;

// Keep folders that are consistently DOM-free fast by default. Rendering and
// DOM-facing tests stay in jsdom unless they opt into node with *.node.test.*.
const nodeEnvironmentTestGlobs = [
  "src/__tests__/api/schemas/**/*.test.ts",
  "src/__tests__/constants/**/*.test.ts",
  "src/__tests__/schemas/**/*.test.ts",
  "src/__tests__/scripts/**/*.test.ts",
  "src/__tests__/styles/**/*.test.ts",
  "src/__tests__/config/ci-workflow-contract.test.ts",
  "src/__tests__/config/github-templates-contract.test.ts",
  "src/__tests__/config/storybook-smoke-health-contract.test.ts",
  "src/__tests__/dev/dev-mock-data.test.ts",
  "src/__tests__/dev/scenario-runtime.test.ts",
  "src/__tests__/dev/scenarios/registry.test.ts",
  "tests/helpers/app-error.test.ts",
  "tests/helpers/deferred.test.ts",
  "tests/helpers/dev-intent.test.ts",
  "tests/helpers/diagnostics-reporters.test.ts",
  "tests/helpers/fixtures.test.ts",
  "tests/helpers/repo-contract-parser.test.ts",
  "tests/type-surface-contract.test.ts",
  "tests/windows-dispatch.test.ts",
] as const;
const nodeNamedTestGlobs = ["src/**/*.node.test.{ts,tsx}", "tests/**/*.node.test.{ts,tsx}"] as const;

// Migration-only exceptions for mixed folders. New tests should prefer a
// node-first folder or the *.node.test.* naming convention.
const legacyNodeEnvironmentTestFiles = [
  "src/__tests__/api/schema-barrel-public-api.test.ts",
  "src/__tests__/hooks/tag-mute-settings-contract.test.ts",
  "src/__tests__/hooks/use-breakpoint.test.ts",
] as const;

const testProjectAlias = {
  "@": path.join(import.meta.dirname, "src"),
  "@tests": path.join(import.meta.dirname, "tests"),
};

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const isProductionBuild = command === "build" && mode === "production";
  const sentrySourceMapUploadEnabled = isProductionBuild && Boolean(process.env.SENTRY_AUTH_TOKEN);
  const sentryPlugin = sentrySourceMapUploadEnabled
    ? sentryVitePlugin({
        org: "jey3dayo",
        project: "ultra-rss-reader",
        authToken: process.env.SENTRY_AUTH_TOKEN,
        sourcemaps: {
          filesToDeleteAfterUpload: ["dist/**/*.map"],
        },
      })
    : undefined;

  return {
    plugins: [tailwindcss(), react(), ...(sentryPlugin ? [sentryPlugin] : [])],
    build: {
      target: "es2023",
      ...(sentrySourceMapUploadEnabled ? { sourcemap: "hidden" } : {}),
    },
    resolve: {
      alias: {
        ...(isProductionBuild ? productionDevAliases : {}),
        "@": path.resolve(import.meta.dirname, "./src"),
        "@tests": path.resolve(import.meta.dirname, "./tests"),
      },
    },

    // Vite options tailored for Tauri development
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      headers: {
        "Cache-Control": "no-store",
      },
      hmr: host
        ? {
            protocol: "ws",
            host,
            port: 1421,
          }
        : undefined,
      watch: {
        // tell vite to ignore watching `src-tauri`
        ignored: ["**/src-tauri/**"],
      },
    },
    cacheDir: "node_modules/.vite/vitest",
    test: {
      projects: [
        {
          plugins: [react()],
          resolve: {
            alias: testProjectAlias,
          },
          test: {
            name: nodeProjectName,
            environment: nodeProjectName,
            include: [...nodeEnvironmentTestGlobs, ...nodeNamedTestGlobs, ...legacyNodeEnvironmentTestFiles],
            setupFiles: [],
            sequence: {
              groupOrder: nodeProjectGroupOrder,
            },
          },
        },
        {
          plugins: [react()],
          resolve: {
            alias: testProjectAlias,
          },
          test: {
            name: jsdomProjectName,
            environment: jsdomProjectName,
            include: [...unitTestFileGlobs],
            exclude: [...nodeEnvironmentTestGlobs, ...nodeNamedTestGlobs, ...legacyNodeEnvironmentTestFiles],
            setupFiles: [...jsdomSetupFiles],
            sequence: {
              groupOrder: jsdomProjectGroupOrder,
            },
          },
        },
      ],
      clearMocks: true,
      // Stubs installed with vi.stubGlobal / vi.stubEnv (e.g. requestAnimationFrame,
      // ResizeObserver, import.meta.env.DEV) otherwise leak across test files because
      // clearMocks only resets call history. Auto-restoring them between tests prevents
      // order-dependent flaky failures in DOM/scroll/motion-sensitive suites.
      unstubGlobals: true,
      unstubEnvs: true,
      slowTestThreshold: 300,
      testTimeout: 15_000,
      hookTimeout: 15_000,
    },
  };
});
