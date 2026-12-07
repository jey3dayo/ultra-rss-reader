import {
  fixturePath,
  lintPluginFixtures,
  PLUGIN_FIXTURE_SETUP_TIMEOUT_MS,
  type PluginFixture,
  type PluginFixtureRun,
} from "@tests/helpers/biome-plugin-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

function fixture(name: string, body: string, flagged: boolean): PluginFixture {
  return { name, source: `export const Shell = () => (\n${body}\n);\n`, flagged };
}

const OVERLAY_ROOT_ON_SELF_CLOSING = `  <div className="relative">
    <div data-browser-overlay-root="" className={cn("absolute inset-0", overlayTitlebar && "desktop-overlay-titlebar")} />
    <div className="min-h-0 flex-1">
      <AppLayout />
    </div>
  </div>`;

const FIXTURES: readonly PluginFixture[] = [
  fixture(
    "layout-wrapper-next-to-overlay-root",
    `  <div className="relative">
    <div data-browser-overlay-root="" className="absolute inset-0" />
    <div className="min-h-0 flex-1 desktop-overlay-titlebar">
      <AppLayout />
    </div>
  </div>`,
    true,
  ),
  fixture(
    "overlay-root-closed-by-empty-tag-then-wrapper",
    `  <div className="relative">
    <div data-browser-overlay-root=""></div>
    <div className={cn("min-h-0 flex-1", overlayTitlebar && "desktop-overlay-titlebar")}>
      <AppLayout />
    </div>
  </div>`,
    true,
  ),
  fixture("pane-root", '  <section className="flex h-full desktop-overlay-titlebar" />', true),
  fixture("overlay-class-in-template", "  <div className={`pane desktop-overlay-titlebar`} />", true),
  fixture("offset-on-layout", '  <div className="flex desktop-titlebar-offset" />', true),
  fixture(
    "offset-on-overlay-root",
    '  <div data-browser-overlay-root="" className="absolute desktop-titlebar-offset" />',
    true,
  ),
  { name: "offset-in-constant", source: "export const OFFSET = 'desktop-titlebar-offset';\n", flagged: true },
  fixture("overlay-root-self-closing", OVERLAY_ROOT_ON_SELF_CLOSING, false),
  fixture(
    "overlay-root-with-empty-open-close-tags",
    '  <div data-browser-overlay-root="" className="desktop-overlay-titlebar"></div>',
    false,
  ),
  fixture(
    "descendant-of-overlay-root",
    `  <div data-browser-overlay-root>
    <div className="desktop-overlay-titlebar" />
  </div>`,
    false,
  ),
  fixture(
    "token-in-comments",
    `  <div className="relative">
    {/* desktop-overlay-titlebar desktop-titlebar-offset */}
    <div className="min-h-0" />
  </div>`,
    false,
  ),
  fixture(
    "shell-modifier-and-custom-property",
    `  <div className={cn("desktop-overlay-titlebar-shell", "pt-[calc(var(--desktop-titlebar-offset)+0.75rem)]")} />`,
    false,
  ),
];

let run: PluginFixtureRun;

beforeAll(() => {
  run = lintPluginFixtures(FIXTURES);
}, PLUGIN_FIXTURE_SETUP_TIMEOUT_MS);

afterAll(() => {
  run.cleanup();
});

describe("desktop titlebar class boundary contract", () => {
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
