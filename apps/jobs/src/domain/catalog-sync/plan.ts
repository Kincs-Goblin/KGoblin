import type {
  RestProduct,
  RestProductAttributeInput,
  RestProductCategory,
  RestProductWriteInput,
} from "@kg/woo-client/rest";

import { isAppError } from "../errors";
import { calculatePrice, formatMinorForWoo, type PricingConfig } from "../pricing";
import {
  supplierCatalogItemSchema,
  type SupplierCatalog,
  type SupplierCatalogItem,
} from "../suppliers";
import type { SupplierSyncConfig } from "./config";

/**
 * Woo meta kulcsok. A `_kg_supplier` + `_kg_supplier_sku` a stabil kulcs; a `_kg_ean`-t a kg-headless is olvassa
 * (`gtin`). Az `_kg_supplier_unavailable` jelzi, hogy a piszkozatba tételt a szinkron végezte, így csak az ilyen
 * terméket teszi vissza közzétettre; a kézzel piszkozatba tett terméket nem.
 */
export const SUPPLIER_META = {
  supplier: "_kg_supplier",
  supplierSku: "_kg_supplier_sku",
  ean: "_kg_ean",
  unavailable: "_kg_supplier_unavailable",
} as const;

const UNAVAILABLE_DRAFT = "draft";

/** Kihagyott feed-sor: nem tűnik el csendben, a futás riportjába kerül. */
export type SyncRejectedRow = {
  rowRef: string;
  supplierSku: string | null;
  reason: string;
};

/** A sor átment, de valami hiányzott hozzá (pl. kategória-leképezés); a termék ettől még szinkronizálódik. */
export type SyncWarning = {
  supplierSku: string;
  reason:
    "unmapped_category" | "unknown_woo_category" | "duplicate_woo_match" | "ambiguous_ean_match";
};

export type ValidatedFeed = {
  items: SupplierCatalogItem[];
  rejected: SyncRejectedRow[];
  /** Hibás sorok SKU-i: a hozzájuk tartozó Woo-termékhez a futás nem nyúl (nem számít eltűntnek sem). */
  protectedSkus: Set<string>;
};

export type PlannedCreate = {
  supplierSku: string;
  input: RestProductWriteInput;
};

export type PlannedUpdate = {
  supplierSku: string;
  productId: number;
  /** `feed`: a feed-sor szerinti frissítés; `missing`: a feedből eltűnt termék „nem elérhető” állapotba tétele. */
  source: "feed" | "missing";
  input: RestProductWriteInput & { id: number };
};

export type SyncPlan = {
  creates: PlannedCreate[];
  updates: PlannedUpdate[];
  unchanged: number;
  rejected: SyncRejectedRow[];
  warnings: SyncWarning[];
  /** A beszállítóhoz tartozó Woo-termékek száma a futás előtt. */
  existingSupplierProducts: number;
};

function readSku(raw: unknown): string | null {
  if (raw && typeof raw === "object" && "supplierSku" in raw) {
    const sku = (raw as { supplierSku: unknown }).supplierSku;
    if (typeof sku === "string" && sku.trim()) return sku.trim();
  }
  return null;
}

/**
 * Feed → Zod: minden sort újra validál a domain-sémával (a valódi adapter hibáját is elkapja), kiszűri a brand
 * pénznemétől eltérő és a duplikált SKU-jú sorokat. A hibaok csak mezőútvonal és kód, érték nélkül.
 */
export function validateFeed(catalog: SupplierCatalog, config: SupplierSyncConfig): ValidatedFeed {
  const rejected: SyncRejectedRow[] = catalog.rejected.map((row) => ({ ...row }));
  const candidates: Array<{ rowRef: string; item: SupplierCatalogItem }> = [];

  catalog.items.forEach((raw: unknown, index) => {
    const rowRef = `item:${index}`;
    const parsed = supplierCatalogItemSchema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "item"}: ${issue.code}`)
        .join("; ");
      rejected.push({ rowRef, supplierSku: readSku(raw), reason: `invalid_item (${issues})` });
      return;
    }
    if (parsed.data.currency !== config.currency) {
      rejected.push({ rowRef, supplierSku: parsed.data.supplierSku, reason: "currency_mismatch" });
      return;
    }
    candidates.push({ rowRef, item: parsed.data });
  });

  const skuCounts = new Map<string, number>();
  for (const { item } of candidates) {
    skuCounts.set(item.supplierSku, (skuCounts.get(item.supplierSku) ?? 0) + 1);
  }

  const items: SupplierCatalogItem[] = [];
  for (const { rowRef, item } of candidates) {
    if ((skuCounts.get(item.supplierSku) ?? 0) > 1) {
      rejected.push({ rowRef, supplierSku: item.supplierSku, reason: "duplicate_sku" });
    } else {
      items.push(item);
    }
  }

  const protectedSkus = new Set(
    rejected.map((row) => row.supplierSku).filter((sku): sku is string => sku !== null),
  );
  return { items, rejected, protectedSkus };
}

function metaValue(product: RestProduct, key: string): string | null {
  const entry = product.meta_data.find((meta) => meta.key === key);
  if (entry === undefined || entry.value === null || entry.value === undefined) return null;
  const value = String(entry.value).trim();
  return value === "" ? null : value;
}

/**
 * Woo árstring → minor unit egész aritmetikával (a `formatMinorForWoo` párja). Üres, nem szám, vagy a
 * tizedesjegyeknél pontosabb érték: `null`, így a szinkron újraírja.
 */
export function parseWooPriceMinor(raw: string, decimals: number): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  if (/[1-9]/.test(fraction.slice(decimals))) return null;
  const minor = BigInt(`${match[1]}${fraction.slice(0, decimals).padEnd(decimals, "0")}`);
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}

/** A beszállítói készlet a Woo-ban: ismeretlen készletnél nincs készletkezelés, különben a darabszám. */
function stockFields(stockQuantity: number | null): RestProductWriteInput {
  return stockQuantity === null
    ? { manage_stock: false, stock_status: "instock" }
    : { manage_stock: true, stock_quantity: stockQuantity };
}

function stockChanges(product: RestProduct, stockQuantity: number | null): RestProductWriteInput {
  const changes: RestProductWriteInput = {};
  if (stockQuantity === null) {
    if (product.manage_stock) changes.manage_stock = false;
    if (product.stock_status !== "instock") changes.stock_status = "instock";
    return changes;
  }
  if (!product.manage_stock) changes.manage_stock = true;
  if (!product.manage_stock || product.stock_quantity !== stockQuantity) {
    changes.stock_quantity = stockQuantity;
  }
  return changes;
}

function mapAttributes(
  item: SupplierCatalogItem,
  attributeMap: Readonly<Record<string, string>>,
): RestProductAttributeInput[] {
  return Object.entries(item.attributes).flatMap(([name, value]) => {
    const wooName = attributeMap[name];
    return wooName ? [{ name: wooName, options: [value], visible: true, variation: false }] : [];
  });
}

type PlanInput = {
  feed: ValidatedFeed;
  products: readonly RestProduct[];
  categories: readonly RestProductCategory[];
  config: SupplierSyncConfig;
  pricing: PricingConfig;
};

type PriceOutcome = { ok: true; regularMinor: number } | { ok: false; reason: string };

function priceFor(
  item: SupplierCatalogItem,
  categorySlugs: readonly string[],
  pricing: PricingConfig,
): PriceOutcome {
  try {
    const result = calculatePrice({ costMinor: item.costPriceMinor, categorySlugs }, pricing);
    return { ok: true, regularMinor: result.regular.priceMinor };
  } catch (error) {
    if (isAppError(error) && error.code === "PRICING.INVALID_INPUT") {
      return { ok: false, reason: "invalid_price" };
    }
    throw error;
  }
}

/**
 * Leképezés és diff: a feed-sorokat a beszállító Woo-termékeihez köti (meta SKU, ha nincs, meta EAN), és csak a
 * ténylegesen eltérő mezőket írja. A meglévő terméknek a nevét, kategóriáit és attribútumait nem írja felül (azt a
 * bolt gondozza); az árat, a készletet, az EAN-t és a „nem elérhető” állapotot igen. Törlés nincs.
 */
export function planSupplierSync({
  feed,
  products,
  categories,
  config,
  pricing,
}: PlanInput): SyncPlan {
  const decimals = config.wooPriceDecimals;
  const categoryIdBySlug = new Map(categories.map((category) => [category.slug, category.id]));
  const supplierProducts = products.filter(
    (product) => metaValue(product, SUPPLIER_META.supplier) === config.supplierId,
  );

  const bySku = new Map<string, RestProduct[]>();
  const byEan = new Map<string, RestProduct[]>();
  for (const product of supplierProducts) {
    const sku = metaValue(product, SUPPLIER_META.supplierSku);
    if (sku) bySku.set(sku, [...(bySku.get(sku) ?? []), product]);
    const ean = metaValue(product, SUPPLIER_META.ean);
    if (ean) byEan.set(ean, [...(byEan.get(ean) ?? []), product]);
  }

  const feedSkus = new Set(feed.items.map((item) => item.supplierSku));
  const touched = new Set<number>();
  const plan: SyncPlan = {
    creates: [],
    updates: [],
    unchanged: 0,
    rejected: [...feed.rejected],
    warnings: [],
    existingSupplierProducts: supplierProducts.length,
  };

  for (const item of feed.items) {
    const skuMatches = bySku.get(item.supplierSku) ?? [];
    if (skuMatches.length > 1) {
      for (const product of skuMatches) touched.add(product.id);
      plan.warnings.push({ supplierSku: item.supplierSku, reason: "duplicate_woo_match" });
      continue;
    }

    let product = skuMatches[0];
    if (!product && item.ean) {
      // EAN-egyezés csak olyan terméken, amelynek a saját SKU-ja nincs a feedben (különben azé a sor).
      const eanMatches = (byEan.get(item.ean) ?? []).filter((candidate) => {
        const sku = metaValue(candidate, SUPPLIER_META.supplierSku);
        return !sku || !feedSkus.has(sku);
      });
      if (eanMatches.length > 1 || eanMatches.some((candidate) => touched.has(candidate.id))) {
        for (const candidate of eanMatches) touched.add(candidate.id);
        plan.warnings.push({ supplierSku: item.supplierSku, reason: "ambiguous_ean_match" });
        continue;
      }
      product = eanMatches[0];
    }

    if (product) {
      touched.add(product.id);
      const price = priceFor(
        item,
        product.categories.map((category) => category.slug),
        pricing,
      );
      if (!price.ok) {
        plan.rejected.push({
          rowRef: `sku:${item.supplierSku}`,
          supplierSku: item.supplierSku,
          reason: price.reason,
        });
        continue;
      }
      const input = updateForItem(product, item, price.regularMinor, config);
      if (Object.keys(input).length === 0) {
        plan.unchanged += 1;
      } else {
        plan.updates.push({
          supplierSku: item.supplierSku,
          productId: product.id,
          source: "feed",
          input: { id: product.id, ...input },
        });
      }
      continue;
    }

    const categorySlug = item.category ? config.categoryMap[item.category] : undefined;
    const categoryId = categorySlug ? categoryIdBySlug.get(categorySlug) : undefined;
    if (!categorySlug) {
      plan.warnings.push({ supplierSku: item.supplierSku, reason: "unmapped_category" });
    } else if (categoryId === undefined) {
      plan.warnings.push({ supplierSku: item.supplierSku, reason: "unknown_woo_category" });
    }
    const price = priceFor(item, categoryId !== undefined ? [categorySlug!] : [], pricing);
    if (!price.ok) {
      plan.rejected.push({
        rowRef: `sku:${item.supplierSku}`,
        supplierSku: item.supplierSku,
        reason: price.reason,
      });
      continue;
    }
    plan.creates.push({
      supplierSku: item.supplierSku,
      input: createForItem(item, price.regularMinor, categoryId, config),
    });
  }

  for (const product of supplierProducts) {
    const sku = metaValue(product, SUPPLIER_META.supplierSku);
    if (touched.has(product.id) || (sku && (feedSkus.has(sku) || feed.protectedSkus.has(sku)))) {
      continue;
    }
    const input = unavailableChanges(product, config.onMissing);
    if (Object.keys(input).length === 0) {
      plan.unchanged += 1;
    } else {
      plan.updates.push({
        supplierSku: sku ?? "",
        productId: product.id,
        source: "missing",
        input: { id: product.id, ...input },
      });
    }
  }

  return plan;

  function updateForItem(
    current: RestProduct,
    item: SupplierCatalogItem,
    regularMinor: number,
    syncConfig: SupplierSyncConfig,
  ): RestProductWriteInput {
    const changes: RestProductWriteInput = {};
    const meta: Array<{ key: string; value: unknown }> = [];

    if (parseWooPriceMinor(current.regular_price, decimals) !== regularMinor) {
      changes.regular_price = formatMinorForWoo(regularMinor, decimals);
    }

    if (item.stockQuantity === 0) {
      Object.assign(changes, unavailableChanges(current, syncConfig.onZeroStock));
    } else {
      Object.assign(changes, stockChanges(current, item.stockQuantity));
      // Csak a szinkron által piszkozatba tett terméket teszi vissza közzétettre.
      if (metaValue(current, SUPPLIER_META.unavailable) === UNAVAILABLE_DRAFT) {
        if (current.status === "draft") changes.status = "publish";
        meta.push({ key: SUPPLIER_META.unavailable, value: "" });
      }
    }

    if (metaValue(current, SUPPLIER_META.supplierSku) !== item.supplierSku) {
      meta.push({ key: SUPPLIER_META.supplierSku, value: item.supplierSku });
    }
    if (item.ean && metaValue(current, SUPPLIER_META.ean) !== item.ean) {
      meta.push({ key: SUPPLIER_META.ean, value: item.ean });
    }

    return mergeMeta(changes, meta);
  }
}

/** „Nem elérhető” állapot: 0 készlet, és a `draft` szabálynál a közzétett termék piszkozatba kerül (jelöléssel). */
function unavailableChanges(
  product: RestProduct,
  action: SupplierSyncConfig["onMissing"],
): RestProductWriteInput {
  const changes = stockChanges(product, 0);
  if (action === "draft" && product.status === "publish") {
    changes.status = "draft";
    return mergeMeta(changes, [{ key: SUPPLIER_META.unavailable, value: UNAVAILABLE_DRAFT }]);
  }
  return changes;
}

function mergeMeta(
  changes: RestProductWriteInput,
  meta: Array<{ key: string; value: unknown }>,
): RestProductWriteInput {
  if (meta.length === 0) return changes;
  return { ...changes, meta_data: [...(changes.meta_data ?? []), ...meta] };
}

function createForItem(
  item: SupplierCatalogItem,
  regularMinor: number,
  categoryId: number | undefined,
  config: SupplierSyncConfig,
): RestProductWriteInput {
  const meta: Array<{ key: string; value: unknown }> = [
    { key: SUPPLIER_META.supplier, value: config.supplierId },
    { key: SUPPLIER_META.supplierSku, value: item.supplierSku },
  ];
  if (item.ean) meta.push({ key: SUPPLIER_META.ean, value: item.ean });

  // Leképezett kategória nélkül a termék mindig piszkozat (ne jelenjen meg kategória nélkül a boltban).
  let status: "draft" | "publish" = categoryId === undefined ? "draft" : config.newProductStatus;
  if (status === "publish" && item.stockQuantity === 0 && config.onZeroStock === "draft") {
    status = "draft";
    meta.push({ key: SUPPLIER_META.unavailable, value: UNAVAILABLE_DRAFT });
  }

  const attributes = mapAttributes(item, config.attributeMap);
  return {
    name: item.name,
    type: "simple",
    status,
    regular_price: formatMinorForWoo(regularMinor, config.wooPriceDecimals),
    ...stockFields(item.stockQuantity),
    ...(categoryId !== undefined ? { categories: [{ id: categoryId }] } : {}),
    ...(attributes.length > 0 ? { attributes } : {}),
    meta_data: meta,
  };
}
