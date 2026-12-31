import {
  collectModuleReferences,
  isTestSourceFile,
  listSourceFiles,
  readRepoSource,
} from "@tests/helpers/ts-source-scan";
import { describe, expect, it } from "vite-plus/test";

const BYETHROW_SPECIFIER = "@praha/byethrow";
const repoRoot = process.cwd();

const componentSourceFiles = listSourceFiles(repoRoot, ["src"], [".tsx"]).filter(
  (relativePath) => !isTestSourceFile(relativePath),
);

function importsByethrow(source: string): boolean {
  return collectModuleReferences(source, "tsx").some((reference) => reference.specifier === BYETHROW_SPECIFIER);
}

describe(".tsx byethrow import contract", () => {
  it("keeps @praha/byethrow out of production .tsx components; move Result inspection into a helper, src/lib, or an adapter hook", () => {
    const offenders = componentSourceFiles.filter((relativePath) =>
      importsByethrow(readRepoSource(repoRoot, relativePath)),
    );

    expect(offenders).toEqual([]);
  });
});
