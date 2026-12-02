import { getBrandById, type Brand } from "@kg/brand-config";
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
    expect(woo.batchRequests).toHaveLength(1);
    expect(changed).toHaveBeenCalledWith(result.changedProductIds, 0);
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
    expect(woo.batchRequests).toHaveLength(1);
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
    const updates = woo.batchRequests[1]!.update;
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
    expect(woo.batchRequests).toHaveLength(1);
  });

  it("100-nál több művelet több batchben megy, a lapozott listázás minden terméket lát", async () => {
    const woo = setupWoo();
    const big: SupplierCatalogItem[] = Array.from({ length: 150 }, (_, index) => ({
      supplierSku: `BULK-${String(index).padStart(3, "0")}`,
      ean: null,
      name: `Tömeges termék ${index}`,
      costPriceMinor: 1000 + index,
      currency: "HUF",
      stockQuantity: 5,
      category: "mice",
      attributes: {},
    }));
    const changed = vi.fn<NonNullable<SupplierFeedSyncDeps["onProductsChanged"]>>(async () => {});

    const first = await runSupplierFeedSync(payload, deps(big, { onProductsChanged: changed }));
    expect(first.created).toBe(150);
    expect(woo.batchRequests.map((request) => request.create.length)).toEqual([100, 50]);
    expect(changed.mock.calls.map(([ids, index]) => [ids.length, index])).toEqual([
      [100, 0],
      [50, 1],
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
    expect(result.changeNotificationFailures).toBe(1);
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
});
