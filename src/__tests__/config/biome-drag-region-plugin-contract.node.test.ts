import {
  fixturePath,
  lintPluginFixtures,
  PLUGIN_FIXTURE_SETUP_TIMEOUT_MS,
  type PluginFixture,
  type PluginFixtureRun,
} from "@tests/helpers/biome-plugin-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

function fixture(name: string, markup: string, flagged: boolean): PluginFixture {
  return { name, source: `export const View = () => ${markup};\n`, flagged };
}

const FIXTURES: readonly PluginFixture[] = [
  fixture("button", '<button type="button" data-tauri-drag-region />', true),
  fixture("input", "<input data-tauri-drag-region />", true),
  fixture("anchor", '<a href="/x" data-tauri-drag-region />', true),
  fixture("component", "<SearchField data-tauri-drag-region />", true),
  fixture("member-component", "<Menu.Trigger data-tauri-drag-region />", true),
  fixture("role-attribute", '<div data-tauri-drag-region role="button" />', true),
  fixture("click-handler", "<div data-tauri-drag-region onClick={() => 1} />", true),
  fixture("content-editable-string", '<div data-tauri-drag-region contentEditable="true" />', true),
  fixture("content-editable-boolean", "<div data-tauri-drag-region contentEditable />", true),
  fixture("titlebar-interactive", "<div data-tauri-drag-region data-titlebar-interactive />", true),
  fixture("with-children", "<div data-tauri-drag-region><span>label</span></div>", true),
  fixture("with-text", "<div data-tauri-drag-region>label</div>", true),
  fixture("valued-with-children", "<div data-tauri-drag-region={true}><b /></div>", true),
  fixture("passive-div", '<div data-tauri-drag-region aria-hidden="true" className="h-full" />', false),
  fixture("valued-passive-div", '<div data-tauri-drag-region={true} className="h-full" />', false),
  fixture("empty-open-close-tags", "<div data-tauri-drag-region></div>", false),
  fixture("whitespace-only-children", "<div data-tauri-drag-region>\n</div>", false),
  fixture("block-comment-only-children", "<div data-tauri-drag-region>{/* spacer */}</div>", false),
  fixture("line-comment-only-children", "<div data-tauri-drag-region>\n  {// spacer\n  }\n</div>", false),
  fixture(
    "comment-and-whitespace-children",
    "<div data-tauri-drag-region>\n  {/* spacer */}\n  {/* more */}\n</div>",
    false,
  ),
  fixture("content-editable-false-boolean-expression", "<div data-tauri-drag-region contentEditable={false} />", false),
  fixture("content-editable-false-string", '<div data-tauri-drag-region contentEditable="false" />', false),
  fixture("content-editable-true-expression", "<div data-tauri-drag-region contentEditable={true} />", true),
  fixture("content-editable-plaintext-only", '<div data-tauri-drag-region contentEditable="plaintext-only" />', true),
  fixture("comment-and-element-children", "<div data-tauri-drag-region>{/* c */}<span /></div>", true),
  fixture("interactive-without-drag-region", '<button type="button" onClick={() => 1}>x</button>', false),
  fixture("undetected-spread-literal-key", '<div {...{ "data-tauri-drag-region": true }} />', false),
  fixture("undetected-spread-on-button", '<button type="button" {...{ "data-tauri-drag-region": true }} />', false),
  fixture("undetected-multiline-spread", '<div\n  {...{\n    "data-tauri-drag-region": true,\n  }}\n/>', false),
  fixture("undetected-forwarded-props", "<div {...rest} data-tauri-drag-region />", false),
];

let run: PluginFixtureRun;

beforeAll(() => {
  run = lintPluginFixtures(FIXTURES);
}, PLUGIN_FIXTURE_SETUP_TIMEOUT_MS);

afterAll(() => {
  run.cleanup();
});

describe("biome drag-region plugin contract", () => {
  it("fails the repository lint when any violating fixture is present", () => {
    expect(run.flaggedStatus).not.toBe(0);
  });

  it("passes the repository lint with no diagnostics for the accepted fixtures", () => {
    expect(run.acceptedStatus).toBe(0);
    expect(run.acceptedDiagnosticCount).toBe(0);
  });

  for (const flagged of FIXTURES.filter((candidate) => candidate.flagged)) {
    it(`reports a plugin diagnostic for ${flagged.name}`, () => {
      expect(run.flaggedPluginPaths.has(fixturePath(flagged))).toBe(true);
    });
  }
});
