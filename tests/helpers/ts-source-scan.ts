import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parseAst } from "vite";

export type ScriptLang = "ts" | "tsx";

type ModuleReferenceKind =
  | "import"
  | "side-effect-import"
  | "export-from"
  | "export-all"
  | "dynamic-import"
  | "import-type"
  | "require";

export type ModuleReference = {
  specifier: string;
  kind: ModuleReferenceKind;
  importedNames: string[];
  hasNonNamedBinding: boolean;
};

export type AstRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AstRecord {
  return typeof value === "object" && value !== null;
}

export function stringField(node: AstRecord, key: string): string | null {
  const value = node[key];
  return typeof value === "string" ? value : null;
}

export function recordField(node: AstRecord, key: string): AstRecord | null {
  const value = node[key];
  return isRecord(value) && !Array.isArray(value) ? value : null;
}

function arrayField(node: AstRecord, key: string): unknown[] {
  const value = node[key];
  return Array.isArray(value) ? value : [];
}

export function staticStringOf(node: AstRecord | null): string | null {
  if (node === null) {
    return null;
  }
  if (node.type === "Literal") {
    return stringField(node, "value");
  }
  if (node.type !== "TemplateLiteral" || arrayField(node, "expressions").length > 0) {
    return null;
  }
  const [quasi] = arrayField(node, "quasis");
  const value = isRecord(quasi) ? recordField(quasi, "value") : null;
  return value === null ? null : stringField(value, "cooked");
}

export function walkAst(root: unknown, visit: (node: AstRecord, ancestors: AstRecord[]) => void): void {
  const ancestors: AstRecord[] = [];
  const descend = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const child of value) {
        descend(child);
      }
      return;
    }
    if (!isRecord(value)) {
      return;
    }
    const isNode = typeof value.type === "string";
    if (isNode) {
      visit(value, ancestors);
      ancestors.push(value);
    }
    for (const child of Object.values(value)) {
      descend(child);
    }
    if (isNode) {
      ancestors.pop();
    }
  };
  descend(root);
}

function nameOf(node: AstRecord | null): string | null {
  if (node === null) {
    return null;
  }
  return stringField(node, "name") ?? staticStringOf(node);
}

function importBindings(specifiers: unknown[]): Pick<ModuleReference, "importedNames" | "hasNonNamedBinding"> {
  const importedNames: string[] = [];
  let hasNonNamedBinding = false;
  for (const specifier of specifiers) {
    if (!isRecord(specifier)) {
      continue;
    }
    if (specifier.type === "ImportSpecifier") {
      const name = nameOf(recordField(specifier, "imported"));
      if (name !== null) {
        importedNames.push(name);
      }
    } else {
      hasNonNamedBinding = true;
    }
  }
  return { importedNames, hasNonNamedBinding };
}

function exportBindings(specifiers: unknown[]): Pick<ModuleReference, "importedNames" | "hasNonNamedBinding"> {
  const importedNames: string[] = [];
  for (const specifier of specifiers) {
    if (!isRecord(specifier)) {
      continue;
    }
    const name = nameOf(recordField(specifier, "local"));
    if (name !== null) {
      importedNames.push(name);
    }
  }
  return { importedNames, hasNonNamedBinding: false };
}

function referenceOf(node: AstRecord, requireIsGlobal: boolean): ModuleReference | null {
  const source = staticStringOf(recordField(node, "source"));
  switch (node.type) {
    case "ImportDeclaration": {
      if (source === null) {
        return null;
      }
      const specifiers = arrayField(node, "specifiers");
      return {
        specifier: source,
        kind: specifiers.length === 0 ? "side-effect-import" : "import",
        ...importBindings(specifiers),
      };
    }
    case "ExportNamedDeclaration":
      return source === null
        ? null
        : { specifier: source, kind: "export-from", ...exportBindings(arrayField(node, "specifiers")) };
    case "ExportAllDeclaration":
      return source === null
        ? null
        : { specifier: source, kind: "export-all", importedNames: [], hasNonNamedBinding: true };
    case "ImportExpression":
      return source === null
        ? null
        : { specifier: source, kind: "dynamic-import", importedNames: [], hasNonNamedBinding: true };
    case "TSImportType":
      return source === null
        ? null
        : { specifier: source, kind: "import-type", importedNames: [], hasNonNamedBinding: true };
    case "TSImportEqualsDeclaration": {
      const moduleReference = recordField(node, "moduleReference");
      const requiredSource =
        moduleReference !== null && moduleReference.type === "TSExternalModuleReference"
          ? staticStringOf(recordField(moduleReference, "expression"))
          : null;
      return requiredSource === null
        ? null
        : { specifier: requiredSource, kind: "require", importedNames: [], hasNonNamedBinding: true };
    }
    case "CallExpression": {
      const callee = recordField(node, "callee");
      const [firstArgument] = arrayField(node, "arguments");
      const requiredSpecifier = isRecord(firstArgument) ? staticStringOf(firstArgument) : null;
      return requireIsGlobal &&
        callee !== null &&
        callee.type === "Identifier" &&
        callee.name === "require" &&
        requiredSpecifier !== null
        ? { specifier: requiredSpecifier, kind: "require", importedNames: [], hasNonNamedBinding: true }
        : null;
    }
    default:
      return null;
  }
}

function patternBindsName(pattern: unknown, name: string): boolean {
  if (!isRecord(pattern)) {
    return false;
  }
  switch (pattern.type) {
    case "Identifier":
      return pattern.name === name;
    case "ObjectPattern":
      return arrayField(pattern, "properties").some((property) =>
        isRecord(property) && property.type === "RestElement"
          ? patternBindsName(property.argument, name)
          : isRecord(property) && patternBindsName(property.value, name),
      );
    case "ArrayPattern":
      return arrayField(pattern, "elements").some((element) => patternBindsName(element, name));
    case "AssignmentPattern":
      return patternBindsName(pattern.left, name);
    case "RestElement":
      return patternBindsName(pattern.argument, name);
    case "TSParameterProperty":
      return patternBindsName(pattern.parameter, name);
    default:
      return false;
  }
}

function bindsName(node: AstRecord, name: string): boolean {
  switch (node.type) {
    case "VariableDeclarator":
    case "TSImportEqualsDeclaration":
      return patternBindsName(node.id, name);
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ClassDeclaration":
    case "ClassExpression":
      return (
        patternBindsName(node.id, name) || arrayField(node, "params").some((param) => patternBindsName(param, name))
      );
    case "ArrowFunctionExpression":
      return arrayField(node, "params").some((param) => patternBindsName(param, name));
    case "CatchClause":
      return patternBindsName(node.param, name);
    case "ImportSpecifier":
    case "ImportDefaultSpecifier":
    case "ImportNamespaceSpecifier":
      return patternBindsName(node.local, name);
    default:
      return false;
  }
}

export function collectModuleReferences(source: string, lang: ScriptLang): ModuleReference[] {
  const program = parseAst(source, { lang });
  let requireIsGlobal = true;
  walkAst(program, (node) => {
    if (bindsName(node, "require")) {
      requireIsGlobal = false;
    }
  });
  const references: ModuleReference[] = [];
  walkAst(program, (node) => {
    const reference = referenceOf(node, requireIsGlobal);
    if (reference !== null) {
      references.push(reference);
    }
  });
  return references;
}

export function langOfFile(filePath: string): ScriptLang {
  return filePath.endsWith(".tsx") ? "tsx" : "ts";
}

export function listSourceFiles(repoRoot: string, directories: string[], extensions: string[]): string[] {
  return directories.flatMap((directory) =>
    readdirSync(join(repoRoot, directory), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension)))
      .map((entry) => relative(repoRoot, join(entry.parentPath, entry.name)).split(sep).join("/")),
  );
}

export function isTestSourceFile(relativePath: string): boolean {
  return /\.test\.tsx?$/.test(relativePath) || relativePath.startsWith("src/__tests__/");
}

export function readRepoSource(repoRoot: string, relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), "utf8");
}
