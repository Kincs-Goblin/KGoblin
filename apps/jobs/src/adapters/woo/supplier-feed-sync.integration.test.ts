import { getBrandById, type Brand } from "@kg/brand-config";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  runSupplierFeedSync,
  type SupplierFeedSyncDeps,
  type SupplierFeedSyncPayload,
} from "../../domain/catalog-sync";
import { isAppError, type AppError } from "../../domain/errors";
import type { SupplierCatalogItem } from "../../domain/suppliers";
import { createFakeSupplierAdapter, fakeSupplierCatalog } from "../suppliers/fake";
import { createWooCatalogAdapterForBrand } from "./catalog";
import { createFakeWooRest, type FakeWooRest } from "./fake-woo-rest";

/**
 * Integrációs teszt: a fake beszállító → domain → valódi REST v3 kliens → MSW-s Woo. A Woo-oldali állapotot a
 * memóriás fake tartja, így a második futás a valódi diffet méri az első futás eredményén.
 */

const BASE_URL = "https://woo.gamer.test";
const env = {
  NODE_ENV: "test",
  WOO_GAMER_URL: BASE_URL,
  WOO_GAMER_CONSUMER_KEY: "ck_test_key",
  WOO_GAMER_CONSUMER_SECRET: "cs_test_secret",
};

const brand: Brand = {
  ...structuredClone(getBrandById("gamer")!),
  pricing: { defaultRule: { percentBasisPoints: 3000, minMarginMinor: 1000 } },
  supplierSync: {
    suppliers: [
      {
        id: "fake",
        categoryMap: {
          keyboards: "billentyuzetek",
          mice: "egerek",
          headsets: "headsetek",
          mousepads: "egerpadok",
        },
        attributeMap: { Kapcsoló: "Kapcsoló típusa", Szín: "Szín" },
        newProductStatus: "publish",
        onZeroStock: "draft",
        onMissing: "outofstock",
      },
    ],
  },
};

const categories = [
  { id: 16, name: "Billentyűzetek", slug: "billentyuzetek", parent: 0 },
  { id: 17, name: "Egerek", slug: "egerek", parent: 0 },
  { id: 18, name: "Egérpadok", slug: "egerpadok", parent: 0 },
];

const payload: SupplierFeedSyncPayload = { brandId: "gamer", supplierId: "fake", runKey: "run-1" };

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function setupWoo(options: Partial<Parameters<typeof createFakeWooRest>[0]> = {}): FakeWooRest {
  const woo = createFakeWooRest({ baseUrl: BASE_URL, categories, ...options });
  server.use(...woo.handlers);
  return woo;
}

function deps(
  catalog: readonly SupplierCatalogItem[] = fakeSupplierCatalog,
  extra: Partial<SupplierFeedSyncDeps> = {},
): SupplierFeedSyncDeps {
  return {
    supplier: createFakeSupplierAdapter({
      catalog,
      now: () => new Date("2026-12-02T10:15:00.000Z"),
    }),
    woo: createWooCatalogAdapterForBrand(brand, { env }),
    resolveBrand: (id) => (id === brand.id ? brand : undefined),
    ...extra,
  };
}

function meta(product: { meta_data: Array<{ key: string; value: unknown }> }, key: string) {
  return product.meta_data.find((entry) => entry.key === key)?.value;
}

async function catchAppError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (isAppError(error)) return error;
    throw error;
  }
  throw new Error("Hibát kellett volna dobnia");
}

function bulkCatalog(count: number): SupplierCatalogItem[] {
  return Array.from({ length: count }, (_, index) => ({
    supplierSku: `BULK-${String(index).padStart(3, "0")}`,
    ean: null,
    name: `Tömeges termék ${index}`,
    costPriceMinor: 1000 + index,
    currency: "HUF",
    stockQuantity: 5,
    category: "mice",
    attributes: {},
  }));
}

function supplierSkus(woo: FakeWooRest): string[] {
  return woo.products.map((product) => String(meta(product, "_kg_supplier_sku")));
}

describe("supplier-feed-sync integráció (fake beszállító + MSW Woo REST v3)", () => {
  it("első futás: leképezve, végleges árral, meta kulcsokkal hozza létre a termékeket, és jelzi a módosultakat", async () => {
    const woo = setupWoo();
    const changed = vi.fn<NonNullable<SupplierFeedSyncDeps["onProductsChanged"]>>(async () => {});

    const result = await runSupplierFeedSync(
      payload,
      deps(fakeSupplierCatalog, { onProductsChanged: changed }),
    );

    expect(result).toMatchObject({
      brandId: "gamer",
      supplierId: "fake",
      idempotencyKey: "supplier-feed-sync:gamer:fake:run-1",
      fetchedAt: "2026-12-02T10:15:00.000Z",
      feedItems: 6,
      created: 6,
      updated: 0,
      markedMissing: 0,
      unchanged: 0,
      rejected: [],
      failed: [],
      changeNotificationFailures: 0,
    });
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        { supplierSku: "FAKE-HS-003", reason: "unknown_woo_category" },
        { supplierSku: "FAKE-DC-005", reason: "unmapped_category" },
        { supplierSku: "FAKE-FG-006", reason: "unmapped_category" },
      ]),
    );
    // Első import: az első létrehozás egyedül megy (meta-próba), utána a többi egy batchben.
    expect(woo.batchRequests.map((request) => request.create.length)).toEqual([1, 5]);
    expect(changed.mock.calls.map(([, index]) => index)).toEqual([0, 1]);
    expect(changed.mock.calls.flatMap(([ids]) => ids)).toEqual(result.changedProductIds);
    expect(result.changedProductIds).toHaveLength(6);

    const keyboard = woo.findBySupplierSku("FAKE-KB-001")!;
    // 24 990 nettó + 30% árrés + 27% ÁFA = 41 258 → 990-re kerekítve.
    expect(keyboard).toMatchObject({
      name: "Rúnakard TKL mechanikus billentyűzet",
      status: "publish",
      regular_price: "41990",
      sale_price: "",
      manage_stock: true,
      stock_quantity: 25,
      stock_status: "instock",
      categories: [{ id: 16, slug: "billentyuzetek" }],
      attributes: [{ name: "Kapcsoló típusa", options: ["Red"], visible: true, variation: false }],
    });
    expect(meta(keyboard, "_kg_supplier")).toBe("fake");
    expect(meta(keyboard, "_kg_ean")).toBe("2000000000015");

    // Leképezés nélküli vagy a Woo-ban nem létező kategória: piszkozat.
    expect(woo.findBySupplierSku("FAKE-HS-003")!.status).toBe("draft");
    expect(woo.findBySupplierSku("FAKE-FG-006")).toMatchObject({ status: "draft", categories: [] });
    expect(meta(woo.findBySupplierSku("FAKE-FG-006")!, "_kg_ean")).toBeUndefined();
    // 0 készlet, `onZeroStock: draft`: piszkozat, a szinkron jelölésével.
    const mousepad = woo.findBySupplierSku("FAKE-PD-004")!;
    expect(mousepad).toMatchObject({
      status: "draft",
      stock_quantity: 0,
      stock_status: "outofstock",
    });
    expect(meta(mousepad, "_kg_supplier_unavailable")).toBe("draft");
    // Ismeretlen készlet: nincs készletkezelés.
    expect(woo.findBySupplierSku("FAKE-DC-005")).toMatchObject({
      manage_stock: false,
      stock_status: "instock",
    });

    // A hitelesítés Basic fejlécben megy, a titok nem kerül a riportba.
    expect(woo.authHeaders.every((header) => header.startsWith("Basic "))).toBe(true);
    expect(JSON.stringify(result)).not.toContain("cs_test_secret");
  });

  it("változatlan feed második futása: nincs Woo-írás és reindex (idempotens)", async () => {
    const woo = setupWoo();
    await runSupplierFeedSync(payload, deps());
    const changed = vi.fn<NonNullable<SupplierFeedSyncDeps["onProductsChanged"]>>(async () => {});

    const second = await runSupplierFeedSync(
      { ...payload, runKey: "run-2" },
      deps(fakeSupplierCatalog, { onProductsChanged: changed }),
    );

    expect(second).toMatchObject({ created: 0, updated: 0, markedMissing: 0, unchanged: 6 });
    expect(woo.batchRequests).toHaveLength(2);
    expect(changed).not.toHaveBeenCalled();
  });

  it("módosult feed: csak az eltérést írja, EAN-nal követi az átnevezett SKU-t, az eltűntet nem törli", async () => {
    const woo = setupWoo();
    await runSupplierFeedSync(payload, deps());
    const keyboardId = woo.findBySupplierSku("FAKE-KB-001")!.id;
    // A bolt átnevezi a terméket: a szinkron nem írhatja vissza.
    woo.findBySupplierSku("FAKE-KB-001")!.name = "Rúnakard TKL (bolti név)";

    const next: SupplierCatalogItem[] = fakeSupplierCatalog
      .filter((item) => item.supplierSku !== "FAKE-MS-002")
      .map((item) => {
        if (item.supplierSku === "FAKE-KB-001") {
          return { ...item, supplierSku: "FAKE-KB-001B", stockQuantity: 5 };
        }
        if (item.supplierSku === "FAKE-PD-004") return { ...item, stockQuantity: 10 };
        if (item.supplierSku === "FAKE-HS-003") return { ...item, costPriceMinor: 20490 };
        return { ...item };
      });

    const result = await runSupplierFeedSync({ ...payload, runKey: "run-2" }, deps(next));

    expect(result).toMatchObject({ created: 0, updated: 3, markedMissing: 1, unchanged: 2 });
    expect(woo.products).toHaveLength(6);

    const keyboard = woo.products.find((product) => product.id === keyboardId)!;
    expect(keyboard).toMatchObject({ name: "Rúnakard TKL (bolti név)", stock_quantity: 5 });
    expect(meta(keyboard, "_kg_supplier_sku")).toBe("FAKE-KB-001B");

    // Visszajött készlet: a szinkron által piszkozatba tett termék újra közzétett.
    const mousepad = woo.findBySupplierSku("FAKE-PD-004")!;
    expect(mousepad).toMatchObject({ status: "publish", stock_quantity: 10 });
    expect(meta(mousepad, "_kg_supplier_unavailable")).toBe("");

    // Eltűnt termék: „nincs készleten”, nem törölve.
    expect(woo.findBySupplierSku("FAKE-MS-002")).toMatchObject({
      status: "publish",
      stock_quantity: 0,
      stock_status: "outofstock",
    });

    // Az update csak az eltérő mezőket küldi; nevet, kategóriát, akciós árat nem.
    const updates = woo.batchRequests[2]!.update;
    for (const update of updates) {
      expect(update).not.toHaveProperty("name");
      expect(update).not.toHaveProperty("categories");
      expect(update).not.toHaveProperty("sale_price");
    }
    expect(updates.find((update) => update.id === keyboardId)).toEqual({
      id: keyboardId,
      stock_quantity: 5,
      meta_data: [{ key: "_kg_supplier_sku", value: "FAKE-KB-001B" }],
    });
  });

  it("a hibás feed-sor nem tűnik el csendben, és a hozzá tartozó Woo-termékhez nem nyúl", async () => {
    const woo = setupWoo();
    await runSupplierFeedSync(payload, deps());

    const supplier = createFakeSupplierAdapter({
      catalog: fakeSupplierCatalog.filter((item) => item.supplierSku !== "FAKE-MS-002"),
      rejected: [{ rowRef: "17", supplierSku: "FAKE-MS-002", reason: "hiányzó ár" }],
    });
    const result = await runSupplierFeedSync(
      { ...payload, runKey: "run-2" },
      { ...deps(), supplier },
    );

    expect(result.rejected).toEqual([
      { rowRef: "17", supplierSku: "FAKE-MS-002", reason: "hiányzó ár" },
    ]);
    expect(result.markedMissing).toBe(0);
    expect(woo.findBySupplierSku("FAKE-MS-002")).toMatchObject({ stock_quantity: 40 });
  });

  it("üres feed meglévő termékekkel: SUPPLIER.FEED_INVALID, egyetlen Woo-írás nélkül", async () => {
    const woo = setupWoo();
    await runSupplierFeedSync(payload, deps());

    const error = await catchAppError(
      runSupplierFeedSync({ ...payload, runKey: "run-2" }, deps([])),
    );
    expect(error).toMatchObject({ code: "SUPPLIER.FEED_INVALID", retryable: false });
    expect(woo.batchRequests).toHaveLength(2);
  });

  it("a műveletek 50-es batchekben mennek, a lapozott listázás minden terméket lát", async () => {
    const woo = setupWoo();
    const big = bulkCatalog(150);
    const changed = vi.fn<NonNullable<SupplierFeedSyncDeps["onProductsChanged"]>>(async () => {});

    const first = await runSupplierFeedSync(payload, deps(big, { onProductsChanged: changed }));
    expect(first.created).toBe(150);
    expect(woo.batchRequests.map((request) => request.create.length)).toEqual([1, 50, 50, 49]);
    expect(changed.mock.calls.map(([ids, index]) => [ids.length, index])).toEqual([
      [1, 0],
      [50, 1],
      [50, 2],
      [49, 3],
    ]);

    const second = await runSupplierFeedSync({ ...payload, runKey: "run-2" }, deps(big));
    expect(second).toMatchObject({ created: 0, unchanged: 150 });
  });

  it("tétel-szintű Woo-hiba: a riportba kerül, a többi tétel lefut, a reindex hibája nem állítja meg", async () => {
    const woo = setupWoo({ failSkus: ["FAKE-MS-002"] });
    const result = await runSupplierFeedSync(
      payload,
      deps(fakeSupplierCatalog, {
        onProductsChanged: async () => {
          throw new Error("trigger nem elérhető");
        },
      }),
    );

    expect(result.created).toBe(5);
    expect(result.failed).toEqual([
      { supplierSku: "FAKE-MS-002", productId: null, code: "woocommerce_rest_invalid_product" },
    ]);
    expect(result.changeNotificationFailures).toBe(2);
    expect(woo.findBySupplierSku("FAKE-MS-002")).toBeUndefined();
  });

  it("Woo-kiesésnél újrapróbálható WOO.UNAVAILABLE, a titok a hibában sincs benne", async () => {
    const woo = setupWoo();
    woo.setUnavailable(true);

    const error = await catchAppError(runSupplierFeedSync(payload, deps()));
    expect(error).toMatchObject({ code: "WOO.UNAVAILABLE", retryable: true });
    expect(error.internalReason).not.toContain("cs_test_secret");
  });

  it("pricing vagy supplierSync blokk nélkül fail-closed, a beszállítót sem hívja", async () => {
    setupWoo();
    const fetchCatalog = vi.fn();
    const withoutPricing = { ...brand, pricing: undefined };
    const withoutSync = { ...brand, supplierSync: undefined };

    for (const [candidate, code] of [
      [withoutPricing, "PRICING.CONFIG_MISSING"],
      [withoutSync, "JOB.CONFIG_MISSING"],
    ] as const) {
      const error = await catchAppError(
        runSupplierFeedSync(payload, {
          ...deps(),
          supplier: { ...createFakeSupplierAdapter(), fetchCatalog },
          resolveBrand: () => candidate,
        }),
      );
      expect(error).toMatchObject({ code, retryable: false });
    }
    expect(fetchCatalog).not.toHaveBeenCalled();
  });

  it("nem HUF pénznemnél wooPriceDecimals nélkül nem indul (fail-closed)", async () => {
    setupWoo();
    const eur: Brand = { ...brand, currency: "EUR" };
    const error = await catchAppError(
      runSupplierFeedSync(payload, { ...deps(), resolveBrand: () => eur }),
    );
    expect(error).toMatchObject({ code: "JOB.CONFIG_MISSING", retryable: false });
    expect(error.internalReason).toMatch(/wooPriceDecimals/);
  });

  it("azonosító szerint növekvő (stabil) lapozás; pontosan 100 terméknél a 2. (üres) oldalon áll meg", async () => {
    const woo = setupWoo();
    await runSupplierFeedSync(payload, deps(bulkCatalog(100)));
    const pagesBefore = woo.listQueries.length;
    const second = await runSupplierFeedSync(
      { ...payload, runKey: "run-2" },
      deps(bulkCatalog(100)),
    );

    expect(second).toMatchObject({ created: 0, unchanged: 100 });
    expect(woo.listQueries.slice(pagesBefore).map((query) => query.get("page"))).toEqual([
      "1",
      "2",
    ]);
    for (const query of woo.listQueries) {
      expect(query.get("orderby")).toBe("id");
      expect(query.get("order")).toBe("asc");
      expect(query.get("status")).toBe("any");
    }
  });
});

describe("supplier-feed-sync integráció: duplikáció elleni védelem és retry", () => {
  it("ha a Woo nem adja vissza az _kg_* metát: CATALOG_SYNC.META_MISSING az első (próba) létrehozás után, további create nélkül", async () => {
    const woo = setupWoo({ stripUnderscoreMeta: true });

    const first = await catchAppError(runSupplierFeedSync(payload, deps()));
    expect(first).toMatchObject({ code: "CATALOG_SYNC.META_MISSING", retryable: false });
    expect(woo.products).toHaveLength(1);

    // A következő futás sem látja a metát: futásonként legfeljebb egy (próba) termék jön létre, és a futás riaszt.
    const second = await catchAppError(
      runSupplierFeedSync({ ...payload, runKey: "run-2" }, deps()),
    );
    expect(second.code).toBe("CATALOG_SYNC.META_MISSING");
    expect(woo.products).toHaveLength(2);
  });

  it("a 2. írási batch 503-mal elhasal: újrapróbálható, és a retry csak a hiányzót hozza létre", async () => {
    // 150 tétel: 1 (próba) + 50 + 50 + 49; a 3. batch-hívás (a 2. 50-es) 503.
    const woo = setupWoo({ failBatchOnCall: 3 });
    const catalog = bulkCatalog(150);

    const error = await catchAppError(runSupplierFeedSync(payload, deps(catalog)));
    expect(error).toMatchObject({ code: "WOO.UNAVAILABLE", retryable: true });
    expect(woo.products).toHaveLength(51);

    // A Trigger.dev retry ugyanazzal a payloaddal fut.
    const retry = await runSupplierFeedSync(payload, deps(catalog));
    expect(retry).toMatchObject({ created: 99, unchanged: 51 });
    expect(woo.products).toHaveLength(150);
    expect(new Set(supplierSkus(woo)).size).toBe(150);
  });

  it("az írás megtörtént, de a válasz elveszett: CATALOG_SYNC.WRITE_UNCERTAIN (nincs automatikus retry), a következő futás nem duplikál", async () => {
    const woo = setupWoo({ dropResponseOnBatchCall: 2 });

    const error = await catchAppError(runSupplierFeedSync(payload, deps()));
    expect(error).toMatchObject({ code: "CATALOG_SYNC.WRITE_UNCERTAIN", retryable: false });
    expect(woo.products).toHaveLength(6);

    const next = await runSupplierFeedSync({ ...payload, runKey: "run-2" }, deps());
    expect(next).toMatchObject({ created: 0, unchanged: 6 });
    expect(new Set(supplierSkus(woo)).size).toBe(6);
  });

  it("a batch-írás időtúllépése is bizonytalan kimenet (CATALOG_SYNC.WRITE_UNCERTAIN)", async () => {
    setupWoo();
    server.use(
      http.post(`${BASE_URL}/wp-json/wc/v3/products/batch`, async () => {
        await delay(500);
        return HttpResponse.json({ create: [], update: [], delete: [] });
      }),
    );

    const error = await catchAppError(
      runSupplierFeedSync(payload, {
        ...deps(),
        woo: createWooCatalogAdapterForBrand(brand, { env, batchTimeoutMs: 20 }),
      }),
    );
    expect(error).toMatchObject({ code: "CATALOG_SYNC.WRITE_UNCERTAIN", retryable: false });
  });

  it("a Woo 4xx elutasítása nem újrapróbálható (CATALOG_SYNC.WOO_REJECTED)", async () => {
    setupWoo();
    server.use(
      http.post(`${BASE_URL}/wp-json/wc/v3/products/batch`, () =>
        HttpResponse.json(
          { code: "woocommerce_rest_invalid_param", message: "Érvénytelen paraméter." },
          { status: 400 },
        ),
      ),
    );

    const error = await catchAppError(runSupplierFeedSync(payload, deps()));
    expect(error).toMatchObject({ code: "CATALOG_SYNC.WOO_REJECTED", retryable: false });
  });
});
