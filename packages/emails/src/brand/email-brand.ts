import {
  getBrandCanonicalOrigin,
  type Brand,
  type BrandEmail,
  type ColorTokenName,
  type EmailPalette,
  type FontKey,
} from "@kg/brand-config";

import { cssColorToHex } from "./color";

/** A layout által használt, feloldott brandadat: minden mező kitöltve vagy tudatosan hiányzik. */
export interface EmailBrand {
  id: string;
  name: string;
  /** A `<html lang>` értéke (`hu-HU` → `hu`). */
  lang: string;
  /** A webshop kanonikus originje; a fejléc logója és a lábléc ide linkel. */
  origin: string;
  logo?: { src: string; width: number; height: number };
  palette: { light: EmailPalette; dark: EmailPalette };
  fonts: { heading: string; body: string };
  legal?: NonNullable<BrandEmail["legal"]>;
  contact?: NonNullable<BrandEmail["contact"]>;
  footerNote: string;
}

/**
 * A webfont emailben megbízhatatlan, ezért a brand fontkulcsához rendszer-fallback lánc tartozik
 * (ha a fogadó gépen megvan a font, azt használja).
 */
const fontStacks: Record<FontKey, string> = {
  cinzel: "Cinzel, Georgia, 'Times New Roman', serif",
  "alegreya-sans": "'Alegreya Sans', 'Segoe UI', Helvetica, Arial, sans-serif",
  inter: "Inter, 'Segoe UI', Helvetica, Arial, sans-serif",
};

/** Semleges, világos alap: a témák többsége sötét, a világos levél viszont minden kliensben olvasható. */
const neutralLight: EmailPalette = {
  background: "#f4f1ea",
  surface: "#ffffff",
  text: "#1f1a14",
  mutedText: "#5c534a",
  primary: "#1f1a14",
  primaryText: "#ffffff",
  border: "#e2dccf",
};

const neutralDark: EmailPalette = {
  background: "#16130f",
  surface: "#221d18",
  text: "#f2ede4",
  mutedText: "#c2b8aa",
  primary: "#f2ede4",
  primaryText: "#16130f",
  border: "#4a4036",
};

function themeHex(brand: Brand, token: ColorTokenName, fallback: string): string {
  return cssColorToHex(brand.theme.colors[token]) ?? fallback;
}

/**
 * A sötét paletta a brand témájából számolódik (a webshop is sötét témájú lehet); a világos paletta
 * semleges, csak az elsődleges (gomb) szín jön a témából. A `brand.email.colors` mindkettőt felülírhatja.
 */
function resolvePalette(brand: Brand): EmailBrand["palette"] {
  const primary = themeHex(brand, "primary", neutralLight.primary);
  const primaryText = themeHex(brand, "primary-foreground", neutralLight.primaryText);

  const light: EmailPalette = { ...neutralLight, primary, primaryText };
  const dark: EmailPalette = {
    background: themeHex(brand, "background", neutralDark.background),
    surface: themeHex(brand, "card", neutralDark.surface),
    text: themeHex(brand, "card-foreground", neutralDark.text),
    mutedText: themeHex(brand, "muted-foreground", neutralDark.mutedText),
    primary,
    primaryText,
    border: themeHex(brand, "border", neutralDark.border),
  };

  return {
    light: { ...light, ...brand.email?.colors?.light },
    dark: { ...dark, ...brand.email?.colors?.dark },
  };
}

/** A brand-configból a layout bemenete; a hiányzó email-mezőket alapértékkel pótolja (KG-84). */
export function resolveEmailBrand(brand: Brand): EmailBrand {
  const origin = getBrandCanonicalOrigin(brand);
  const logo = brand.email?.logo;

  return {
    id: brand.id,
    name: brand.name,
    lang: brand.locale.split("-")[0] ?? brand.locale,
    origin,
    logo: logo && {
      ...logo,
      src: logo.src.startsWith("/") ? `${origin}${logo.src}` : logo.src,
    },
    palette: resolvePalette(brand),
    fonts: {
      heading: fontStacks[brand.theme.fonts.heading],
      body: fontStacks[brand.theme.fonts.body],
    },
    legal: brand.email?.legal,
    contact: brand.email?.contact,
    footerNote: brand.texts.footerNote,
  };
}
