import { brands } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { contrastRatio, cssColorToHex } from "./color";

describe("cssColorToHex", () => {
  it("az oklch() értéket sRGB hexre váltja", () => {
    expect(cssColorToHex("oklch(1 0 0)")).toBe("#ffffff");
    expect(cssColorToHex("oklch(0 0 0)")).toBe("#000000");
    expect(cssColorToHex("oklch(62.8% 0.2577 29.23)")).toBe("#ff0000");
    expect(cssColorToHex("oklch(62.8% 0.2577 29.23deg)")).toBe("#ff0000");
  });

  // Referenciaértékek a gamer brand valódi tokenjeiből (a snapshotban és a sötét palettán ezek látszanak).
  it.each([
    ["oklch(0.8 0.14 82)", "#eab444"],
    ["oklch(0.52 0.08 65)", "#895f34"],
    ["oklch(0.19 0.025 50)", "#1d1009"],
    ["oklch(0.25 0.035 52)", "#2f1d12"],
    ["oklch(0.2 0.04 55)", "#241104"],
  ])("%s → %s", (input, expected) => {
    expect(cssColorToHex(input)).toBe(expected);
  });

  it("a negatív hue-t a pozitív megfelelőjével azonosan kezeli", () => {
    expect(cssColorToHex("oklch(62.8% 0.2577 -330.77)")).toBe("#ff0000");
  });

  it("az alfa-csatornát elhagyja, a hexet változatlanul (kisbetűvel) adja vissza", () => {
    expect(cssColorToHex("oklch(1 0 0 / 0.5)")).toBe("#ffffff");
    expect(cssColorToHex("#ABCDEF")).toBe("#abcdef");
  });

  it.each([
    "oklch(0.5 0.1 0.25turn)",
    "oklch(0.5 none 82)",
    "oklch(0.5 40% 82)",
    "rgb(0 0 0)",
    "var(--primary)",
  ])("nem támogatott alakra (%s) hibát dob, nem esik csendben alapszínre", (input) => {
    expect(() => cssColorToHex(input)).toThrow(/nem konvertálható/);
  });

  it("minden regisztrált brand minden színtokenje konvertálható", () => {
    for (const brand of brands) {
      for (const value of Object.values(brand.theme.colors)) {
        expect(cssColorToHex(value)).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });
});

describe("contrastRatio", () => {
  it("a WCAG-skálán számol", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });
});
