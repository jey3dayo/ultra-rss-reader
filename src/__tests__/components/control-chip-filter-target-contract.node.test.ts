import { describe, expect, it } from "vite-plus/test";
import { controlChipVariants } from "@/design-system";

function tokens(className: string): string[] {
  return className.split(/\s+/).filter(Boolean);
}

describe("control chip filter variant target size contract", () => {
  it("is 32px high for desktop pointers and returns to 44px for coarse pointers", () => {
    const filterTokens = tokens(controlChipVariants({ size: "filter" }));

    expect(filterTokens).toContain("min-h-8");
    expect(filterTokens).toContain("pointer-coarse:min-h-11");
  });

  it("does not give the compact variant the coarse-pointer height", () => {
    expect(tokens(controlChipVariants({ size: "compact" }))).not.toContain("pointer-coarse:min-h-11");
  });
});
