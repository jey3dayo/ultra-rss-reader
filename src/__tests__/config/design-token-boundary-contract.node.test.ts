import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = join(process.cwd(), "src");
const SOURCE_EXTENSION = /\.(?:tsx?|css)$/;
const TEST_OR_STORY_FILE = /(?:^|\/)__tests__\/|\.(?:test|stories)\.(?:tsx?)$|\.test\.(?:tsx?)$/;

type SourceFile = { path: string; content: string };

function listSourceFiles(): SourceFile[] {
  return readdirSync(SRC_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.replaceAll("\\", "/"))
    .filter((entry) => SOURCE_EXTENSION.test(entry) && !TEST_OR_STORY_FILE.test(entry))
    .map((path) => ({ path, content: readFileSync(join(SRC_ROOT, path), "utf8") }));
}

const sourceFiles = listSourceFiles();
const devOnlyDebugFiles = (file: SourceFile) => file.path.startsWith("components/debug/");

function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function filesMatching(files: SourceFile[], pattern: RegExp): string[] {
  return files.filter((file) => pattern.test(file.content)).map((file) => file.path);
}

const INLINE_EASING =
  /cubic-bezier\(|\bsteps\(|\blinear\(|\b(?:ease|transition-timing)-\[(?!var\()|transitionTimingFunction\s*:\s*["'`](?!var\()/i;
const TOKEN_LAYER_EASING_FILES = ["constants/motion.ts", "styles/global.css"];
const TRANSITION_END_LISTENER = /transitionend/i;
const PX_RADIUS_CLASS =
  /\brounded(?:-[a-z]{1,2})?-\[[^\]]*\d\.?\d*px[^\]]*\]|\[border(?:-[a-z]+)*-radius:[^\]]*\d\.?\d*px/i;
const PX_RADIUS_STYLE_PROP = /\bborder\w*Radius\s*:\s*(?:\d|["'`][^"'`]*\d\.?\d*px)/i;
const HIGH_CONTRAST_SPECIAL_CASE = /forced-colors|forced-?color-?adjust|prefers-contrast|contrast-more|contrast-less/i;
const ALPHA_LITERAL_BACKGROUND = /\bbg-(?:black|white)\/(?:\d+|\[[^\]]+\])|\bbg-\[\s*(?:rgba?|hsla?|oklch)\(/;

const CSS_PX_RADIUS_DECLARATION = /border(?:-[a-z]+)*-radius\s*:[^;{}]*\d\.?\d*px[^;{}]*/g;

function cssPxRadiusDeclarations(css: string): string[] {
  return [...stripCssComments(css).matchAll(CSS_PX_RADIUS_DECLARATION)].map(([declaration]) =>
    declaration.replace(/\s+/g, " ").trim(),
  );
}

function cssRulesWithPxRadius(css: string): string[] {
  const rules = [...stripCssComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return rules
    .filter(([, , body]) => /border(?:-[a-z]+)*-radius\s*:[^;]*\b\d*\.?\d+px/.test(body))
    .map(([, selector]) => selector.trim());
}

describe("design token boundary contract", () => {
  it("reads the production source tree it guards", () => {
    const paths = sourceFiles.map((file) => file.path);

    expect(paths.length).toBeGreaterThan(200);
    expect(paths).toEqual(
      expect.arrayContaining(["components/ui/dialog.tsx", "styles/global.css", "styles/motion.css"]),
    );
    expect(paths.some((path) => TEST_OR_STORY_FILE.test(path))).toBe(false);
  });

  describe("easing curves stay in the token layer", () => {
    it("defines the shared easing tokens in the token layer files", () => {
      for (const path of TOKEN_LAYER_EASING_FILES) {
        const file = sourceFiles.find((candidate) => candidate.path === path);
        expect(file?.content, path).toMatch(/--motion-ease-standard:\s*cubic-bezier\(/);
      }
    });

    it("keeps cubic-bezier and arbitrary easing utilities out of components, hooks, and motion rules", () => {
      const offenders = filesMatching(
        sourceFiles.filter((file) => !TOKEN_LAYER_EASING_FILES.includes(file.path)),
        INLINE_EASING,
      );

      expect(offenders).toEqual([]);
    });

    it("flags an inline curve in a component class or stylesheet", () => {
      expect(INLINE_EASING.test('className="ease-[cubic-bezier(0.4,0,0.2,1)]"')).toBe(true);
      expect(INLINE_EASING.test("transition: opacity 120ms cubic-bezier(0.4, 0, 0.2, 1);")).toBe(true);
      expect(INLINE_EASING.test('className="ease-standard duration-200"')).toBe(false);
      expect(INLINE_EASING.test('style={{ transitionTimingFunction: "steps(2, jump-none)" }}')).toBe(true);
      expect(INLINE_EASING.test("transition: opacity 120ms CUBIC-BEZIER(0.4, 0, 0.2, 1);")).toBe(true);
      expect(INLINE_EASING.test('className="ease-[var(--motion-ease-standard)]"')).toBe(false);
    });
  });

  describe("exit cleanup does not wait for transitionend", () => {
    it("has no transitionend listener or handler in production source", () => {
      expect(filesMatching(sourceFiles, TRANSITION_END_LISTENER)).toEqual([]);
    });

    it("flags the listener forms that would wait for a transition", () => {
      expect(TRANSITION_END_LISTENER.test('node.addEventListener("transitionend", cleanup)')).toBe(true);
      expect(TRANSITION_END_LISTENER.test("<div onTransitionEnd={cleanup} />")).toBe(true);
      expect(TRANSITION_END_LISTENER.test("setTimeout(cleanup, durationMs)")).toBe(false);
    });
  });

  describe("radius uses the Tailwind scale", () => {
    const radiusScopedFiles = sourceFiles.filter((file) => !devOnlyDebugFiles(file));

    it("has no px radius class or inline borderRadius in production components", () => {
      const offenders = radiusScopedFiles
        .filter((file) => PX_RADIUS_CLASS.test(file.content) || PX_RADIUS_STYLE_PROP.test(file.content))
        .map((file) => file.path);

      expect(offenders).toEqual([]);
    });

    it("keeps the scrollbar thumb as the only px radius in production stylesheets", () => {
      const pxRadiusRules = radiusScopedFiles
        .filter((file) => file.path.endsWith(".css"))
        .flatMap((file) => cssRulesWithPxRadius(file.content).map((selector) => `${file.path} ${selector}`));

      const pxRadiusDeclarations = radiusScopedFiles
        .filter((file) => file.path.endsWith(".css"))
        .flatMap((file) => cssPxRadiusDeclarations(file.content).map((declaration) => `${file.path} ${declaration}`));

      expect(pxRadiusRules).toEqual(["styles/global.css ::-webkit-scrollbar-thumb"]);
      expect(pxRadiusDeclarations).toEqual(["styles/global.css border-radius: 3px"]);
    });

    it("flags px radius literals in classes, inline styles, and stylesheets", () => {
      expect(PX_RADIUS_CLASS.test('className="rounded-[22px] p-2"')).toBe(true);
      expect(PX_RADIUS_CLASS.test('className="rounded-t-[0.5px]"')).toBe(true);
      expect(PX_RADIUS_CLASS.test('className="rounded-[8px_12px]"')).toBe(true);
      expect(PX_RADIUS_CLASS.test('className="[border-radius:8px]"')).toBe(true);
      expect(PX_RADIUS_STYLE_PROP.test("style={{ borderTopLeftRadius: 8 }}")).toBe(true);
      expect(PX_RADIUS_STYLE_PROP.test('style={{ borderRadius: "0 8px" }}')).toBe(true);
      expect(PX_RADIUS_STYLE_PROP.test("style={{ borderStartStartRadius: 8 }}")).toBe(true);
      expect(PX_RADIUS_CLASS.test('className="rounded-[8PX]"')).toBe(true);
      expect(PX_RADIUS_STYLE_PROP.test('style={{ borderRadius: "var(--radius-md)" }}')).toBe(false);
      expect(cssPxRadiusDeclarations(".a { .b { color: red; }\n  border-radius: 8px; }")).toEqual([
        "border-radius: 8px",
      ]);
      expect(cssPxRadiusDeclarations(".a { border-radius: var(--radius-md); }")).toEqual([]);
      expect(PX_RADIUS_CLASS.test('className="rounded-2xl"')).toBe(false);
      expect(PX_RADIUS_STYLE_PROP.test('style={{ borderRadius: "12px" }}')).toBe(true);
      expect(PX_RADIUS_STYLE_PROP.test("style={{ borderRadius: 8 }}")).toBe(true);
      expect(cssRulesWithPxRadius(".card { border-radius: 6px; }\n.pill { border-radius: 9999px; }")).toEqual([
        ".card",
        ".pill",
      ]);
      expect(cssRulesWithPxRadius(".card { border-radius: var(--radius-md); }")).toEqual([]);
    });
  });

  describe("high-contrast and forced-colors handling stays in global.css", () => {
    it("redefines the tokens for both modes in global.css", () => {
      const globalCss = sourceFiles.find((file) => file.path === "styles/global.css")?.content ?? "";

      expect(globalCss).toContain("@media (prefers-contrast: more)");
      expect(globalCss).toContain("@media (forced-colors: active)");
    });

    it("has no per-component or motion-rule special case for either mode", () => {
      const offenders = filesMatching(
        sourceFiles.filter((file) => file.path !== "styles/global.css"),
        HIGH_CONTRAST_SPECIAL_CASE,
      );

      expect(offenders).toEqual([]);
    });

    it("flags Tailwind variants, media queries, and matchMedia reads for either mode", () => {
      expect(HIGH_CONTRAST_SPECIAL_CASE.test('className="forced-colors:border-[Highlight]"')).toBe(true);
      expect(HIGH_CONTRAST_SPECIAL_CASE.test("@media (prefers-contrast: more) { .row { opacity: 1; } }")).toBe(true);
      expect(HIGH_CONTRAST_SPECIAL_CASE.test('matchMedia("(forced-colors: active)")')).toBe(true);
      expect(HIGH_CONTRAST_SPECIAL_CASE.test('className="forced-color-adjust-none"')).toBe(true);
      expect(HIGH_CONTRAST_SPECIAL_CASE.test("forced-color-adjust: none;")).toBe(true);
      expect(HIGH_CONTRAST_SPECIAL_CASE.test('style={{ forcedColorAdjust: "none" }}')).toBe(true);
      expect(HIGH_CONTRAST_SPECIAL_CASE.test('className="border-border"')).toBe(false);
    });
  });

  describe("scrims come from named tokens", () => {
    it("defines the dialog scrim roles and applies them in the dialog shell", () => {
      const dialogShell = sourceFiles.find((file) => file.path === "components/ui/dialog.tsx")?.content ?? "";

      expect(dialogShell).toMatch(/\bbg-dialog-scrim(?![-\w])/);
      expect(dialogShell).toMatch(/\bbg-dialog-scrim-readable\b/);
    });

    it("has no black or white alpha background literal in production components", () => {
      const offenders = filesMatching(
        sourceFiles.filter((file) => !devOnlyDebugFiles(file) && !file.path.endsWith(".css")),
        ALPHA_LITERAL_BACKGROUND,
      );

      expect(offenders).toEqual([]);
    });

    it("flags ad hoc alpha backgrounds", () => {
      expect(ALPHA_LITERAL_BACKGROUND.test('className="fixed inset-0 bg-black/40"')).toBe(true);
      expect(ALPHA_LITERAL_BACKGROUND.test('className="bg-white/[0.08]"')).toBe(true);
      expect(ALPHA_LITERAL_BACKGROUND.test('className="bg-[rgba(0,0,0,0.4)]"')).toBe(true);
      expect(ALPHA_LITERAL_BACKGROUND.test('className="bg-dialog-scrim bg-surface-2/88"')).toBe(false);
    });
  });
});
