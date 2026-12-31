import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const SRC_ROOT = join(process.cwd(), "src");
const SOURCE_EXTENSION = /\.(?:tsx?|css)$/;
const TEST_OR_STORY_FILE = /(?:^|\/)__tests__\/|\.(?:test|stories)\.(?:tsx?)$|\.test\.(?:tsx?)$/;

type SourceFile = { path: string; content: string };
type ScriptScan = { code: string; strings: string[] };

const REGEX_PRECEDING_CHARACTERS = "(,=:[!&|?{};+*%~^";

function scanScript(source: string): ScriptScan {
  const length = source.length;
  const frames: Array<"template" | "substitution" | "brace"> = [];
  const strings: string[] = [];
  let code = "";
  let templateText = "";
  let index = 0;

  const lastSignificant = () => code.trimEnd().slice(-1);
  const endsWithReturn = () => /(?:^|[^\w$])return$/.test(code.trimEnd());

  while (index < length) {
    const char = source[index];
    const next = source[index + 1];

    if (frames[frames.length - 1] === "template") {
      if (char === "\\") {
        templateText += source.slice(index, index + 2);
        code += source.slice(index, index + 2);
        index += 2;
      } else if (char === "`") {
        strings.push(templateText);
        templateText = "";
        frames.pop();
        code += char;
        index += 1;
      } else if (char === "$" && next === "{") {
        strings.push(templateText);
        templateText = "";
        frames.push("substitution");
        code += "${";
        index += 2;
      } else {
        templateText += char;
        code += char;
        index += 1;
      }
      continue;
    }

    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      index = end === -1 ? length : end;
      code += " ";
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? length : end + 2;
      code += " ";
    } else if (char === "'" || char === '"') {
      let end = index + 1;
      let text = "";
      while (end < length && source[end] !== char && source[end] !== "\n") {
        if (source[end] === "\\") {
          text += source.slice(end, end + 2);
          end += 2;
        } else {
          text += source[end];
          end += 1;
        }
      }
      strings.push(text);
      const closed = source[end] === char;
      code += source.slice(index, closed ? end + 1 : end);
      index = closed ? end + 1 : end;
    } else if (char === "`") {
      frames.push("template");
      code += char;
      index += 1;
    } else if (char === "{") {
      if (frames.length > 0) frames.push("brace");
      code += char;
      index += 1;
    } else if (char === "}") {
      if (frames.length > 0) frames.pop();
      code += char;
      index += 1;
    } else if (
      char === "/" &&
      (lastSignificant() === "" || REGEX_PRECEDING_CHARACTERS.includes(lastSignificant()) || endsWithReturn())
    ) {
      let end = index + 1;
      let inClass = false;
      while (end < length && source[end] !== "\n" && (inClass || source[end] !== "/")) {
        if (source[end] === "\\") end += 1;
        else if (source[end] === "[") inClass = true;
        else if (source[end] === "]") inClass = false;
        end += 1;
      }
      const closed = source[end] === "/";
      code += source.slice(index, closed ? end + 1 : end);
      index = closed ? end + 1 : end;
    } else {
      code += char;
      index += 1;
    }
  }

  return { code, strings };
}

function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function isCss(file: SourceFile): boolean {
  return file.path.endsWith(".css");
}

function codeOf(file: SourceFile): string {
  return isCss(file) ? stripCssComments(file.content) : scanScript(file.content).code;
}

function literalsOf(file: SourceFile): string[] {
  return isCss(file) ? [stripCssComments(file.content)] : scanScript(file.content).strings;
}

function listSourceFiles(): SourceFile[] {
  return readdirSync(SRC_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.replaceAll("\\", "/"))
    .filter((entry) => SOURCE_EXTENSION.test(entry) && !TEST_OR_STORY_FILE.test(entry))
    .map((path) => ({ path, content: readFileSync(join(SRC_ROOT, path), "utf8") }));
}

const sourceFiles = listSourceFiles();
const devOnlyDebugFiles = (file: SourceFile) => file.path.startsWith("components/debug/");

function pathsWhere(files: SourceFile[], predicate: (file: SourceFile) => boolean): string[] {
  return files.filter(predicate).map((file) => file.path);
}

const TOKEN_LAYER_EASING_FILES = ["constants/motion.ts", "styles/global.css"];
const EASING_FUNCTION = /cubic-bezier\(|\bsteps\(|\blinear\(|\b(?:ease|transition-timing)-\[(?!var\()/i;
const EASING_STYLE_KEY = /transitionTimingFunction\s*:\s*["'`](?!var\()/i;

function hasInlineEasing(file: SourceFile): boolean {
  return literalsOf(file).some((literal) => EASING_FUNCTION.test(literal)) || EASING_STYLE_KEY.test(codeOf(file));
}

const TRANSITION_END = /transitionend/i;
const TRANSITION_END_MEASUREMENT_FILES: readonly string[] = [];

function hasTransitionEnd(file: SourceFile): boolean {
  return TRANSITION_END.test(codeOf(file));
}

const PX_RADIUS_CLASS =
  /\brounded(?:-[a-z]{1,2})?-\[[^\]]*\d\.?\d*px[^\]]*\]|\[border(?:-[a-z]+)*-radius:[^\]]*\d\.?\d*px/i;
const PX_RADIUS_STYLE_PROP =
  /(?:\bborder\w*Radius|["'`]border(?:-[a-z]+)*-radius["'`])["'`]?\s*:\s*(?:\d|["'`][^"'`]*\d\.?\d*px)/i;
const CSS_PX_RADIUS_DECLARATION = /border(?:-[a-z]+)*-radius\s*:[^;{}]*\d\.?\d*px[^;{}]*/gi;
const CSS_PX_RADIUS_BODY = /border(?:-[a-z]+)*-radius\s*:[^;]*\b\d*\.?\d+px/i;

function hasPxRadiusLiteral(file: SourceFile): boolean {
  const code = codeOf(file);
  return PX_RADIUS_CLASS.test(code) || PX_RADIUS_STYLE_PROP.test(code);
}

function cssPxRadiusDeclarations(css: string): string[] {
  return [...stripCssComments(css).matchAll(CSS_PX_RADIUS_DECLARATION)].map(([declaration]) =>
    declaration.replace(/\s+/g, " ").trim(),
  );
}

function cssRulesWithPxRadius(css: string): string[] {
  return [...stripCssComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => CSS_PX_RADIUS_BODY.test(body))
    .map(([, selector]) => selector.trim());
}

const HIGH_CONTRAST_SPECIAL_CASE = /forced-colors|forced-?color-?adjust|prefers-contrast|contrast-more|contrast-less/i;

function hasHighContrastSpecialCase(file: SourceFile): boolean {
  return HIGH_CONTRAST_SPECIAL_CASE.test(codeOf(file));
}

const ALPHA_LITERAL_BACKGROUND = new RegExp(
  [
    String.raw`\bbg-(?:black|white)\/(?:\d+|\[[^\]]+\])`,
    String.raw`\bbg-\[\s*(?:rgba|hsla)\(`,
    String.raw`\bbg-\[\s*(?:rgb|hsl|oklch|oklab|lab|lch|color)\([^\]]*\/`,
    String.raw`\bbg-\[#(?:[0-9a-f]{4}|[0-9a-f]{8})\]`,
  ].join("|"),
  "i",
);

function hasAlphaLiteralBackground(file: SourceFile): boolean {
  return ALPHA_LITERAL_BACKGROUND.test(codeOf(file));
}

describe("design token boundary contract", () => {
  describe("easing curves stay in the token layer", () => {
    it("defines the shared easing tokens in the token layer files", () => {
      for (const path of TOKEN_LAYER_EASING_FILES) {
        const file = sourceFiles.find((candidate) => candidate.path === path);
        expect(file?.content, path).toMatch(/--motion-ease-standard:\s*cubic-bezier\(/);
      }
    });

    it("keeps cubic-bezier and arbitrary easing utilities out of components, hooks, and motion rules", () => {
      const offenders = pathsWhere(
        sourceFiles.filter((file) => !TOKEN_LAYER_EASING_FILES.includes(file.path)),
        hasInlineEasing,
      );

      expect(offenders).toEqual([]);
    });
  });

  describe("exit cleanup does not wait for transitionend", () => {
    it("has no transitionend listener or handler in production source outside the measurement allowlist", () => {
      const offenders = pathsWhere(
        sourceFiles.filter((file) => !TRANSITION_END_MEASUREMENT_FILES.includes(file.path)),
        hasTransitionEnd,
      );

      expect(offenders).toEqual([]);
    });
  });

  describe("radius uses the Tailwind scale", () => {
    const radiusScopedFiles = sourceFiles.filter((file) => !devOnlyDebugFiles(file));

    it("has no px radius class or inline borderRadius in production components", () => {
      expect(pathsWhere(radiusScopedFiles, hasPxRadiusLiteral)).toEqual([]);
    });

    it("keeps the scrollbar thumb as the only px radius in production stylesheets", () => {
      const stylesheets = radiusScopedFiles.filter(isCss);
      const pxRadiusRules = stylesheets.flatMap((file) =>
        cssRulesWithPxRadius(file.content).map((selector) => `${file.path} ${selector}`),
      );
      const pxRadiusDeclarations = stylesheets.flatMap((file) =>
        cssPxRadiusDeclarations(file.content).map((declaration) => `${file.path} ${declaration}`),
      );

      expect(pxRadiusRules).toEqual(["styles/global.css ::-webkit-scrollbar-thumb"]);
      expect(pxRadiusDeclarations).toEqual(["styles/global.css border-radius: 3px"]);
    });
  });

  describe("high-contrast and forced-colors handling stays in global.css", () => {
    it("redefines the tokens for both modes in global.css", () => {
      const globalCss = sourceFiles.find((file) => file.path === "styles/global.css")?.content ?? "";

      expect(globalCss).toContain("@media (prefers-contrast: more)");
      expect(globalCss).toContain("@media (forced-colors: active)");
    });

    it("has no per-component or motion-rule special case for either mode", () => {
      const offenders = pathsWhere(
        sourceFiles.filter((file) => file.path !== "styles/global.css"),
        hasHighContrastSpecialCase,
      );

      expect(offenders).toEqual([]);
    });
  });

  describe("scrims come from named tokens", () => {
    it("defines the dialog scrim roles and applies them in the dialog shell", () => {
      const dialogShell = sourceFiles.find((file) => file.path === "components/ui/dialog.tsx")?.content ?? "";

      expect(dialogShell).toMatch(/\bbg-dialog-scrim(?![-\w])/);
      expect(dialogShell).toMatch(/\bbg-dialog-scrim-readable\b/);
    });

    it("has no black or white alpha background literal in production components", () => {
      const offenders = pathsWhere(
        sourceFiles.filter((file) => !devOnlyDebugFiles(file) && !isCss(file)),
        hasAlphaLiteralBackground,
      );

      expect(offenders).toEqual([]);
    });
  });
});
