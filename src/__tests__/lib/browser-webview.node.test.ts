import { Result } from "@praha/byethrow";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { describe, expect, it } from "vite-plus/test";
import { toBrowserWebviewBounds, toBrowserWebviewBoundsResult } from "@/lib/browser/browser-webview";

setupBrowserTestDom();

describe("browser-webview helpers", () => {
  it("returns typed browser bounds for measurable rectangles", () => {
    const result = toBrowserWebviewBoundsResult(new DOMRect(10.4, 20.4, 300, 200));

    expect(Result.unwrap(result)).toEqual({
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });
  });

  it("keeps the nullable wrapper for existing callers", () => {
    expect(toBrowserWebviewBounds(new DOMRect(10, 20, 300, 200))).toEqual({
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });
    expect(toBrowserWebviewBounds(new DOMRect(10, 20, 0, 200))).toBeNull();
  });

  it("returns typed failures for empty browser bounds", () => {
    expect(Result.unwrapError(toBrowserWebviewBoundsResult(new DOMRect(10, 20, 0, 200)))).toBe("empty_rect");
    expect(
      Result.unwrapError(
        toBrowserWebviewBoundsResult(new DOMRect(10, 20, 300, 200), {
          unit: "physical",
          scaleFactor: 0,
        }),
      ),
    ).toBe("invalid_scale_factor");
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 0])(
    "rejects non-positive or non-finite physical scale factors: %s",
    (scaleFactor) => {
      expect(
        Result.unwrapError(
          toBrowserWebviewBoundsResult(new DOMRect(10, 20, 300, 200), {
            unit: "physical",
            scaleFactor,
          }),
        ),
      ).toBe("invalid_scale_factor");
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 0])(
    "rejects malformed explicit logical scale factors before fallback: %s",
    (scaleFactor) => {
      expect(
        Result.unwrapError(
          toBrowserWebviewBoundsResult(new DOMRect(10, 20, 300, 200), {
            scaleFactor,
          }),
        ),
      ).toBe("invalid_scale_factor");
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0])(
    "falls back when devicePixelRatio is malformed: %s",
    (devicePixelRatio) => {
      Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        value: devicePixelRatio,
      });

      expect(
        Result.unwrap(
          toBrowserWebviewBoundsResult(new DOMRect(10, 20, 300, 200), {
            unit: "physical",
          }),
        ),
      ).toEqual({
        x: 10,
        y: 20,
        width: 300,
        height: 200,
        unit: "physical",
      });
    },
  );

  it("scales fractional coordinates before rounding physical pixels", () => {
    const options = { unit: "physical", scaleFactor: 1.5 } as const;
    expect(Result.unwrap(toBrowserWebviewBoundsResult(new DOMRect(1.4, 2.4, 3.4, 4.4), options))).toEqual({
      x: 2,
      y: 4,
      width: 5,
      height: 7,
      unit: "physical",
    });
    expect(Result.unwrapError(toBrowserWebviewBoundsResult(new DOMRect(0, 0, 0.3, 1), options))).toBe("empty_bounds");
  });
});
