import { brands, type BrandPricing } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { isAppError } from "../errors";
import {
  calculateMargin,
  calculatePrice,
  formatMinorForWoo,
  getBrandPricingConfig,
  grossToNet,
  netToGross,
  resolvePricingConfig,
  roundPrice,
  roundUpToEnding,
  selectRoundingTier,
  toWooPriceFields,
  type PricingConfig,
} from "./index";
import { mulDiv } from "./integer";

const huConfig = resolvePricingConfig({
  defaultRule: { percentBasisPoints: 3000, minMarginMinor: 1000 },
  categoryRules: [
    { categories: ["kartya", "tcg"], percentBasisPoints: 1500 },
    { categories: ["konyv"], vatRateBasisPoints: 500 },
  ],
});

function expectAppError(fn: () => unknown, code: string) {
  try {
    fn();
    expect.unreachable("Hibát kellett volna dobnia");
  } catch (error) {
    expect(isAppError(error)).toBe(true);
    if (isAppError(error)) expect(error.code).toBe(code);
  }
}

/**
 * A kg-headless `Omnibus::parse_price_to_int` TS-tükre (csak a teszthez), hogy a Woo-ba írt string
 * visszaolvasását ellenőrizzük.
 */
function parsePriceToIntLikePhp(raw: string, decimals: number): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw.trim().replace(",", "."));
  if (!match) return null;
  const whole = match[1]!;
  const frac = match[2] ?? "";
  let value: number;
  if (decimals <= 0) {
    value = Number(whole) + (frac[0] !== undefined && frac[0] >= "5" ? 1 : 0);
  } else {
    value =
      Number(whole + frac.padEnd(decimals, "0").slice(0, decimals)) +
      (frac[decimals] !== undefined && frac[decimals] >= "5" ? 1 : 0);
  }
  return value > 0 ? value : null;
}

describe("pricing: egész aritmetika", () => {
  it.each([
    // amount, numerator, denominator, rounding, várt
    [10_000, 2700, 10_000, "half-up", 2700],
    [12_870, 2700, 10_000, "half-up", 3475], // 3474.9
    [5, 1, 2, "half-up", 3], // 2.5 → 3
    [33_333, 3000, 10_000, "ceil", 10_000], // 9999.9
    [10_000, 3000, 10_000, "ceil", 3000],
    [16_990, 10_000, 12_700, "half-up", 13_378], // 13377.95
  ] as const)("mulDiv(%i, %i, %i, %s) = %i", (amount, num, den, rounding, expected) => {
    expect(mulDiv(amount, num, den, rounding)).toBe(expected);
  });

  it("nettó ↔ bruttó 27%-kal", () => {
    expect(netToGross(13_000, 2700)).toBe(16_510);
    expect(grossToNet(12_700, 2700)).toBe(10_000);
    expect(grossToNet(2990, 2700)).toBe(2354);
  });
});

describe("pricing: kerekítés", () => {
  it.each([
    [41_000, 1000, 990, 41_990],
    [41_990, 1000, 990, 41_990],
    [41_991, 1000, 990, 42_990],
    [500, 1000, 990, 990],
    [0, 1000, 990, 990],
    [1234, 10, 0, 1240],
    [1240, 10, 0, 1240],
    [1, 1, 0, 1],
    [9999, 100, 90, 10_090],
  ])("roundUpToEnding(%i, step %i, ending %i) = %i", (amount, step, ending, expected) => {
    expect(roundUpToEnding(amount, step, ending)).toBe(expected);
  });

  const tiers = [
    { belowMinor: 10_000, step: 100, ending: 90 },
    { step: 1000, ending: 990 },
  ];

  it.each([
    [1651, 1690],
    [9999, 10_090],
    [10_000, 10_990],
    [11_557, 11_990],
  ])("sávos kerekítés: %i → %i", (amount, expected) => {
    expect(roundPrice(amount, tiers)).toBe(expected);
  });

  it("sémán kívüli, határ nélküli sáv nélküli config: PRICING.CONFIG_MISSING", () => {
    expectAppError(
      () => selectRoundingTier(20_000, [{ belowMinor: 10_000, step: 100, ending: 90 }]),
      "PRICING.CONFIG_MISSING",
    );
  });
});

describe("pricing: config", () => {
  it("a hiányzó mezőket alapértékkel tölti ki (27% ÁFA, nettó beszerzés, bruttó Woo, 990-es végződés)", () => {
    const config = resolvePricingConfig({ defaultRule: { percentBasisPoints: 2500 } });
    expect(config).toEqual({
      supplierPricesIncludeVat: false,
      wooPricesIncludeVat: true,
      vatRateBasisPoints: 2700,
      defaultRule: { percentBasisPoints: 2500, fixedMinor: 0, minMarginMinor: 0 },
      categoryRules: [],
      rounding: [{ step: 1000, ending: 990 }],
    });
  });

  it("a kategória-szabály csak a megadott mezőket írja felül", () => {
    expect(huConfig.categoryRules).toEqual([
      {
        categories: ["kartya", "tcg"],
        margin: { percentBasisPoints: 1500, fixedMinor: 0, minMarginMinor: 1000 },
        vatRateBasisPoints: 2700,
      },
      {
        categories: ["konyv"],
        margin: { percentBasisPoints: 3000, fixedMinor: 0, minMarginMinor: 1000 },
        vatRateBasisPoints: 500,
      },
    ]);
  });

  it.each([
    ["nem egész százalék", { defaultRule: { percentBasisPoints: 30.5 } }],
    ["negatív minimum árrés", { defaultRule: { percentBasisPoints: 3000, minMarginMinor: -1 } }],
    [
      "végződés ≥ lépésköz",
      { defaultRule: { percentBasisPoints: 3000 }, rounding: [{ step: 100, ending: 100 }] },
    ],
    [
      "utolsó sávnak van határa",
      {
        defaultRule: { percentBasisPoints: 3000 },
        rounding: [{ belowMinor: 10_000, step: 100, ending: 90 }],
      },
    ],
    [
      "nem növekvő sávhatárok",
      {
        defaultRule: { percentBasisPoints: 3000 },
        rounding: [
          { belowMinor: 10_000, step: 100, ending: 90 },
          { belowMinor: 5000, step: 10, ending: 0 },
          { step: 1000, ending: 990 },
        ],
      },
    ],
    [
      "egy kategória két szabályban",
      {
        defaultRule: { percentBasisPoints: 3000 },
        categoryRules: [
          { categories: ["kartya"], percentBasisPoints: 1000 },
          { categories: ["kartya"], percentBasisPoints: 2000 },
        ],
      },
    ],
    ["ÁFA 100% felett", { defaultRule: { percentBasisPoints: 3000 }, vatRateBasisPoints: 10_001 }],
  ])("érvénytelen config (%s): PRICING.CONFIG_MISSING", (_label, raw) => {
    expectAppError(() => resolvePricingConfig(raw as BrandPricing), "PRICING.CONFIG_MISSING");
  });

  it("pricing blokk nélküli brandre nincs árszámítás (fail-closed)", () => {
    const gamer = brands.find((brand) => brand.id === "gamer")!;
    expect(gamer.pricing).toBeUndefined();
    expectAppError(() => getBrandPricingConfig(gamer), "PRICING.CONFIG_MISSING");
  });

  it("pricing blokkal rendelkező brand configja feloldható", () => {
    const gamer = brands.find((brand) => brand.id === "gamer")!;
    const config = getBrandPricingConfig({
      ...gamer,
      pricing: { defaultRule: { percentBasisPoints: 3000 } },
    });
    expect(config.defaultRule.percentBasisPoints).toBe(3000);
  });
});

describe("pricing: calculatePrice (táblázatos)", () => {
  const netWooConfig = resolvePricingConfig({
    wooPricesIncludeVat: false,
    defaultRule: { percentBasisPoints: 3000 },
    rounding: [{ step: 100, ending: 0 }],
  });
  const grossSupplierConfig = resolvePricingConfig({
    supplierPricesIncludeVat: true,
    defaultRule: { percentBasisPoints: 3000, minMarginMinor: 1000 },
  });
  const fixedConfig = resolvePricingConfig({
    defaultRule: { percentBasisPoints: 1000, fixedMinor: 500 },
  });

  it.each<[string, PricingConfig, number, string[], Record<string, number | string | null>]>([
    [
      "30% árrés, bruttó 990-re",
      huConfig,
      10_000,
      [],
      {
        priceMinor: 16_990,
        netMinor: 13_378,
        vatMinor: 3612,
        grossMinor: 16_990,
        costNetMinor: 10_000,
        marginMinor: 3378,
        matchedCategory: null,
      },
    ],
    [
      "minimum árrés érvényesül",
      huConfig,
      1000,
      [],
      { priceMinor: 2990, netMinor: 2354, marginMinor: 1354, matchedCategory: null },
    ],
    [
      "százalék felfelé kerekítve (9999.9 → 10000)",
      huConfig,
      33_333,
      [],
      { priceMinor: 55_990, netMinor: 44_087, marginMinor: 10_754 },
    ],
    [
      "kategória-szabály (első egyező a config sorrendjében)",
      huConfig,
      10_000,
      ["egyeb", "tcg", "konyv"],
      { priceMinor: 14_990, matchedCategory: "tcg", vatRateBasisPoints: 2700 },
    ],
    [
      "kategória-ÁFA (5%)",
      huConfig,
      10_000,
      ["konyv"],
      { priceMinor: 13_990, netMinor: 13_324, vatMinor: 666, vatRateBasisPoints: 500 },
    ],
    [
      "bruttó beszállítói ár nettósítva",
      grossSupplierConfig,
      12_700,
      [],
      { priceMinor: 16_990, costNetMinor: 10_000 },
    ],
    [
      "nettó Woo-ár, 100-ra kerekítve",
      netWooConfig,
      10_001,
      [],
      { priceMinor: 13_100, netMinor: 13_100, vatMinor: 3537, grossMinor: 16_637 },
    ],
    ["százalék + fix árrés", fixedConfig, 10_000, [], { priceMinor: 14_990, costNetMinor: 10_000 }],
  ])("%s", (_label, config, costMinor, categorySlugs, expected) => {
    const result = calculatePrice({ costMinor, categorySlugs }, config);
    const actual: Record<string, number | string | null> = {
      ...result.regular,
      matchedCategory: result.matchedCategory,
      vatRateBasisPoints: result.vatRateBasisPoints,
    };
    for (const [key, value] of Object.entries(expected)) {
      expect(actual[key], key).toBe(value);
    }
    expect(result.sale).toBeNull();
  });

  it.each([
    ["akciós beszerzési ár → akciós eladási ár", 8000, 13_990],
    ["kerekítés után a normál árral egyezne → nincs akció", 9900, null],
    ["drágább akciós beszerzés → nincs akció", 12_000, null],
  ])("%s", (_label, saleCostMinor, expectedSale) => {
    const result = calculatePrice({ costMinor: 10_000, saleCostMinor }, huConfig);
    expect(result.regular.priceMinor).toBe(16_990);
    expect(result.sale?.priceMinor ?? null).toBe(expectedSale);
  });

  it.each([
    ["nulla", 0],
    ["negatív", -1],
    ["tört", 1.5],
    ["NaN", Number.NaN],
    ["túl nagy", Number.MAX_SAFE_INTEGER + 1],
  ])("érvénytelen beszerzési ár (%s): PRICING.INVALID_INPUT", (_label, costMinor) => {
    expectAppError(() => calculatePrice({ costMinor }, huConfig), "PRICING.INVALID_INPUT");
    expectAppError(
      () => calculatePrice({ costMinor: 10_000, saleCostMinor: costMinor }, huConfig),
      "PRICING.INVALID_INPUT",
    );
  });

  it("a biztonságos egész tartományt túllépő eredmény: PRICING.INVALID_INPUT", () => {
    expectAppError(
      () => calculatePrice({ costMinor: Number.MAX_SAFE_INTEGER - 10 }, huConfig),
      "PRICING.INVALID_INPUT",
    );
  });
});

describe("pricing: invariánsok generált bemenetekre", () => {
  /** Determinisztikus LCG, hogy a futás reprodukálható legyen (új függőség nélkül). */
  function* lcg(seed: number, count: number): Generator<number> {
    let state = seed;
    for (let i = 0; i < count; i += 1) {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      yield state;
    }
  }

  const configs: [string, PricingConfig][] = [
    ["HU alap", huConfig],
    [
      "sávos, bruttó beszállító",
      resolvePricingConfig({
        supplierPricesIncludeVat: true,
        defaultRule: { percentBasisPoints: 4500, fixedMinor: 250, minMarginMinor: 300 },
        rounding: [
          { belowMinor: 5000, step: 10, ending: 0 },
          { belowMinor: 50_000, step: 100, ending: 90 },
          { step: 1000, ending: 990 },
        ],
      }),
    ],
    [
      "nettó Woo, 5% ÁFA",
      resolvePricingConfig({
        wooPricesIncludeVat: false,
        vatRateBasisPoints: 500,
        defaultRule: { percentBasisPoints: 1234 },
        rounding: [{ step: 5, ending: 0 }],
      }),
    ],
  ];

  it.each(configs)("%s", (_label, config) => {
    const costs = [...lcg(42, 1500)].map((n) => (n % 2_000_000) + 1);
    const categories = ["kartya", "konyv", "egyeb"];

    for (const [index, costMinor] of costs.entries()) {
      const categorySlugs = [categories[index % categories.length]!];
      const saleCostMinor = index % 3 === 0 ? Math.max(1, costMinor - (costMinor % 997)) : null;
      const result = calculatePrice({ costMinor, saleCostMinor, categorySlugs }, config);
      const { regular, sale } = result;
      const rule = config.categoryRules.find((r) => r.categories.includes(categorySlugs[0]!));
      const margin = rule?.margin ?? config.defaultRule;

      for (const value of Object.values(regular)) {
        expect(Number.isSafeInteger(value)).toBe(true);
      }
      // A bruttó = nettó + ÁFA, a Woo-ár a config szerinti oldal.
      expect(regular.grossMinor).toBe(regular.netMinor + regular.vatMinor);
      expect(regular.priceMinor).toBe(
        config.wooPricesIncludeVat ? regular.grossMinor : regular.netMinor,
      );
      // A kerekítés után az árrés legalább a szabály szerinti (a felfelé kerekítés nem csökkenti).
      expect(regular.marginMinor).toBeGreaterThanOrEqual(
        calculateMargin(regular.costNetMinor, margin),
      );
      // A Woo-ár a kiválasztott sáv végződésére esik.
      const tier = selectRoundingTier(
        config.wooPricesIncludeVat
          ? netToGross(
              regular.costNetMinor + calculateMargin(regular.costNetMinor, margin),
              result.vatRateBasisPoints,
            )
          : regular.costNetMinor + calculateMargin(regular.costNetMinor, margin),
        config.rounding,
      );
      expect(regular.priceMinor % tier.step).toBe(tier.ending);
      // Akciós ár csak a kg-headless Omnibus-feltételével (0 < akciós < normál).
      if (sale) {
        expect(sale.priceMinor).toBeGreaterThan(0);
        expect(sale.priceMinor).toBeLessThan(regular.priceMinor);
      }
      // Monoton: drágább beszerzés nem ad olcsóbb eladási árat ugyanabban a kategóriában.
      const higher = calculatePrice({ costMinor: costMinor + 1, categorySlugs }, config);
      expect(higher.regular.priceMinor).toBeGreaterThanOrEqual(regular.priceMinor);
    }
  });
});

describe("pricing: Woo-ármezők és kg-headless Omnibus-kompatibilitás", () => {
  it.each([
    [41_990, 0, "41990"],
    [0, 0, "0"],
    [1999, 2, "19.99"],
    [5, 2, "0.05"],
    [100, 2, "1.00"],
    [123_456, 3, "123.456"],
  ])("formatMinorForWoo(%i, %i) = %s", (minor, decimals, expected) => {
    expect(formatMinorForWoo(minor, decimals)).toBe(expected);
  });

  it("a kiírt árstringet a kg-headless parse_price_to_int pontosan visszaolvassa", () => {
    for (const decimals of [0, 2]) {
      for (const minor of [1, 9, 10, 99, 100, 990, 1999, 16_990, 1_234_567]) {
        expect(parsePriceToIntLikePhp(formatMinorForWoo(minor, decimals), decimals)).toBe(minor);
      }
    }
  });

  it.each([
    ["érvényes akció", 16_990, 13_990, { regular_price: "16990", sale_price: "13990" }],
    ["nincs akció", 16_990, null, { regular_price: "16990", sale_price: "" }],
    ["akciós = normál", 16_990, 16_990, { regular_price: "16990", sale_price: "" }],
    ["akciós > normál", 16_990, 17_990, { regular_price: "16990", sale_price: "" }],
    ["nulla akciós ár", 16_990, 0, { regular_price: "16990", sale_price: "" }],
  ])("toWooPriceFields: %s", (_label, regularMinor, saleMinor, expected) => {
    expect(toWooPriceFields({ regularMinor, saleMinor }, 0)).toEqual(expected);
  });

  it("calculatePrice eredménye közvetlenül Woo-mezővé alakítható", () => {
    const result = calculatePrice({ costMinor: 10_000, saleCostMinor: 8000 }, huConfig);
    expect(
      toWooPriceFields(
        { regularMinor: result.regular.priceMinor, saleMinor: result.sale?.priceMinor ?? null },
        0,
      ),
    ).toEqual({ regular_price: "16990", sale_price: "13990" });
  });
});
