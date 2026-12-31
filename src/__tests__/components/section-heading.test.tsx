import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { SectionHeading } from "@/design-system";

describe("SectionHeading", () => {
  it("renders a level-3 heading with shared styling", () => {
    render(<SectionHeading>Appearance</SectionHeading>);

    expect(screen.getByRole("heading", { level: 3, name: "Appearance" })).toHaveClass(
      "font-sans",
      "text-(length:--font-size-sm)",
      "text-[color:var(--section-heading-color)]",
    );
  });
});
