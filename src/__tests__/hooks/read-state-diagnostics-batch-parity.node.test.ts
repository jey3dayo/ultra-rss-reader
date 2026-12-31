import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import type { ReadDiagnosticEventArgs } from "@/api/schemas";
import { envelopeByteSizeForTests } from "@/components/reader/hooks/article/read-state-diagnostics";

// Shared with the Rust-side fixture consumer:
// src-tauri/src/commands/log_commands.rs::tests::read_diagnostics_batch_size_calc_matches_the_canonical_wire_fixture_byte_counts
//
// `expectedBytes` in the fixture was computed independently with Python's json.dumps(obj,
// separators=(",", ":")) encoded as UTF-8 -- not by calling envelopeByteSize/realByteSize
// themselves -- so this test actually pins the `{ events, droppedCount }` camelCase envelope
// shape: if the frontend ever started sending a different key name, the measured byte count
// would move away from this fixed number instead of trivially matching it.
const FIXTURE_PATH = join(process.cwd(), "tests/fixtures/read-diagnostics/batch-parity.json");

type FixtureCase = {
  name: string;
  wire: { events: ReadDiagnosticEventArgs[]; droppedCount: number };
  expectedBytes: number;
};

type Fixture = { cases: FixtureCase[] };

function loadFixture(): Fixture {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Fixture;
}

describe("read diagnostics batch byte-size parity (frontend side)", () => {
  const fixture = loadFixture();

  it("carries at least one case", () => {
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  for (const testCase of fixture.cases) {
    it(`matches the canonical wire fixture byte count for ${testCase.name}`, () => {
      const measured = envelopeByteSizeForTests(testCase.wire.events, testCase.wire.droppedCount);
      expect(measured).toBe(testCase.expectedBytes);
    });
  }
});
