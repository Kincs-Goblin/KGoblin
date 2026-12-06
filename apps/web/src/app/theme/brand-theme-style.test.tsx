import { brands } from "@kg/brand-config";
import { render } from "@testing-library/react";

import { BrandThemeStyle } from "./brand-theme-style";

vi.mock("./fonts", () => ({
  fontVariableByKey: {
    cinzel: "--font-cinzel",
    "cinzel-decorative": "--font-cinzel-decorative",
    alegreya: "--font-alegreya",
    "alegreya-sans": "--font-alegreya-sans",
    inter: "--font-inter",
  },
}));

describe("BrandThemeStyle", () => {
  it("a brand tokenjeit és fontjait a :root CSS-változóiként adja ki", () => {
    const brand = brands[0]!;
    const { container } = render(<BrandThemeStyle brand={brand} />);
    const css = container.querySelector("style")?.textContent ?? "";

    expect(css.startsWith(":root{")).toBe(true);
    expect(css).toContain(`--background:${brand.theme.colors.background};`);
    expect(css).toContain(`--rarity-legendary:${brand.theme.colors["rarity-legendary"]};`);
    expect(css).toContain("--font-heading:var(--font-cinzel)");
    expect(css).toContain(`color-scheme:${brand.theme.colorScheme};`);
    expect(container.querySelector("style")?.dataset.colorScheme).toBe(brand.theme.colorScheme);
  });

  it("a brand-grafikákat url() változóként adja ki, display-font nélkül a címfontot használja", () => {
    const brand = brands.find((b) => b.theme.assets)!;
    const { container } = render(<BrandThemeStyle brand={brand} />);
    const css = container.querySelector("style")?.textContent ?? "";

    expect(css).toContain(`--asset-parchment:url("${brand.theme.assets!.parchment}");`);
    expect(css).toContain(`--asset-pillar-shaft:url("${brand.theme.assets!.pillar.shaft}");`);
    // A gamer brand két betűcsaládot használ: a display a címfont (Cinzel).
    expect(css).toContain("--font-display:var(--font-cinzel)");
  });
});
