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
  /** Az elállási tájékoztató abszolút URL-je (rendelés-visszaigazolás); hiányában a link kimarad. */
  withdrawalInfoUrl?: string;
  /** A várható szállítási idő szövege (rendelés-visszaigazolás); hiányában a sor kimarad. */
  deliveryEstimate?: string;
  footerNote: string;
}

/**
 * A webfont emailben megbízhatatlan, ezért a brand fontkulcsához rendszer-fallback lánc tartozik
 * (ha a fogadó gépen megvan a font, azt használja).
 */
const fontStacks: Record<FontKey, string> = {
  cinzel: "Cinzel, Georgia, 'Times New Roman', serif",
  "cinzel-decorative": "'Cinzel Decorative', Cinzel, Georgia, 'Times New Roman', serif",
  alegreya: "Alegreya, Georgia, 'Times New Roman', serif",
  "alegreya-sans": "'Alegreya Sans', 'Segoe UI', Helvetica, Arial, sans-serif",
  inter: "Inter, 'Segoe UI', Helvetica, Arial, sans-serif",
};

/** Semleges, világos alap: a témák többsége sötét, a világos levél viszont minden kliensben olvasható. */
const neutralLight: Omit<EmailPalette, "primary" | "primaryText"> = {
  background: "#f4f1ea",
  surface: "#ffffff",
  text: "#1f1a14",
  mutedText: "#5c534a",
  border: "#e2dccf",
};

/** Nem konvertálható tokenre hibát dob (lásd `cssColorToHex`); a brandek kontraszttesztje ezt megfogja. */
function themeHex(brand: Brand, token: ColorTokenName): string {
  return cssColorToHex(brand.theme.colors[token]);
}

/**
 * A sötét paletta a brand témájából számolódik (a webshop is sötét témájú lehet); a világos paletta
 * semleges, csak az elsődleges (gomb) szín jön a témából. A `brand.email.colors` mindkettőt felülírhatja.
 */
function resolvePalette(brand: Brand): EmailBrand["palette"] {
  const primary = themeHex(brand, "primary");
  const primaryText = themeHex(brand, "primary-foreground");

  const light: EmailPalette = { ...neutralLight, primary, primaryText };
  const dark: EmailPalette = {
    background: themeHex(brand, "background"),
    surface: themeHex(brand, "card"),
    text: themeHex(brand, "card-foreground"),
    mutedText: themeHex(brand, "muted-foreground"),
    primary,
    primaryText,
    border: themeHex(brand, "border"),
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
  const withdrawalInfoUrl = brand.email?.withdrawalInfoUrl;
  const absolute = (src: string) => (src.startsWith("/") ? `${origin}${src}` : src);

  return {
    id: brand.id,
    name: brand.name,
    lang: brand.locale.split("-")[0] ?? brand.locale,
    origin,
    logo: logo && {
      ...logo,
      src: absolute(logo.src),
    },
    palette: resolvePalette(brand),
    fonts: {
      heading: fontStacks[brand.theme.fonts.heading],
      body: fontStacks[brand.theme.fonts.body],
    },
    legal: brand.email?.legal,
    contact: brand.email?.contact,
    withdrawalInfoUrl: withdrawalInfoUrl && absolute(withdrawalInfoUrl),
    deliveryEstimate: brand.email?.deliveryEstimate,
    footerNote: brand.texts.footerNote,
  };
}
