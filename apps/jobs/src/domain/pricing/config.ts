import { pricingDefaults, pricingSchema, type Brand, type BrandPricing } from "@kg/brand-config";

import { AppError } from "../errors";
import type { RoundingTier } from "./rounding";

export type MarginRule = {
  percentBasisPoints: number;
  fixedMinor: number;
  minMarginMinor: number;
};

export type CategoryPricingRule = {
  categories: readonly string[];
  margin: MarginRule;
  vatRateBasisPoints: number;
};

/** Alapértékekkel kitöltött, validált árazási config. */
export type PricingConfig = {
  supplierPricesIncludeVat: boolean;
  wooPricesIncludeVat: boolean;
  vatRateBasisPoints: number;
  defaultRule: MarginRule;
  categoryRules: readonly CategoryPricingRule[];
  rounding: readonly RoundingTier[];
};

export type ResolvedRule = {
  margin: MarginRule;
  vatRateBasisPoints: number;
  /** Az a kategória-slug, amelyik a szabályt kiválasztotta; alapszabálynál `null`. */
  matchedCategory: string | null;
};

/**
 * Validálja a brand `pricing` blokkját, és kitölti a hiányzó mezőket (`pricingDefaults`, a kategória-szabálynál
 * az alapszabály). Hibás config: `PRICING.CONFIG_MISSING`.
 */
export function resolvePricingConfig(raw: BrandPricing): PricingConfig {
  const parsed = pricingSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError("PRICING.CONFIG_MISSING", {
      cause: parsed.error,
      internalReason: "Érvénytelen pricing blokk a brand-configban.",
    });
  }
  const pricing = parsed.data;
  const defaultRule: MarginRule = {
    percentBasisPoints: pricing.defaultRule.percentBasisPoints,
    fixedMinor: pricing.defaultRule.fixedMinor ?? 0,
    minMarginMinor: pricing.defaultRule.minMarginMinor ?? 0,
  };
  const vatRateBasisPoints = pricing.vatRateBasisPoints ?? pricingDefaults.vatRateBasisPoints;

  return {
    supplierPricesIncludeVat:
      pricing.supplierPricesIncludeVat ?? pricingDefaults.supplierPricesIncludeVat,
    wooPricesIncludeVat: pricing.wooPricesIncludeVat ?? pricingDefaults.wooPricesIncludeVat,
    vatRateBasisPoints,
    defaultRule,
    categoryRules: (pricing.categoryRules ?? []).map((rule) => ({
      categories: rule.categories,
      margin: {
        percentBasisPoints: rule.percentBasisPoints ?? defaultRule.percentBasisPoints,
        fixedMinor: rule.fixedMinor ?? defaultRule.fixedMinor,
        minMarginMinor: rule.minMarginMinor ?? defaultRule.minMarginMinor,
      },
      vatRateBasisPoints: rule.vatRateBasisPoints ?? vatRateBasisPoints,
    })),
    rounding: pricing.rounding ?? pricingDefaults.rounding,
  };
}

/** A brand árazási configja; `pricing` blokk nélkül nincs árszámítás (fail-closed). */
export function getBrandPricingConfig(brand: Brand): PricingConfig {
  if (!brand.pricing) {
    throw new AppError("PRICING.CONFIG_MISSING", {
      internalReason: `A(z) "${brand.id}" brandnek nincs pricing blokkja.`,
    });
  }
  return resolvePricingConfig(brand.pricing);
}

/** A termék kategóriái közül a config sorrendjében első egyező kategória-szabály, különben az alapszabály. */
export function resolveRule(categorySlugs: readonly string[], config: PricingConfig): ResolvedRule {
  const productCategories = new Set(categorySlugs);
  for (const rule of config.categoryRules) {
    const matchedCategory = rule.categories.find((slug) => productCategories.has(slug));
    if (matchedCategory !== undefined) {
      return { margin: rule.margin, vatRateBasisPoints: rule.vatRateBasisPoints, matchedCategory };
    }
  }
  return {
    margin: config.defaultRule,
    vatRateBasisPoints: config.vatRateBasisPoints,
    matchedCategory: null,
  };
}
