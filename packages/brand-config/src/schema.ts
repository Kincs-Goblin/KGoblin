import { z } from "zod";

/**
 * A témaértékek CSS-változóként kerülnek a lapra, ezért csak szűk, biztonságos karakterkészletet
 * engedünk (nincs `;`, `{`, `}`, `<`), hogy egy hibás config ne törhesse meg a stíluslapot.
 */
const cssValue = z
  .string()
  .min(1)
  .regex(/^[a-zA-Z0-9\s.,%()#/+\-"']+$/, "Nem biztonságos CSS-érték");

/**
 * shadcn/ui kompatibilis színtokenek, plusz az 1. (gamer) brand ritkaság/felület tokenjei.
 * A téma-séma általánosítása a 2. brand érkezésekor (6. mérföldkő) történik.
 */
export const colorTokenNames = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "border",
  "input",
  "ring",
  "gold",
  "gold-foreground",
  "bronze",
  "mana",
  "rarity-common",
  "rarity-rare",
  "rarity-epic",
  "rarity-legendary",
  "surface-wood",
  "surface-wood-dark",
  "surface-stone",
  "glow",
] as const;

export type ColorTokenName = (typeof colorTokenNames)[number];

const colorTokens = z.object(
  Object.fromEntries(colorTokenNames.map((name) => [name, cssValue])) as Record<
    ColorTokenName,
    typeof cssValue
  >,
);

/** A fontokat az app tölti be (`next/font`); a brand csak a kulcsot választja. */
export const fontKeys = ["cinzel", "alegreya-sans", "inter"] as const;
export type FontKey = (typeof fontKeys)[number];

export const themeSchema = z.object({
  colors: colorTokens,
  radius: cssValue,
  shadows: z.object({
    card: cssValue,
    glow: cssValue,
  }),
  fonts: z.object({
    heading: z.enum(fontKeys),
    body: z.enum(fontKeys),
  }),
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Emailben csak #rrggbb szín használható");

/** Email-paletta; a levelezőkliensek nem ismerik az `oklch()`-t, ezért itt hex az érték. */
export const emailPaletteSchema = z.object({
  background: hexColor,
  surface: hexColor,
  text: hexColor,
  mutedText: hexColor,
  primary: hexColor,
  primaryText: hexColor,
  border: hexColor,
});

/**
 * Tranzakciós emailek brandadatai (KG-84). Minden mező opcionális: ami hiányzik, azt a `@kg/emails`
 * alapértékkel pótolja (paletta a témából, logó helyett szöveges név), a jogi adatot pedig kihagyja.
 */
export const emailSchema = z.object({
  /** Abszolút `https://` URL vagy a kanonikus originhez képesti `/útvonal`; PNG ajánlott (SVG-t sok kliens nem mutat). */
  logo: z
    .object({
      src: z.string().regex(/^(https:\/\/|\/)[^\s"'<>]+$/, "https:// URL vagy / kezdetű útvonal"),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
  /** Felülírás a témából számolt palettára, sémánként. */
  colors: z
    .object({
      light: emailPaletteSchema.partial().optional(),
      dark: emailPaletteSchema.partial().optional(),
    })
    .optional(),
  /** A lábléc jogi adatai (üzemeltető cég). */
  legal: z
    .object({
      companyName: z.string().min(1),
      address: z.string().min(1).optional(),
      taxNumber: z.string().min(1).optional(),
      registrationNumber: z.string().min(1).optional(),
    })
    .optional(),
  /** Ügyfélszolgálati elérhetőség a láblécben. */
  contact: z
    .object({
      email: z.email().optional(),
      phone: z.string().min(1).optional(),
    })
    .optional(),
});

export const brandSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1),
  domains: z.array(z.string().min(1)).min(1),
  /** Opcionális elsődleges kanonikus domain (több éles domain esetén). */
  canonicalDomain: z.string().min(1).optional(),
  woo: z.object({
    /** Az env-változó neve, nem az értéke. */
    baseUrlEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  }),
  locale: z.string().min(2),
  currency: z.string().length(3),
  theme: themeSchema,
  texts: z.object({
    tagline: z.string().min(1),
    titleTemplate: z.string().min(1),
    defaultDescription: z.string().min(1),
    heroTitle: z.string().min(1),
    heroSubtitle: z.string().min(1),
    heroCta: z.string().min(1),
    footerNote: z.string().min(1),
  }),
  email: emailSchema.optional(),
  payments: z.array(z.enum(["stripe", "barion", "simplepay"])),
  /**
   * Megjelenítési szabályok. A ritkaság elsősorban Woo-tagből jön (`ritkasag-<szint>`); ha nincs ilyen tag,
   * a normál ár (minor unit) sávjai döntenek. Csak megjelenítés, nem árszámítás.
   */
  merchandising: z.object({
    rarityThresholds: z
      .object({
        rare: z.number().int().positive(),
        epic: z.number().int().positive(),
        legendary: z.number().int().positive(),
      })
      .refine(
        (t) => t.rare < t.epic && t.epic < t.legendary,
        "A ritkasági sávok növekvő sorrendűek",
      ),
    /** Opcionális belföldi ingyenes szállítási küszöb minor unitban (a Woo szállítási zónájával összhangban). */
    freeShippingThresholdMinor: z.number().int().positive().optional(),
  }),
  search: z.object({
    index: z.string().min(1),
  }),
});

export type BrandTheme = z.infer<typeof themeSchema>;
export type BrandEmail = z.infer<typeof emailSchema>;
export type EmailPalette = z.infer<typeof emailPaletteSchema>;
export type Brand = z.infer<typeof brandSchema>;
