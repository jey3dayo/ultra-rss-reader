import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { collectRustFiles } from "@tests/helpers/rust-source-files";
import { describe, expect, it } from "vite-plus/test";

const srcTauriRoot = join(process.cwd(), "src-tauri");
const KEYRING_STORE_DIR = "src/infra/keyring_store/";
const KEYRING_IDENT = "(?:r#)?keyring";
const KEYRING_CRATE_REFERENCE = new RegExp(
  [
    String.raw`(?<![\w#])${KEYRING_IDENT}\s*::`,
    String.raw`\bextern\s+crate\s+${KEYRING_IDENT}\b`,
    String.raw`\buse\s+(?:::\s*)?${KEYRING_IDENT}\b`,
    String.raw`\buse\s+(?:::\s*)?\{[^}]*\b${KEYRING_IDENT}\b`,
  ].join("|"),
);

function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

function rawStringEnd(source: string, quoteIndex: number, hashes: number): number {
  const closing = `"${"#".repeat(hashes)}`;
  const end = source.indexOf(closing, quoteIndex + 1);
  return end === -1 ? source.length : end + closing.length;
}

function quotedEnd(source: string, startIndex: number, quote: string): number {
  let index = startIndex + 1;
  while (index < source.length && source[index] !== quote) {
    index += source[index] === "\\" ? 2 : 1;
  }
  return Math.min(index + 1, source.length);
}

function blockCommentEnd(source: string, startIndex: number): number {
  let depth = 0;
  let index = startIndex;
  while (index < source.length) {
    if (source.startsWith("/*", index)) {
      depth += 1;
      index += 2;
    } else if (source.startsWith("*/", index)) {
      depth -= 1;
      index += 2;
      if (depth === 0) return index;
    } else {
      index += 1;
    }
  }
  return source.length;
}

function charLiteralEnd(source: string, startIndex: number): number | null {
  if (source[startIndex + 1] === "\\") {
    return quotedEnd(source, startIndex, "'");
  }
  return source[startIndex + 2] === "'" ? startIndex + 3 : null;
}

function stripCommentsAndStrings(source: string): string {
  let output = "";
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const rawMatch = /^b?r(#*)"/.exec(rest);
    let end: number | null = null;
    if (rest.startsWith("//")) {
      const newline = source.indexOf("\n", index);
      end = newline === -1 ? source.length : newline;
    } else if (rest.startsWith("/*")) {
      end = blockCommentEnd(source, index);
    } else if (rawMatch !== null) {
      end = rawStringEnd(source, index + rawMatch[0].length - 1, rawMatch[1].length);
    } else if (rest.startsWith('"') || rest.startsWith('b"')) {
      end = quotedEnd(source, index + (rest.startsWith("b") ? 1 : 0), '"');
    } else if (rest.startsWith("'")) {
      end = charLiteralEnd(source, index);
    }
    if (end === null) {
      output += source[index];
      index += 1;
    } else {
      output += blank(source.slice(index, end));
      index = end;
    }
  }
  return output;
}

function loadRustSources(): Map<string, string> {
  const sources = new Map<string, string>();
  for (const file of collectRustFiles(join(srcTauriRoot, "src"))) {
    sources.set(relative(srcTauriRoot, file).split("\\").join("/"), readFileSync(file, "utf8"));
  }
  sources.set("build.rs", readFileSync(join(srcTauriRoot, "build.rs"), "utf8"));
  return sources;
}

function keyringCrateReferenceFiles(sources: ReadonlyMap<string, string>): string[] {
  return [...sources]
    .filter(([, text]) => KEYRING_CRATE_REFERENCE.test(stripCommentsAndStrings(text)))
    .map(([path]) => path);
}

function outsideKeyringStore(paths: readonly string[]): string[] {
  return paths.filter((path) => !path.startsWith(KEYRING_STORE_DIR));
}

function flaggedOutsideStore(text: string): boolean {
  return outsideKeyringStore(keyringCrateReferenceFiles(new Map([["src/commands/probe.rs", text]]))).length > 0;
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

  it.each([
    ["aliased absolute import", "use ::keyring as platform_keyring;"],
    ["aliased import", "use keyring as platform_keyring;"],
    ["grouped alias import", "use ::{keyring as platform_keyring, serde};"],
    ["multi-line grouped import", "use ::{\n    serde,\n    keyring as platform_keyring,\n};"],
    ["extern crate alias", "extern crate keyring as platform_keyring;"],
    ["absolute path call", 'let _ = ::keyring::Entry::new("s", "a");'],
    ["raw identifier alias import", "use ::r#keyring as platform_keyring;"],
    ["comment between crate and path", 'let _ = keyring /* c */ ::Entry::new("s", "a");'],
    ["line comment between crate and path", 'let _ = keyring // c\n    ::Entry::new("s", "a");'],
    ["raw identifier path", 'let _ = r#keyring::Entry::new("s", "a");'],
    ["call after a lifetime", "fn f<'a>(x: &'a str) { let _ = keyring::Entry::new(x, x); }"],
    ["call after a char literal", "fn f() { let _ = 'x'; let _ = keyring::Entry::new(a, b); }"],
  ])("flags %s", (_name, text) => {
    expect(flaggedOutsideStore(text)).toBe(true);
  });

  it.each([
    ["facade call", "crate::infra::keyring_store::set_password(id, pw)?;"],
    ["facade import", "use crate::infra::keyring_store::{self, delete_password};"],
    ["line comment", "// keyring::Entry::new is only allowed in keyring_store\nfn f() {}"],
    ["doc comment", "/// use ::keyring as platform_keyring;\nfn f() {}"],
    ["nested block comment", "/* outer /* inner */ keyring::Entry */ fn f() {}"],
    ["string literal", 'let message = "keyring::Entry failed";'],
    ["escaped quote in string", 'let message = "say \\"hi\\" keyring::Entry";'],
    ["raw string", 'let message = r#"use ::keyring as k; "quoted""#;'],
    ["grouped import of the facade", "use crate::infra::{keyring_store, db};"],
  ])("does not flag %s", (_name, text) => {
    expect(flaggedOutsideStore(text)).toBe(false);
  });
});
