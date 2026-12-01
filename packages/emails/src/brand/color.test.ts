import { describe, expect, it } from "vitest";

import { contrastRatio, cssColorToHex } from "./color";

describe("cssColorToHex", () => {
  it("az oklch() értéket sRGB hexre váltja", () => {
    expect(cssColorToHex("oklch(1 0 0)")).toBe("#ffffff");
    expect(cssColorToHex("oklch(0 0 0)")).toBe("#000000");
    expect(cssColorToHex("oklch(62.8% 0.2577 29.23)")).toBe("#ff0000");
  });

  it("az alfa-csatornát elhagyja, a hexet változatlanul (kisbetűvel) adja vissza", () => {
    expect(cssColorToHex("oklch(1 0 0 / 0.5)")).toBe("#ffffff");
    expect(cssColorToHex("#ABCDEF")).toBe("#abcdef");
  });

  it("ismeretlen formátumra undefined-ot ad (a hívó alapértéket használ)", () => {
    expect(cssColorToHex("rgb(0 0 0)")).toBeUndefined();
    expect(cssColorToHex("var(--primary)")).toBeUndefined();
  });
});

describe("contrastRatio", () => {
  it("a WCAG-skálán számol", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });
});
