import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { collectRustFiles } from "@tests/helpers/rust-source-files";
import { describe, expect, it } from "vite-plus/test";

// Structural regression guard for plans/022-remote-entry-materialization.md:
// RemoteEntry -> Article field materialization must go through the single
// `article_from_remote_entry` function in service/article_materializer.rs,
// and the `articles` table upsert SQL must live only in
// infra/db/sqlite_article/mutation.rs::upsert_articles_with_conn.
//
// This is a name/string based scan, not full enforcement: a rename, a new
// id-generation helper, a different SQL statement shape (e.g. dynamic SQL or
// a second `INSERT INTO articles`), or hand-inlining the RemoteEntry->Article
// copy again under a different function name would all slip past it. It
// exists to catch the common regression (a new sync path reintroducing an
// inline copy) before it reaches review, not to prove the invariant holds
// for all possible code shapes.

const srcTauriSrcRoot = join(process.cwd(), "src-tauri/src");

// Finds the index of the character that closes the brace opened at
// `openBraceIndex`. This is a lightweight Rust lexer, not a full parser: it
// skips line/block comments, normal and raw string literals, and char
// literals so braces inside them (e.g. a deliberately malformed-JSON string
// used to test error handling, or a mockito response body) never affect
// depth counting. It does not handle nested `/* */` block comments or byte
// string prefixes (`b"..."`, `br"..."`), which are not used inside any
// `#[cfg(test)]` module block in this codebase today.
function findMatchingBraceEnd(source: string, openBraceIndex: number): number {
  let depth = 0;
  let i = openBraceIndex;
  const n = source.length;
  while (i < n) {
    const ch = source[i];

    if (ch === "/" && source[i + 1] === "/") {
      const newlineIndex = source.indexOf("\n", i);
      i = newlineIndex === -1 ? n : newlineIndex + 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const closeIndex = source.indexOf("*/", i + 2);
      i = closeIndex === -1 ? n : closeIndex + 2;
      continue;
    }
    if (ch === "r" && /^r#*"/.test(source.slice(i, i + 8))) {
      const rawOpenMatch = /^r(#*)"/.exec(source.slice(i));
      if (rawOpenMatch) {
        const closer = `"${rawOpenMatch[1]}`;
        const contentStart = i + rawOpenMatch[0].length;
        const closeIndex = source.indexOf(closer, contentStart);
        i = closeIndex === -1 ? n : closeIndex + closer.length;
        continue;
      }
    }
    if (ch === '"') {
      i += 1;
      while (i < n) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "'") {
      // Only a real `'x'` / `'\x'` char literal is consumed as one unit;
      // a lifetime tick (`'a`, `&'static`) has no closing quote and falls
      // through to being scanned character-by-character as normal, which is
      // safe since lifetime identifiers never contain braces.
      const charLiteralMatch = /^'(\\.|[^'\\\n])'/.exec(source.slice(i));
      if (charLiteralMatch) {
        i += charLiteralMatch[0].length;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  return -1;
}

// Finds every inline `#[cfg(test)] mod <name> { ... }` block in `source` by
// pairing the `#[cfg(test)]` attribute with the module keyword that
// immediately follows it, then resolving the block's real extent via brace
// balancing (not "everything after the first `mod tests` substring"). A
// `mod tests { ... }` block WITHOUT a preceding `#[cfg(test)]` attribute is
// production code and is intentionally left untouched.
function findAttributeGatedInlineTestModuleBlocks(source: string): Array<{ start: number; end: number }> {
  const blocks: Array<{ start: number; end: number }> = [];
  const attrPattern = /#\[cfg\(test\)\]\s*\r?\n\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+\w+\s*\{/g;
  let match: RegExpExecArray | null = attrPattern.exec(source);
  while (match !== null) {
    const openBraceIndex = match.index + match[0].length - 1;
    const blockEnd = findMatchingBraceEnd(source, openBraceIndex);
    if (blockEnd === -1) {
      throw new Error(`Could not find matching closing brace for cfg(test) module starting at index ${match.index}`);
    }
    blocks.push({ start: match.index, end: blockEnd + 1 });
    match = attrPattern.exec(source);
  }
  return blocks;
}

// Resolves whether `filePath` is declared entirely as a test module via
// `#[cfg(test)] mod <name>;` (no body) in its directory's `mod.rs`, a sibling
// source module such as `sqlite_tag.rs`, or descendants of a cfg-gated test directory such as
// `infra/db/migration/tests/data_cleanup.rs`. Returns false (never excludes)
// when the relevant `mod.rs` is missing or does not contain a matching
// cfg-gated declaration, so an unverifiable basename can never cause a false
// exclusion.
function isDeclaredAsCfgTestOnlyModule(filePath: string): boolean {
  const dir = dirname(filePath);
  const hasCfgTestDeclaration = (parentModPath: string, moduleName: string): boolean => {
    if (!existsSync(parentModPath)) {
      return false;
    }
    const parentSource = readFileSync(parentModPath, "utf8");
    const escapedName = moduleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const declarationPattern = new RegExp(
      `#\\[cfg\\(test\\)\\]\\s*\\r?\\n\\s*(?:pub(?:\\([^)]*\\))?\\s+)?mod\\s+${escapedName}\\s*;`,
    );
    return declarationPattern.test(parentSource);
  };

  const moduleName = basename(filePath, ".rs");
  if (hasCfgTestDeclaration(join(dir, "mod.rs"), moduleName)) {
    return true;
  }

  const siblingSourceModule = join(dirname(dir), `${basename(dir)}.rs`);
  if (hasCfgTestDeclaration(siblingSourceModule, moduleName)) {
    return true;
  }

  let ancestorDir = dir;
  let ancestorRelativePath = relative(srcTauriSrcRoot, ancestorDir);
  while (ancestorRelativePath && !ancestorRelativePath.startsWith("..") && !isAbsolute(ancestorRelativePath)) {
    if (hasCfgTestDeclaration(join(dirname(ancestorDir), "mod.rs"), basename(ancestorDir))) {
      return true;
    }
    const nextAncestor = dirname(ancestorDir);
    if (nextAncestor === ancestorDir) {
      break;
    }
    ancestorDir = nextAncestor;
    ancestorRelativePath = relative(srcTauriSrcRoot, ancestorDir);
  }
  return false;
}

// Excludes production-irrelevant test code from `source` so fixture-only
// `INSERT INTO articles` and `generate_entry_id(` calls used to build
// expected test values don't count as production duplicates:
// - a file declared entirely as a test module by its parent `mod.rs` or
//   sibling source module (verified via `isDeclaredAsCfgTestOnlyModule`, not by basename alone)
//   contributes nothing;
// - otherwise, every `#[cfg(test)]`-gated inline `mod <name> { ... }` block
//   is removed by its verified brace-balanced extent.
// A `mod tests { ... }` block without the `#[cfg(test)]` attribute is
// production code and is never removed.
function productionSource(filePath: string, source: string): string {
  if (isDeclaredAsCfgTestOnlyModule(filePath)) {
    return "";
  }
  const blocks = findAttributeGatedInlineTestModuleBlocks(source);
  if (blocks.length === 0) {
    return source;
  }
  let result = "";
  let cursor = 0;
  for (const block of blocks) {
    result += source.slice(cursor, block.start);
    cursor = block.end;
  }
  result += source.slice(cursor);
  return result;
}

function collectProductionMatches(pattern: RegExp): Map<string, number> {
  const files = collectRustFiles(srcTauriSrcRoot);
  const countsByFile = new Map<string, number>();
  for (const file of files) {
    const relPath = relative(srcTauriSrcRoot, file).split("\\").join("/");
    const source = readFileSync(file, "utf8");
    const production = productionSource(file, source);
    const matchCount = [...production.matchAll(pattern)].length;
    if (matchCount > 0) {
      countsByFile.set(relPath, matchCount);
    }
  }
  return countsByFile;
}

describe("remote-entry materialization contract", () => {
  it("limits production `generate_entry_id(` calls to the single materializer in article_materializer", () => {
    const counts = collectProductionMatches(/generate_entry_id\(/g);

    // `fn generate_entry_id(` (the definition, in domain/article.rs) also
    // matches this substring pattern, so it is expected to show 1 alongside
    // the single production call site inside article_materializer's
    // `article_from_remote_entry`.
    expect(counts).toEqual(
      new Map([
        ["domain/article.rs", 1],
        ["service/article_materializer.rs", 1],
      ]),
    );
  });

  it("limits production `INSERT INTO articles` SQL to infra/db/sqlite_article/mutation.rs", () => {
    // Matches `INSERT INTO articles (` / `INSERT INTO articles\n` but not
    // `INSERT INTO articles_fts(...)`, which is a separate FTS shadow table
    // with its own insert statements in infra/db/connection/reconcile.rs.
    const counts = collectProductionMatches(/INSERT INTO articles[\s(]/g);

    expect(counts).toEqual(new Map([["infra/db/sqlite_article/mutation.rs", 1]]));
  });
});
