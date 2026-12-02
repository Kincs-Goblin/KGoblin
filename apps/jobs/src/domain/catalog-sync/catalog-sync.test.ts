import { getBrandById, type Brand } from "@kg/brand-config";
import type { RestProduct } from "@kg/woo-client/rest";
import { describe, expect, it } from "vitest";

import { resolvePricingConfig } from "../pricing";
import type { SupplierCatalogItem } from "../suppliers";
import {
  assertSupplierActive,
  buildSupplierFeedSyncKey,
  listSupplierSyncTargets,
  parseSupplierFeedSyncPayload,
  parseWooPriceMinor,
  planSupplierSync,
  resolveSupplierSyncConfig,
  validateFeed,
  type SupplierSyncConfig,
} from "./index";

const gamer = getBrandById("gamer")!;
const brand: Brand = {
  ...structuredClone(gamer),
  supplierSync: { suppliers: [{ id: "fake", categoryMap: { mice: "egerek" } }] },
};
const pricing = resolvePricingConfig({ defaultRule: { percentBasisPoints: 3000 } });

function config(overrides: Partial<SupplierSyncConfig> = {}): SupplierSyncConfig {
  return { ...resolveSupplierSyncConfig(brand, "fake"), ...overrides };
}

const item: SupplierCatalogItem = {
  supplierSku: "SKU-1",
  ean: "2000000000015",
  name: "Egér",
  costPriceMinor: 10000,
  currency: "HUF",
  stockQuantity: 5,
  category: "mice",
  attributes: {},
};

function wooProduct(
  overrides: Partial<RestProduct> & { meta?: Record<string, string> },
): RestProduct {
  const { meta = {}, ...rest } = overrides;
  return {
    id: 10,
    name: "Egér",
    slug: "eger",
    type: "simple",
    status: "publish",
    sku: "",
    price: "16990",
    regular_price: "16990",
    sale_price: "",
    manage_stock: true,
    stock_quantity: 5,
    stock_status: "instock",
    categories: [],
    meta_data: Object.entries({
      _kg_supplier: "fake",
      _kg_supplier_sku: "SKU-1",
      _kg_ean: "2000000000015",
      ...meta,
    }).map(([key, value]) => ({ key, value })),
    ...rest,
  };
}

function plan(
  items: SupplierCatalogItem[],
  products: RestProduct[],
  overrides: Partial<SupplierSyncConfig> = {},
) {
  const cfg = config(overrides);
  return planSupplierSync({
    feed: validateFeed({ items, rejected: [], fetchedAt: "2026-12-02T10:00:00.000Z" }, cfg),
    products,
    categories: [{ id: 17, name: "Egerek", slug: "egerek", parent: 0 }],
    config: cfg,
    pricing,
  });
}

describe("catalog-sync: config és ütemezési célpontok", () => {
  it("alapértékek: új termék piszkozat, 0 készlet és eltűnt termék „nincs készleten”, egész Ft", () => {
    expect(config()).toEqual({
      brandId: "gamer",
      supplierId: "fake",
      currency: "HUF",
      categoryMap: { mice: "egerek" },
      attributeMap: {},
      newProductStatus: "draft",
      onZeroStock: "outofstock",
      onMissing: "outofstock",
      wooPriceDecimals: 0,
    });
  });

  it("supplierSync blokk vagy beszállító nélkül JOB.CONFIG_MISSING", () => {
    expect(() => resolveSupplierSyncConfig(gamer, "fake")).toThrowError(
      expect.objectContaining({ code: "JOB.CONFIG_MISSING" }),
    );
    expect(() => resolveSupplierSyncConfig(brand, "acme")).toThrowError(
      expect.objectContaining({ code: "JOB.CONFIG_MISSING" }),
    );
  });

  it("kikapcsolt állapotban (nincs supplierSync) nincs célpont, és a SUPPLIER_ADAPTER hiánya sem hiba", () => {
    expect(listSupplierSyncTargets([gamer], { NODE_ENV: "production" })).toEqual([]);
  });

  it("brandenként és beszállítónként ad célpontot; csak a SUPPLIER_ADAPTER által választott aktív", () => {
    const twoSuppliers: Brand = {
      ...brand,
      supplierSync: { suppliers: [{ id: "fake" }, { id: "acme" }] },
    };
    expect(listSupplierSyncTargets([twoSuppliers], { NODE_ENV: "test" })).toEqual([
      { brandId: "gamer", supplierId: "fake", active: true },
      { brandId: "gamer", supplierId: "acme", active: false },
    ]);
    expect(() => listSupplierSyncTargets([twoSuppliers], { NODE_ENV: "production" })).toThrowError(
      expect.objectContaining({ code: "JOB.CONFIG_MISSING" }),
    );
  });

  it("a fake szinkron élesben csak kifejezett SUPPLIER_ADAPTER=fake mellett fut", () => {
    expect(() => assertSupplierActive("fake", { NODE_ENV: "production" })).toThrowError(
      expect.objectContaining({ code: "JOB.CONFIG_MISSING" }),
    );
    expect(() => assertSupplierActive("fake", { NODE_ENV: "test" })).not.toThrow();
  });

  it("futásonkénti idempotencia-kulcs, a payload validálva", () => {
    expect(
      buildSupplierFeedSyncKey({
        brandId: "gamer",
        supplierId: "fake",
        runKey: "scheduled-2026-12-02T10:15:00.000Z",
      }),
    ).toBe("supplier-feed-sync:gamer:fake:scheduled-2026-12-02T10:15:00.000Z");
    for (const invalid of [
      { brandId: "gamer", supplierId: "fake", runKey: "" },
      { brandId: "gamer", supplierId: "Fake", runKey: "r1" },
      { brandId: "gamer", supplierId: "fake", runKey: "van szóköz" },
    ]) {
      expect(() => parseSupplierFeedSyncPayload(invalid)).toThrowError(
        expect.objectContaining({ code: "JOB.INVALID_PAYLOAD" }),
      );
    }
  });
});

describe("catalog-sync: feed validálás (Zod)", () => {
  it("a sémahibás, eltérő pénznemű és duplikált SKU-jú sort érték nélküli okkal utasítja el", () => {
    const feed = validateFeed(
      {
        items: [
          item,
          { ...item, supplierSku: "SKU-2", costPriceMinor: -1 },
          { ...item, supplierSku: "SKU-3", currency: "EUR" },
          { ...item, supplierSku: "SKU-4" },
          { ...item, supplierSku: "SKU-4", name: "másik" },
        ],
        rejected: [{ rowRef: "9", supplierSku: null, reason: "olvashatatlan sor" }],
        fetchedAt: "2026-12-02T10:00:00.000Z",
      },
      config(),
    );

    expect(feed.items.map((candidate) => candidate.supplierSku)).toEqual(["SKU-1"]);
    expect(feed.rejected).toEqual([
      { rowRef: "9", supplierSku: null, reason: "olvashatatlan sor" },
      {
        rowRef: "item:1",
        supplierSku: "SKU-2",
        reason: "invalid_item (costPriceMinor: too_small)",
      },
      { rowRef: "item:2", supplierSku: "SKU-3", reason: "currency_mismatch" },
      { rowRef: "item:3", supplierSku: "SKU-4", reason: "duplicate_sku" },
      { rowRef: "item:4", supplierSku: "SKU-4", reason: "duplicate_sku" },
    ]);
    expect([...feed.protectedSkus].sort()).toEqual(["SKU-2", "SKU-3", "SKU-4"]);
  });
});

describe("catalog-sync: parseWooPriceMinor", () => {
  it.each<[string, number, number | null]>([
    ["41990", 0, 41990],
    ["41990.00", 0, 41990],
    ["19.99", 2, 1999],
    ["19.9", 2, 1990],
    ["19.99", 0, null],
    ["", 0, null],
    ["-5", 0, null],
    ["1e3", 0, null],
  ])("%s (decimals=%i) → %s", (raw, decimals, expected) => {
    expect(parseWooPriceMinor(raw, decimals)).toBe(expected);
  });
});

describe("catalog-sync: diff szabályok", () => {
  it("a kézzel piszkozatba tett terméket (jelölés nélkül) nem teszi közzé", () => {
    const result = plan([item], [wooProduct({ status: "draft", regular_price: "16990" })]);
    expect(result.updates).toEqual([]);
    expect(result.unchanged).toBe(1);
  });

  it("onZeroStock=draft: a közzétett termék piszkozat lesz jelöléssel, a már piszkozathoz csak a készlet változik", () => {
    const zero = { ...item, stockQuantity: 0 };
    const published = plan([zero], [wooProduct({})], { onZeroStock: "draft" });
    expect(published.updates[0]!.input).toEqual({
      id: 10,
      stock_quantity: 0,
      status: "draft",
      meta_data: [{ key: "_kg_supplier_unavailable", value: "draft" }],
    });

    const draft = plan([zero], [wooProduct({ status: "draft" })], { onZeroStock: "draft" });
    expect(draft.updates[0]!.input).toEqual({ id: 10, stock_quantity: 0 });
  });

  it("eltűnt termék onMissing=draft szabállyal piszkozat, törlés nincs", () => {
    const other = wooProduct({ id: 11, meta: { _kg_supplier_sku: "SKU-OLD" } });
    const result = plan([item], [wooProduct({}), other], { onMissing: "draft" });
    expect(result.updates).toEqual([
      {
        supplierSku: "SKU-OLD",
        productId: 11,
        source: "missing",
        input: {
          id: 11,
          stock_quantity: 0,
          status: "draft",
          meta_data: [{ key: "_kg_supplier_unavailable", value: "draft" }],
        },
      },
    ]);
  });

  it("más beszállító és a beszállítói meta nélküli (kézi) termék érintetlen marad", () => {
    const manual = wooProduct({ id: 20, meta: { _kg_supplier: "" } });
    const foreign = wooProduct({ id: 21, meta: { _kg_supplier: "acme" } });
    const result = plan([item], [manual, foreign]);
    expect(result.updates).toEqual([]);
    expect(result.creates.map((planned) => planned.supplierSku)).toEqual(["SKU-1"]);
  });

  it("két Woo-termék ugyanazzal a beszállítói SKU-val: nem ír egyikre sem, figyelmeztet", () => {
    const result = plan([item], [wooProduct({ id: 10 }), wooProduct({ id: 11 })]);
    expect(result.updates).toEqual([]);
    expect(result.creates).toEqual([]);
    expect(result.warnings).toEqual([{ supplierSku: "SKU-1", reason: "duplicate_woo_match" }]);
  });

  it("két Woo-termék ugyanazzal az EAN-nal: az új SKU-jú feed-sor egyikre sem ír, és nem hoz létre újat", () => {
    const first = wooProduct({ id: 10, meta: { _kg_supplier_sku: "OLD-1" } });
    const second = wooProduct({ id: 11, meta: { _kg_supplier_sku: "OLD-2" } });
    const result = plan([{ ...item, supplierSku: "NEW-1" }], [first, second]);

    expect(result.warnings).toEqual([{ supplierSku: "NEW-1", reason: "ambiguous_ean_match" }]);
    expect(result.creates).toEqual([]);
    // Az érintett termékek nem számítanak eltűntnek.
    expect(result.updates).toEqual([]);
  });

  it("két feed-sor ugyanazzal az EAN-nal: az első átveszi a terméket, a második figyelmeztet", () => {
    const product = wooProduct({ id: 10, meta: { _kg_supplier_sku: "OLD-1" } });
    const result = plan(
      [
        { ...item, supplierSku: "NEW-A" },
        { ...item, supplierSku: "NEW-B" },
      ],
      [product],
    );

    expect(result.updates).toEqual([
      {
        supplierSku: "NEW-A",
        productId: 10,
        source: "feed",
        input: { id: 10, meta_data: [{ key: "_kg_supplier_sku", value: "NEW-A" }] },
      },
    ]);
    expect(result.warnings).toEqual([{ supplierSku: "NEW-B", reason: "ambiguous_ean_match" }]);
    expect(result.creates).toEqual([]);
  });

  it("a meglévő termék árát a Woo-kategóriája szerinti szabály adja, és az akciós árhoz nem nyúl", () => {
    const categoryPricing = resolvePricingConfig({
      defaultRule: { percentBasisPoints: 3000 },
      categoryRules: [{ categories: ["egerek"], percentBasisPoints: 5000 }],
    });
    const cfg = config();
    const result = planSupplierSync({
      feed: validateFeed({ items: [item], rejected: [], fetchedAt: "x" }, cfg),
      products: [
        wooProduct({
          regular_price: "1",
          sale_price: "9990",
          categories: [{ id: 17, slug: "egerek" }],
        }),
      ],
      categories: [],
      config: cfg,
      pricing: categoryPricing,
    });
    // 10 000 + 50% = 15 000 nettó → 19 050 bruttó → 19 990.
    expect(result.updates[0]!.input).toEqual({ id: 10, regular_price: "19990" });
  });

  it("nem pozitív beszerzési ár: a sor kihagyva, a termék nem számít eltűntnek", () => {
    const result = plan([{ ...item, costPriceMinor: 0 }], [wooProduct({})]);
    expect(result.rejected).toEqual([
      { rowRef: "sku:SKU-1", supplierSku: "SKU-1", reason: "invalid_price" },
    ]);
    expect(result.updates).toEqual([]);
  });

  it("ismeretlen készletnél kikapcsolja a készletkezelést", () => {
    const result = plan([{ ...item, stockQuantity: null }], [wooProduct({})]);
    expect(result.updates[0]!.input).toEqual({ id: 10, manage_stock: false });
  });
});
