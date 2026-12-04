import type { Brand } from "../schema";

/**
 * Gamer brand: sötét, kékesfekete alap meleg borostyán fényekkel, vékony keretekkel; a ritkaság a
 * keretek halvány fényében látszik.
 * A tokenek saját értékek; védett játék-asset (logó, betűtípus, kép) nem kerül ide.
 */
export const gamer = {
  id: "gamer",
  name: "KincsGoblin",
  // A demo Worker (ADR-0009) és az ideiglenes redesign-előnézet (ADR-0019) hostja; TODO(KG): az éles domain.
  domains: [
    "gamer.localhost",
    "kincsgoblin.devdemos.workers.dev",
    "kincsgoblin-redesign.devdemos.workers.dev",
  ],
  woo: {
    baseUrlEnv: "WOO_GAMER_URL",
  },
  locale: "hu-HU",
  currency: "HUF",
  theme: {
    colors: {
      background: "oklch(0.19 0.01 255)",
      foreground: "oklch(0.92 0.025 85)",
      card: "oklch(0.225 0.012 255)",
      "card-foreground": "oklch(0.92 0.025 85)",
      popover: "oklch(0.23 0.012 255)",
      "popover-foreground": "oklch(0.92 0.025 85)",
      // Antik sárgaréz fő gomb sötét szöveggel: a lámpafényekhez illik, de tompább a legendás borostyánnál.
      primary: "oklch(0.76 0.105 80)",
      "primary-foreground": "oklch(0.2 0.03 70)",
      secondary: "oklch(0.28 0.012 255)",
      "secondary-foreground": "oklch(0.92 0.025 85)",
      muted: "oklch(0.26 0.01 255)",
      "muted-foreground": "oklch(0.8 0.02 80)",
      accent: "oklch(0.3 0.025 60)",
      "accent-foreground": "oklch(0.95 0.025 85)",
      destructive: "oklch(0.68 0.19 27)",
      "destructive-foreground": "oklch(0.98 0.01 85)",
      border: "oklch(0.36 0.012 255)",
      input: "oklch(0.31 0.012 255)",
      ring: "oklch(0.78 0.13 70)",
      gold: "oklch(0.78 0.12 72)",
      "gold-foreground": "oklch(0.18 0.02 60)",
      bronze: "oklch(0.5 0.07 60)",
      mana: "oklch(0.68 0.15 245)",
      "rarity-common": "oklch(0.88 0.01 90)",
      "rarity-rare": "oklch(0.7 0.15 250)",
      "rarity-epic": "oklch(0.68 0.2 310)",
      "rarity-legendary": "oklch(0.8 0.16 65)",
      "surface-wood": "oklch(0.225 0.012 255)",
      "surface-wood-dark": "oklch(0.16 0.01 255)",
      "surface-stone": "oklch(0.24 0.012 255)",
      glow: "oklch(0.78 0.13 68 / 0.45)",
    },
    radius: "0.5rem",
    shadows: {
      card: "0 14px 32px -18px oklch(0 0 0 / 0.85), inset 0 1px 0 oklch(1 0 0 / 0.04)",
      glow: "0 0 18px oklch(0.78 0.13 68 / 0.35)",
    },
    fonts: {
      heading: "oswald",
      body: "alegreya-sans",
    },
  },
  texts: {
    tagline: "Kincsek kalandoroknak",
    titleTemplate: "%s | KincsGoblin",
    defaultDescription:
      "Kártyák, kockák, figurák és gamer felszerelés - válogatott zsákmány, gyors szállítással.",
    heroTitle: "Lépj be a Goblin kocsmájába",
    heroTitleAccent: "Goblin kocsmájába",
    heroSubtitle:
      "Kártyák, kockák, figurák és gamer felszerelés - válogatott zsákmány, gyors szállítással.",
    heroCta: "Irány a zsákmány",
    footerNote: "A KincsGoblin független webshop, nem áll kapcsolatban egyetlen játékkiadóval sem.",
  },
  payments: ["stripe", "barion", "simplepay"],
  stripePublishableKeyEnv: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_GAMER",
  merchandising: {
    // HUF, minor unit = Ft.
    rarityThresholds: { rare: 20000, epic: 35000, legendary: 50000 },
    freeShippingThresholdMinor: 25000,
  },
  search: {
    index: "products_gamer",
  },
} satisfies Brand;
