import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { type TauriConfig, TauriConfigSchema } from "@/schemas/app-config";
import { parseJsonWithSchema } from "@/schemas/parse";

function readConfig(path: string): TauriConfig {
  return parseJsonWithSchema(readFileSync(resolve(process.cwd(), path), "utf8"), TauriConfigSchema);
}

describe("Tauri bundle identifiers", () => {
  it("keeps packaged builds on the production data directory", () => {
    const baseConfig = readConfig("src-tauri/tauri.conf.json");

    expect(baseConfig.identifier).toBe("com.jey3dayo.ultra-rss-reader");
    expect(readConfig("src-tauri/tauri.release.conf.json").identifier).toBe("com.jey3dayo.ultra-rss-reader");
  });

  it("uses a separate identifier only for dev-mode runs", () => {
    const devConfig = readConfig("src-tauri/tauri.dev.conf.json");
    const baseConfig = readConfig("src-tauri/tauri.conf.json");

    expect(devConfig.identifier).not.toBe(baseConfig.identifier);
  });
});
