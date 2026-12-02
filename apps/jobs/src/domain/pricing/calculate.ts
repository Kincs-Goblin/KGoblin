import { resolveRule, type MarginRule, type PricingConfig } from "./config";
import { addMinor, assertMinorAmount, BASIS_POINTS, mulDiv } from "./integer";
import { roundPrice } from "./rounding";
import { isOmnibusSale } from "./woo";

export type PriceInput = {
  /** Beszállítói beszerzési ár minor unitban (a config szerint nettó vagy bruttó). */
  costMinor: number;
  /** Beszállítói akciós beszerzési ár; ha van, ugyanazzal a szabállyal akciós eladási ár készül belőle. */
  saleCostMinor?: number | null | undefined;
  /** A termék Woo-kategóriáinak slugjai (a kategória-szabály választásához). */
  categorySlugs?: readonly string[] | undefined;
};

export type PriceBreakdown = {
  /** A Woo-ba írandó, kerekített ár (a config szerint bruttó vagy nettó). */
  priceMinor: number;
  netMinor: number;
  vatMinor: number;
  grossMinor: number;
  /** Nettó beszerzési ár. */
  costNetMinor: number;
  /** Tényleges nettó árrés a kerekítés után: `netMinor - costNetMinor`. */
  marginMinor: number;
};

export type PricingResult = {
  regular: PriceBreakdown;
  /** Akciós ár, csak ha a kg-headless Omnibus-logikája is akciónak tekinti (`0 < akciós < normál`). */
  sale: PriceBreakdown | null;
  vatRateBasisPoints: number;
  matchedCategory: string | null;
};

export function netToGross(netMinor: number, vatRateBasisPoints: number): number {
  return addMinor(netMinor, mulDiv(netMinor, vatRateBasisPoints, BASIS_POINTS, "half-up"));
}

export function grossToNet(grossMinor: number, vatRateBasisPoints: number): number {
  return mulDiv(grossMinor, BASIS_POINTS, BASIS_POINTS + vatRateBasisPoints, "half-up");
}

/** Nettó árrés: `max(költség × százalék (felfelé kerekítve) + fix, minimum árrés)`. */
export function calculateMargin(costNetMinor: number, rule: MarginRule): number {
  const proportional = addMinor(
    mulDiv(costNetMinor, rule.percentBasisPoints, BASIS_POINTS, "ceil"),
    rule.fixedMinor,
  );
  return Math.max(proportional, rule.minMarginMinor);
}

function priceFromCost(
  costMinor: number,
  rule: MarginRule,
  vatRateBasisPoints: number,
  config: PricingConfig,
): PriceBreakdown {
  const costNetMinor = config.supplierPricesIncludeVat
    ? grossToNet(costMinor, vatRateBasisPoints)
    : costMinor;
  const netSellMinor = addMinor(costNetMinor, calculateMargin(costNetMinor, rule));

  if (config.wooPricesIncludeVat) {
    const grossMinor = roundPrice(netToGross(netSellMinor, vatRateBasisPoints), config.rounding);
    const netMinor = grossToNet(grossMinor, vatRateBasisPoints);
    return {
      priceMinor: grossMinor,
      netMinor,
      vatMinor: grossMinor - netMinor,
      grossMinor,
      costNetMinor,
      marginMinor: netMinor - costNetMinor,
    };
  }

  const netMinor = roundPrice(netSellMinor, config.rounding);
  const grossMinor = netToGross(netMinor, vatRateBasisPoints);
  return {
    priceMinor: netMinor,
    netMinor,
    vatMinor: grossMinor - netMinor,
    grossMinor,
    costNetMinor,
    marginMinor: netMinor - costNetMinor,
  };
}

/**
 * Beszállítói árból végleges eladási ár: nettó beszerzési ár → árrés (kategória- vagy alapszabály) → ÁFA →
 * kerekítés felfelé a Woo-ban tárolt (bruttó vagy nettó) árra. Csak egész (minor unit) aritmetika.
 */
export function calculatePrice(input: PriceInput, config: PricingConfig): PricingResult {
  const costMinor = assertMinorAmount(input.costMinor, "costMinor", { positive: true });
  const rule = resolveRule(input.categorySlugs ?? [], config);
  const regular = priceFromCost(costMinor, rule.margin, rule.vatRateBasisPoints, config);

  let sale: PriceBreakdown | null = null;
  if (input.saleCostMinor !== undefined && input.saleCostMinor !== null) {
    const saleCostMinor = assertMinorAmount(input.saleCostMinor, "saleCostMinor", {
      positive: true,
    });
    const candidate = priceFromCost(saleCostMinor, rule.margin, rule.vatRateBasisPoints, config);
    sale = isOmnibusSale(regular.priceMinor, candidate.priceMinor) ? candidate : null;
  }

  return {
    regular,
    sale,
    vatRateBasisPoints: rule.vatRateBasisPoints,
    matchedCategory: rule.matchedCategory,
  };
}
