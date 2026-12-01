import { brands, type Brand } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { contrastRatio } from "./color";
import { resolveEmailBrand } from "./email-brand";

function withEmail(email: Brand["email"]): Brand {
  return { ...structuredClone(brands[0]!), email };
}

describe("resolveEmailBrand", () => {
  it("email-blokk nélkül alapértéket ad: témából számolt hex paletta, logó és jogi adat nélkül", () => {
    const brand = resolveEmailBrand(withEmail(undefined));

    expect(brand.logo).toBeUndefined();
    expect(brand.legal).toBeUndefined();
    expect(brand.contact).toBeUndefined();
    for (const palette of [brand.palette.light, brand.palette.dark]) {
      for (const color of Object.values(palette)) expect(color).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(brand.lang).toBe("hu");
    expect(brand.origin).toMatch(/^https:\/\//);
  });

  it("a relatív logó-útvonalat a kanonikus originhez köti, az abszolút URL-t meghagyja", () => {
    const relative = resolveEmailBrand(
      withEmail({ logo: { src: "/email/logo.png", width: 160, height: 48 } }),
    );
    expect(relative.logo?.src).toBe(`${relative.origin}/email/logo.png`);

    const absolute = resolveEmailBrand(
      withEmail({ logo: { src: "https://cdn.example.com/logo.png", width: 160, height: 48 } }),
    );
    expect(absolute.logo?.src).toBe("https://cdn.example.com/logo.png");
  });

  it("a brand-config színei felülírják a számolt palettát", () => {
    const brand = resolveEmailBrand(
      withEmail({ colors: { light: { primary: "#123456" }, dark: { background: "#000000" } } }),
    );
    expect(brand.palette.light.primary).toBe("#123456");
    expect(brand.palette.dark.background).toBe("#000000");
  });

  // KG-17: a sablonok világos és sötét módban is olvashatók (WCAG AA, 4.5:1).
  it.each(brands.map((brand) => [brand.id, brand] as const))(
    "%s: a szöveg kontrasztja mindkét palettán legalább 4.5",
    (_id, config) => {
      const { light, dark } = resolveEmailBrand(config).palette;
      for (const palette of [light, dark]) {
        expect(contrastRatio(palette.text, palette.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(palette.mutedText, palette.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(palette.mutedText, palette.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(palette.text, palette.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(palette.primaryText, palette.primary)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
