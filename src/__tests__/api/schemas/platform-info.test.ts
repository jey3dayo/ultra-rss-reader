import { parse, safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { CredentialStorageSchema, DevRuntimeOptionsSchema } from "@/api/schemas/platform-info";

describe("platform-info schemas", () => {
  it("defaults missing credential cleanup metadata and rejects unknown storage kinds", () => {
    const storage = { storage: "os_keychain", configurable: true };
    expect(parse(CredentialStorageSchema, storage)).toEqual({ ...storage, cleanup_incomplete: false });
    const local = { storage: "local_file", configurable: false, cleanup_incomplete: true };
    expect(parse(CredentialStorageSchema, local)).toEqual(local);
    expect(safeParse(CredentialStorageSchema, { ...storage, storage: "other" }).success).toBe(false);
  });

  it("keeps dev runtime options strict so future options are explicit", () => {
    const validOptions = {
      dev_intent: "browser",
      dev_web_url: "http://localhost:1420",
      dev_window_width: 1280,
      dev_window_height: null,
    };

    expect(parse(DevRuntimeOptionsSchema, validOptions)).toEqual(validOptions);
    expect(
      safeParse(DevRuntimeOptionsSchema, {
        ...validOptions,
        future_dev_option: true,
      }).success,
    ).toBe(false);
  });
});
