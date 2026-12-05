import type { Brand } from "../schema";

/**
 * Gamer brand, Redesign 2.0 „Tekercs”: világos, öregített pergamen két faragott faoszlop között, rubin a
 * cselekvés, zafír a fókusz, antik arany a keret (docs/brand/redesign-scroll-terv.md). A pergamenen a „fa”
 * és „kő” felület-tokenek is világosak; a sötét fát a brand-grafikák (oszlop, tekercs) adják.
 * A tokenek és a grafikák saját értékek; védett játék-asset (logó, betűtípus, kép) nem kerül ide.
 */
export const gamer = {
  id: "gamer",
  name: "KincsGoblin",
  // A demo Worker (ADR-0009) és a Tekercs-előnézet Worker (ADR-0021) host-ja; TODO(KG): az éles domain.
  domains: [
    "gamer.localhost",
    "kincsgoblin.devdemos.workers.dev",
    "kincsgoblin-redesign-scroll.devdemos.workers.dev",
  ],
  woo: {
    baseUrlEnv: "WOO_GAMER_URL",
  },
  locale: "hu-HU",
  currency: "HUF",
  theme: {
    colors: {
      background: "oklch(0.9 0.04 85)",
      foreground: "oklch(0.24 0.035 55)",
      card: "oklch(0.93 0.035 86)",
      "card-foreground": "oklch(0.24 0.035 55)",
      popover: "oklch(0.94 0.03 86)",
      "popover-foreground": "oklch(0.24 0.035 55)",
      primary: "oklch(0.45 0.16 18)",
      "primary-foreground": "oklch(0.96 0.03 85)",
      secondary: "oklch(0.85 0.05 82)",
      "secondary-foreground": "oklch(0.24 0.035 55)",
      muted: "oklch(0.86 0.045 83)",
      "muted-foreground": "oklch(0.42 0.05 60)",
      accent: "oklch(0.84 0.05 80)",
      "accent-foreground": "oklch(0.24 0.035 55)",
      destructive: "oklch(0.5 0.19 27)",
      "destructive-foreground": "oklch(0.97 0.02 85)",
      border: "oklch(0.5 0.07 60)",
      input: "oklch(0.7 0.06 72)",
      ring: "oklch(0.5 0.17 260)",
      // Antik óarany: kereteken csillog, szövegként is AA-olvasható a pergamenen.
      gold: "oklch(0.47 0.1 72)",
      "gold-foreground": "oklch(0.96 0.03 85)",
      bronze: "oklch(0.64 0.1 75)",
      mana: "oklch(0.48 0.16 262)",
      "rarity-common": "oklch(0.45 0.015 80)",
      "rarity-rare": "oklch(0.5 0.15 255)",
      "rarity-epic": "oklch(0.47 0.19 310)",
      "rarity-legendary": "oklch(0.56 0.15 60)",
      "surface-wood": "oklch(0.86 0.05 80)",
      "surface-wood-dark": "oklch(0.82 0.055 78)",
      "surface-stone": "oklch(0.88 0.04 82)",
      glow: "oklch(0.75 0.14 70 / 0.45)",
      heading: "oklch(0.33 0.11 25)",
    },
    radius: "0.375rem",
    shadows: {
      card: "0 12px 26px -14px oklch(0.25 0.05 50 / 0.55), inset 0 1px 0 oklch(1 0 0 / 0.35)",
      glow: "0 0 22px 2px oklch(0.7 0.15 60 / 0.4)",
    },
    fonts: {
      heading: "cinzel",
      body: "alegreya",
      display: "cinzel-decorative",
    },
    colorScheme: "light",
    assets: {
      parchment: "/brands/gamer/scroll/parchment.webp",
      rollPaper: "/brands/gamer/scroll/roll-paper.webp",
      pillar: {
        cap: "/brands/gamer/scroll/pillar-cap.webp",
        shaft: "/brands/gamer/scroll/pillar-shaft.webp",
        base: "/brands/gamer/scroll/pillar-base.webp",
      },
      hero: "/brands/gamer/scroll/hero.webp",
      divider: "/brands/gamer/scroll/divider.webp",
      mark: "/brands/gamer/scroll/relic-ruby.webp",
      relics: [
        {
          src: "/brands/gamer/scroll/relic-ruby.webp",
          sparks: "/brands/gamer/scroll/relic-ruby-sparks.json",
          tone: "ruby",
        },
        {
          src: "/brands/gamer/scroll/relic-potion-mana.webp",
          sparks: "/brands/gamer/scroll/relic-potion-mana-sparks.json",
          tone: "sapphire",
        },
        {
          src: "/brands/gamer/scroll/relic-potion-health.webp",
          sparks: "/brands/gamer/scroll/relic-potion-health-sparks.json",
          tone: "ruby",
        },
        {
          src: "/brands/gamer/scroll/relic-sapphire-round.webp",
          sparks: "/brands/gamer/scroll/relic-sapphire-round-sparks.json",
          tone: "sapphire",
        },
        {
          src: "/brands/gamer/scroll/relic-d20.webp",
          sparks: "/brands/gamer/scroll/relic-d20-sparks.json",
          tone: "ruby",
        },
        {
          src: "/brands/gamer/scroll/relic-sapphire.webp",
          sparks: "/brands/gamer/scroll/relic-sapphire-sparks.json",
          tone: "sapphire",
        },
        {
          src: "/brands/gamer/scroll/relic-ruby-heart.webp",
          sparks: "/brands/gamer/scroll/relic-ruby-heart-sparks.json",
          tone: "ruby",
        },
        {
          src: "/brands/gamer/scroll/relic-potion-dual.webp",
          sparks: "/brands/gamer/scroll/relic-potion-dual-sparks.json",
          tone: "sapphire",
        },
        {
          src: "/brands/gamer/scroll/relic-gem-cluster.webp",
          sparks: "/brands/gamer/scroll/relic-gem-cluster-sparks.json",
          tone: "ruby",
        },
      ],
    },
  },
  // A tranzakciós levelek a redesign előtti színeiket tartják (a sötét paletta a témából számolódna).
  email: {
    colors: {
      light: { primary: "#eab444", primaryText: "#241104" },
      dark: {
        background: "#1d1009",
        surface: "#2f1d12",
        text: "#f4ead5",
        mutedText: "#c3b59f",
        primary: "#eab444",
        primaryText: "#241104",
        border: "#895f34",
      },
    },
  },
  texts: {
    tagline: "Kincsek kalandoroknak",
    titleTemplate: "%s | KincsGoblin",
    defaultDescription:
      "Kártyák, kockák, figurák és gamer felszerelés - válogatott zsákmány, gyors szállítással.",
    heroTitle: "Lépj be a Goblin kocsmájába",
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
