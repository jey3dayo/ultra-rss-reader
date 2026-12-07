import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { collectRustFiles } from "@tests/helpers/rust-source-files";
import { describe, expect, it } from "vitest";

const srcTauriRoot = join(process.cwd(), "src-tauri");
const KEYRING_STORE_DIR = "src/infra/keyring_store/";
const KEYRING_CRATE_REFERENCE = /(?<![\w])keyring::|\bextern\s+crate\s+keyring\b|\buse\s+keyring\b/;

function loadRustSources(): Map<string, string> {
  const sources = new Map<string, string>();
  for (const file of collectRustFiles(join(srcTauriRoot, "src"))) {
    sources.set(relative(srcTauriRoot, file).split("\\").join("/"), readFileSync(file, "utf8"));
  }
  sources.set("build.rs", readFileSync(join(srcTauriRoot, "build.rs"), "utf8"));
  return sources;
}

function keyringCrateReferenceFiles(sources: ReadonlyMap<string, string>): string[] {
  return [...sources].filter(([, text]) => KEYRING_CRATE_REFERENCE.test(text)).map(([path]) => path);
}

function outsideKeyringStore(paths: readonly string[]): string[] {
  return paths.filter((path) => !path.startsWith(KEYRING_STORE_DIR));
}

describe("keyring crate boundary contract", () => {
  it("sees keyring crate references inside infra/keyring_store", () => {
    const referencing = keyringCrateReferenceFiles(loadRustSources());

    expect(referencing.filter((path) => path.startsWith(KEYRING_STORE_DIR)).length).toBeGreaterThan(0);
  });

  it("confines keyring crate references to infra/keyring_store", () => {
    expect(outsideKeyringStore(keyringCrateReferenceFiles(loadRustSources()))).toEqual([]);
  });

  it("flags a keyring crate call placed outside infra/keyring_store", () => {
    const sources = new Map([
      ["src/commands/account_commands/leak.rs", 'let entry = keyring::Entry::new("svc", id)?;'],
      ["src/commands/account_commands/leak_use.rs", "use keyring::Entry;"],
      ["src/infra/keyring_store/mod.rs", 'let entry = keyring::Entry::new("svc", id)?;'],
    ]);

    expect(outsideKeyringStore(keyringCrateReferenceFiles(sources))).toEqual([
      "src/commands/account_commands/leak.rs",
      "src/commands/account_commands/leak_use.rs",
    ]);
  });

  it("does not flag calls that go through the keyring_store facade", () => {
    const sources = new Map([
      ["src/commands/account_commands/ok.rs", "crate::infra::keyring_store::set_password(id, pw)?;"],
      ["src/commands/account_commands/ok_use.rs", "use crate::infra::keyring_store::{self, delete_password};"],
    ]);

    expect(keyringCrateReferenceFiles(sources)).toEqual([]);
  });
});
