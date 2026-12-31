import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { MOBILE_LAYOUT_BREAKPOINT_PX } from "@/constants/ui-layout";

function readTouchVariantBlock(): string {
  const source = readFileSync(join(process.cwd(), "src/styles/global.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const match = source.match(/@custom-variant touch \{([\s\S]*?)\n\}/);
  if (!match) {
    throw new Error("global.css has no block-form @custom-variant touch");
  }
  return match[1];
}

describe("touch variant", () => {
  it("restores the touch hit area for coarse pointers and below the mobile layout breakpoint", () => {
    const block = readTouchVariantBlock();

    expect(block).toContain("@media (pointer: coarse)");
    expect(block).toContain(`@media (width < ${MOBILE_LAYOUT_BREAKPOINT_PX / 16}rem)`);
  });
});
