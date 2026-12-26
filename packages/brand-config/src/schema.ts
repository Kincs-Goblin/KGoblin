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
  "heading",
] as const;

export type ColorTokenName = (typeof colorTokenNames)[number];

const colorTokens = z.object(
  Object.fromEntries(colorTokenNames.map((name) => [name, cssValue])) as Record<
    ColorTokenName,
    typeof cssValue
  >,
);

/** A fontokat az app tölti be (`next/font`); a brand csak a kulcsot választja. */
export const fontKeys = [
  "cinzel",
  "cinzel-decorative",
  "alegreya",
  "alegreya-sans",
  "inter",
] as const;
export type FontKey = (typeof fontKeys)[number];

/**
 * A brand saját díszítő grafikái (Kittl-ben készült, a repóban tárolt fájlok, ADR-0020). Csak a
 * `public/brands/<brand>/` alatti képfájl engedett, hogy a config ne hivatkozhasson külső hostra.
 */
const assetPath = z
  .string()
  .regex(
    /^\/brands\/[a-z0-9-]+\/[a-z0-9/_-]+\.(webp|avif|png|svg)$/,
    "Csak /brands/<brand>/… alatti webp, avif, png vagy svg",
  );

/** Díszítő animáció adatfájlja (pl. a lebegő tárgyak szikrapontjai), ugyanazzal a helyszabállyal. */
const assetDataPath = z
  .string()
  .regex(/^\/brands\/[a-z0-9-]+\/[a-z0-9/_-]+\.json$/, "Csak /brands/<brand>/… alatti json");

export const themeAssetsSchema = z.object({
  /** Függőlegesen ismétlődő pergamen-háttér. */
  parchment: assetPath,
  /** Vízszintesen ismétlődő tekercs-henger (fejléc, lábléc). */
  rollPaper: assetPath,
  /** A két oldalsó oszlop: fejezet, ismétlődő törzs, talp. */
  pillar: z.object({ cap: assetPath, shaft: assetPath, base: assetPath }),
  hero: assetPath,
  divider: assetPath,
  /** Kis jel a márkanév mellett (fejléc, lábléc); hiányában a tokenekből rajzolt címer. */
  mark: assetPath.optional(),
  /**
   * Lebegő díszítő tárgyak: statikus alapkép, fölötte opcionális szikra-réteg. A `sparks` a szikrapontok
   * adatfájlja (JSON); a kliens HTML-elemekként, kompozitált CSS-animációval rajzolja ki őket, mert egy
   * képként betöltött SVG belső animációja minden képkockán a fő szálon festene. A `tone` a kattintáskori
   * szikrák színe.
   */
  relics: z
    .array(
      z.object({
        src: assetPath,
        sparks: assetDataPath.optional(),
        tone: z.enum(["ruby", "sapphire"]),
      }),
    )
    .max(16),
});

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
    /** Opcionális díszítő cím-font (hero, logó); hiányában a `heading`. */
    display: z.enum(fontKeys).optional(),
  }),
  /** A böngésző űrlapelemeinek és görgetősávjának színsémája; alapból sötét. */
  colorScheme: z.enum(["light", "dark"]).default("dark"),
  /** Opcionális: brand-grafikák. Hiányában a felület tisztán tokenekből épül (a régi viselkedés). */
  assets: themeAssetsSchema.optional(),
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
export const emailSchema = z
  .object({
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
    /**
     * Az elállási tájékoztató oldala (rendelés-visszaigazolás, KG-86): abszolút `https://` URL vagy a kanonikus
     * originhez képesti `/útvonal`. Feladóval (`sender`) kötelező (lent); feladó nélkül a brand nem küld emailt.
     */
    withdrawalInfoUrl: z
      .string()
      .regex(/^(https:\/\/|\/)[^\s"'<>]+$/, "https:// URL vagy / kezdetű útvonal")
      .optional(),
    /** A várható szállítási idő a rendelés-visszaigazolásban (pl. „2-5 munkanap”); hiányában a sor kimarad. */
    deliveryEstimate: z
      .string()
      .regex(/^[^\r\n]{1,80}$/)
      .optional(),
    /** Ügyfélszolgálati elérhetőség a láblécben. */
    contact: z
      .object({
        email: z.email().optional(),
        phone: z.string().min(1).optional(),
      })
      .optional(),
    /**
     * Küldés Resenddel (`apps/jobs` `send-email`, KG-85). Hiányában a brand nem küld emailt (fail-closed). A feladó
     * domainje a Resendben hitelesített (SPF, DKIM, DMARC: `docs/process/email-dns.md`); a kulcs értéke csak a
     * Trigger.dev env-ben él.
     */
    sender: z
      .object({
        /**
         * A `From` megjelenő neve, idézőjel nélkül kerül a `Név <cím>` alakba, ezért pozitív lista: betű, szám,
         * szóköz és `.'’&+-`, betűvel vagy számmal kezdve, legfeljebb 64 karakter. Így címhatároló (`<`, `>`, `"`,
         * `,`, `;`, `@`, `:`), zárójel, vezérlőkarakter és sortörés nem kerülhet a fejlécbe.
         */
        name: z
          .string()
          .regex(
            /^[\p{L}\p{N}][\p{L}\p{N} .'’&+-]{0,63}$/u,
            "A feladó neve csak betűt, számot, szóközt és .'’&+- jelet tartalmazhat (legfeljebb 64 karakter)",
          ),
        /** A feladó cím; két brand nem használhatja ugyanazt (`validateBrands`). */
        address: z.email(),
        /** Ide mennek a vásárló válaszai (ügyfélszolgálat), nem a feladó címére. */
        replyTo: z.email(),
        /**
         * A Resend API-kulcs env-változójának neve (pl. `RESEND_GAMER_API_KEY`), nem az értéke. Brandenként egyedi
         * (`validateBrands`), hogy egy brand kulcsa ne küldhessen a másik nevében.
         */
        apiKeyEnv: z.string().regex(/^RESEND_[A-Z0-9_]+_API_KEY$/),
      })
      .optional(),
  })
  /**
   * Fail-closed jogi tartalom (KG-86): feladóval rendelkező brand rendelés-visszaigazolása nem mehet ki az elállási
   * tájékoztató linkje nélkül, ezért `sender` mellett a `withdrawalInfoUrl` kötelező.
   */
  .superRefine((email, ctx) => {
    if (email.sender && !email.withdrawalInfoUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["withdrawalInfoUrl"],
        message: "Email-feladó mellett az elállási tájékoztató (withdrawalInfoUrl) kötelező",
      });
    }
  });

/**
 * Árazási szabályok (`apps/jobs` `domain/pricing`, KG-69). Minden összeg minor unitban (HUF: Ft), minden arány
 * bázispontban (10000 = 100%), egészként; float nincs. A frontend ebből nem számol árat.
 */
const minorAmount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const marginBasisPoints = z.number().int().min(0).max(100_000);
const vatBasisPoints = z.number().int().min(0).max(10_000);
const categorySlug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

/** Árrés a nettó beszerzési áron: `max(százalék + fix, minimum árrés)`. */
const marginRuleFields = {
  /** Százalékos árrés bázispontban (3000 = 30%). */
  percentBasisPoints: marginBasisPoints,
  /** Fix árrés minor unitban, a százalékos részhez adva. */
  fixedMinor: minorAmount.optional(),
  /** Minimum árrés minor unitban (nettó). */
  minMarginMinor: minorAmount.optional(),
};

/**
 * Kerekítési sáv: a nem kerekített ár a legkisebb nála nem kisebb, `step` szerint `ending`-re végződő árra
 * kerekedik felfelé (pl. `step: 1000, ending: 990` → 41 990). Az első olyan sáv érvényes, amelynek
 * `belowMinor` értéke nagyobb az árnál; az utolsó sávnak nincs felső határa.
 */
const roundingTierSchema = z
  .object({
    belowMinor: z.number().int().positive().optional(),
    step: z.number().int().positive(),
    ending: z.number().int().nonnegative(),
  })
  .refine((tier) => tier.ending < tier.step, "A kerekítési végződés kisebb a lépésköznél");

/** Az `apps/jobs` `domain/pricing` `roundUpToEnding` tükre (a brand-config nem importálhat a jobsból). */
function roundUpToEnding(amount: number, step: number, ending: number): number {
  return amount + ((ending - (amount % step) + step) % step);
}

/**
 * A sávot a nem kerekített ár választja, a kerekítés felfelé visz, ezért sávhatáron az ár visszaugorhat (olcsóbb
 * beszerzés, drágább eladási ár). Sávon belül a kerekítés monoton, így elég a szomszédos határokat összevetni.
 */
function isMonotonicRounding(tiers: readonly z.infer<typeof roundingTierSchema>[]): boolean {
  return tiers.every((tier, index) => {
    const next = tiers[index + 1];
    if (!next || tier.belowMinor === undefined) return true;
    const limit = tier.belowMinor;
    return (
      roundUpToEnding(limit - 1, tier.step, tier.ending) <=
      roundUpToEnding(limit, next.step, next.ending)
    );
  });
}

export const pricingSchema = z
  .object({
    /** A beszállítói ár tartalmazza-e az ÁFA-t (alapértelmezés: nem, nettó). */
    supplierPricesIncludeVat: z.boolean().optional(),
    /** A Woo-ba bruttó (ÁFA-val együtt) kerül-e az ár (alapértelmezés: igen, magyar B2C). */
    wooPricesIncludeVat: z.boolean().optional(),
    /** Alapértelmezett ÁFA-kulcs bázispontban (alapértelmezés: 2700 = 27%). */
    vatRateBasisPoints: vatBasisPoints.optional(),
    defaultRule: z.object(marginRuleFields),
    /**
     * Kategória-szabályok a Woo-kategória slugja szerint. Több egyező kategóriánál a lista sorrendje dönt (az
     * első nyer). A szabály csak a megadott mezőket írja felül, a többi az alapszabályból jön.
     */
    categoryRules: z
      .array(
        z.object({
          categories: z.array(categorySlug).min(1),
          percentBasisPoints: marginRuleFields.percentBasisPoints.optional(),
          fixedMinor: marginRuleFields.fixedMinor,
          minMarginMinor: marginRuleFields.minMarginMinor,
          /** Eltérő ÁFA-kulcs a kategóriára (pl. könyv: 500 = 5%). */
          vatRateBasisPoints: vatBasisPoints.optional(),
        }),
      )
      .optional(),
    /** Kerekítési sávok (alapértelmezés: egy sáv, 990-re végződő ár). */
    rounding: z
      .array(roundingTierSchema)
      .min(1)
      .refine(
        (tiers) =>
          tiers.every((tier, index) =>
            index === tiers.length - 1
              ? tier.belowMinor === undefined
              : tier.belowMinor !== undefined &&
                (index === 0 || tier.belowMinor > tiers[index - 1]!.belowMinor!),
          ),
        "A kerekítési sávok felső határa növekvő, és csak az utolsó sáv határ nélküli",
      )
      .refine(
        isMonotonicRounding,
        "A kerekítési sávok határán a kerekített ár nem csökkenhet (drágább beszerzés nem lehet olcsóbb)",
      )
      .optional(),
  })
  .refine((pricing) => {
    const slugs = (pricing.categoryRules ?? []).flatMap((rule) => rule.categories);
    return new Set(slugs).size === slugs.length;
  }, "Egy kategória csak egy árazási szabályban szerepelhet");

/** A `pricing` blokk hiányzó, opcionális mezőinek alapértékei (HUF, magyar B2C). */
export const pricingDefaults: Required<Omit<BrandPricing, "defaultRule" | "categoryRules">> = {
  supplierPricesIncludeVat: false,
  wooPricesIncludeVat: true,
  vatRateBasisPoints: 2700,
  rounding: [{ step: 1000, ending: 990 }],
};

/** Mi történjen a nem elérhető termékkel: „nincs készleten” vagy piszkozat. Törlés soha nincs. */
const unavailableActionSchema = z.enum(["outofstock", "draft"]);

/**
 * Beszállítói feed-szinkron (`apps/jobs` `supplier-feed-sync`, KG-70), beszállítónként. A szinkron a termékeket
 * a Woo meta mezőiben tárolt beszállító + beszállítói SKU (mellette EAN) alapján köti össze a feeddel.
 */
export const supplierSyncSchema = z.object({
  suppliers: z
    .array(
      z.object({
        /**
         * A beszállítói adapter neve (`apps/jobs` `SUPPLIER_ADAPTER`, pl. `fake`). A szinkron csak akkor fut, ha
         * a környezet `SUPPLIER_ADAPTER` értéke is ezt választja, így a demóra szánt fake nem írhat az éles Woo-ba.
         */
        id: z.string().regex(/^[a-z][a-z0-9-]*$/),
        /** Beszállítói kategória → Woo-kategória slug. Leképezés nélküli kategóriánál a termék piszkozatként jön létre. */
        categoryMap: z.record(z.string().min(1), categorySlug).optional(),
        /** Beszállítói attribútum neve → Woo termékattribútum neve. Csak a felsorolt attribútumok kerülnek át. */
        attributeMap: z.record(z.string().min(1), z.string().min(1)).optional(),
        /** Az új termék állapota (alapértelmezés: piszkozat, így élesítés előtt átnézhető). */
        newProductStatus: z.enum(["draft", "publish"]).optional(),
        /** 0 készletű termék (alapértelmezés: „nincs készleten”). */
        onZeroStock: unavailableActionSchema.optional(),
        /** A feedből eltűnt termék (alapértelmezés: „nincs készleten”). */
        onMissing: unavailableActionSchema.optional(),
      }),
    )
    .min(1)
    .refine(
      (suppliers) => new Set(suppliers.map((supplier) => supplier.id)).size === suppliers.length,
      "Egy beszállító csak egyszer szerepelhet",
    ),
  /**
   * A Woo-ban tárolt ár tizedesjegyei. HUF-nál elhagyható (0, egész Ft, mint a minor unit); más pénznemnél kötelező,
   * hiányában a szinkron nem indul (fail-closed).
   */
  wooPriceDecimals: z.number().int().min(0).max(4).optional(),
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
  /** Opcionális publikus Stripe publishable key env-változó neve (`NEXT_PUBLIC_*`). */
  stripePublishableKeyEnv: z
    .string()
    .regex(/^NEXT_PUBLIC_[A-Z0-9_]+$/)
    .optional(),
  /** Brand-specifikus engedélyezett fizetési redirect hostok (a brand domainjein és gatewayeken felül). */
  paymentRedirectHosts: z.array(z.string().min(1)).optional(),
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
  /**
   * Billingo API v3 számlázás (ADR-0015). Opcionális: amíg egy brandnek nincs beállítva, az `issue-invoice`
   * task nem állít ki számlát (fail-closed). A kulcs értéke csak a Trigger.dev env-ben él.
   */
  billingo: z
    .object({
      /** Az API-kulcs env-változójának neve (pl. `BILLINGO_GAMER_API_KEY`), nem az értéke. */
      apiKeyEnv: z.string().regex(/^BILLINGO_[A-Z0-9_]+_API_KEY$/),
      /** A Billingo számlatömb (`document-blocks`) azonosítója; nem titok. */
      blockId: z.number().int().positive(),
    })
    .optional(),
  /**
   * Opcionális árazási config a háttérjobokhoz. Hiányában a brandre nem számolunk eladási árat (fail-closed:
   * a feed-szinkron nem ír árat a Woo-ba).
   */
  pricing: pricingSchema.optional(),
  /**
   * Opcionális beszállítói feed-szinkron. Hiányában a brandre nem fut szinkron (biztonságos kikapcsolt állapot);
   * a szinkronhoz `pricing` blokk is kell, különben a futás árszámítás nélkül megáll (fail-closed).
   */
  supplierSync: supplierSyncSchema.optional(),
});

export type BrandTheme = z.infer<typeof themeSchema>;
export type BrandThemeAssets = z.infer<typeof themeAssetsSchema>;
export type BrandEmail = z.infer<typeof emailSchema>;
export type EmailPalette = z.infer<typeof emailPaletteSchema>;
export type BrandPricing = z.infer<typeof pricingSchema>;
export type BrandSupplierSync = z.infer<typeof supplierSyncSchema>;
export type Brand = z.infer<typeof brandSchema>;
