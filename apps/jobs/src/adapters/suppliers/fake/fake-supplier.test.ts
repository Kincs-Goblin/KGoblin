import { describe, expect, it } from "vitest";

import { isAppError, type AppError, type JobErrorCode } from "../../../domain/errors";
import {
  buildForwardOrderReference,
  isSupplierOperationError,
  supplierCatalogItemSchema,
  type SupplierOperation,
  type SupplierOrderRequest,
} from "../../../domain/suppliers";
import { createSupplierAdapterFromEnv } from "../index";
import { createFakeSupplierAdapter, type FakeSupplierScript } from "./index";

const fixedNow = () => new Date("2026-12-01T10:00:00.000Z");

function orderRequest(orderId: number, lines = [{ supplierSku: "FAKE-KB-001", quantity: 1 }]) {
  return {
    orderReference: buildForwardOrderReference("gamer", orderId),
    lines,
    shippingAddress: {
      name: "Teszt Elek",
      addressLine1: "Fő utca 1.",
      postcode: "1011",
      city: "Budapest",
      country: "HU",
    },
  } satisfies SupplierOrderRequest;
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

describe("fake beszállító: katalógus", () => {
  it("determinisztikus: két példány ugyanazt adja, és minden tétel megfelel a domain-sémának", async () => {
    const first = await createFakeSupplierAdapter({ now: fixedNow }).fetchCatalog();
    const second = await createFakeSupplierAdapter({ now: fixedNow }).fetchCatalog();

    expect(first).toEqual(second);
    expect(first.fetchedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(first.rejected).toEqual([]);
    expect(first.items.length).toBeGreaterThan(0);
    for (const item of first.items) expect(supplierCatalogItemSchema.parse(item)).toEqual(item);

    const skus = first.items.map((item) => item.supplierSku);
    expect(new Set(skus).size).toBe(skus.length);
    // Lefedi a peremeseteket: hiányzó EAN, nulla és ismeretlen készlet.
    expect(first.items.some((item) => item.ean === null)).toBe(true);
    expect(first.items.some((item) => item.stockQuantity === 0)).toBe(true);
    expect(first.items.some((item) => item.stockQuantity === null)).toBe(true);
  });

  it("a visszaadott katalógus módosítása nem hat a fake állapotára", async () => {
    const adapter = createFakeSupplierAdapter();
    const catalog = await adapter.fetchCatalog();
    catalog.items[0]!.stockQuantity = 999;
    expect((await adapter.fetchCatalog()).items[0]!.stockQuantity).toBe(25);
  });

  it("a beállított hibás sorokat a rejected listában adja vissza", async () => {
    const rejected = [{ rowRef: "17", supplierSku: "BROKEN-1", reason: "hiányzó ár" }];
    const catalog = await createFakeSupplierAdapter({ rejected }).fetchCatalog();
    expect(catalog.rejected).toEqual(rejected);
  });
});

type FaultCase = {
  operation: SupplierOperation;
  script: FakeSupplierScript;
  code: JobErrorCode;
  retryable: boolean;
  ordersCreated: number;
};

const faultCases: Array<[string, FaultCase]> = [
  [
    "fetchCatalog időtúllépés küldés előtt",
    {
      operation: "fetchCatalog",
      script: { fetchCatalog: ["timeout_before_send"] },
      code: "SUPPLIER.UNAVAILABLE",
      retryable: true,
      ordersCreated: 0,
    },
  ],
  [
    "fetchCatalog időtúllépés küldés után",
    {
      operation: "fetchCatalog",
      script: { fetchCatalog: ["timeout_after_send"] },
      code: "SUPPLIER.UNAVAILABLE",
      retryable: true,
      ordersCreated: 0,
    },
  ],
  [
    "fetchCatalog sémahibás feed",
    {
      operation: "fetchCatalog",
      script: { fetchCatalog: ["invalid_response"] },
      code: "SUPPLIER.FEED_INVALID",
      retryable: false,
      ordersCreated: 0,
    },
  ],
  [
    "placeOrder időtúllépés küldés előtt: nem jön létre rendelés",
    {
      operation: "placeOrder",
      script: { placeOrder: ["timeout_before_send"] },
      code: "SUPPLIER.UNAVAILABLE",
      retryable: true,
      ordersCreated: 0,
    },
  ],
  [
    "placeOrder időtúllépés küldés után: a rendelés létrejött, a kimenet bizonytalan",
    {
      operation: "placeOrder",
      script: { placeOrder: ["timeout_after_send"] },
      code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN",
      retryable: false,
      ordersCreated: 1,
    },
  ],
  [
    "placeOrder elutasítás",
    {
      operation: "placeOrder",
      script: { placeOrder: ["rejected"] },
      code: "SUPPLIER.ORDER_REJECTED",
      retryable: false,
      ordersCreated: 0,
    },
  ],
  [
    "getOrderStatus időtúllépés küldés előtt",
    {
      operation: "getOrderStatus",
      script: { getOrderStatus: ["timeout_before_send"] },
      code: "SUPPLIER.UNAVAILABLE",
      retryable: true,
      ordersCreated: 0,
    },
  ],
  [
    "getOrderStatus időtúllépés küldés után",
    {
      operation: "getOrderStatus",
      script: { getOrderStatus: ["timeout_after_send"] },
      code: "SUPPLIER.UNAVAILABLE",
      retryable: true,
      ordersCreated: 0,
    },
  ],
  [
    "getOrderStatus értelmezhetetlen válasz",
    {
      operation: "getOrderStatus",
      script: { getOrderStatus: ["invalid_response"] },
      code: "SUPPLIER.INVALID_RESPONSE",
      retryable: true,
      ordersCreated: 0,
    },
  ],
];

describe("fake beszállító: konfigurálható hibák", () => {
  it.each(faultCases)(
    "%s",
    async (_case, { operation, script, code, retryable, ordersCreated }) => {
      const adapter = createFakeSupplierAdapter({ script, now: fixedNow });
      const call = {
        fetchCatalog: () => adapter.fetchCatalog(),
        placeOrder: () => adapter.placeOrder(orderRequest(1001)),
        getOrderStatus: () =>
          adapter.getOrderStatus({ orderReference: buildForwardOrderReference("gamer", 1001) }),
      }[operation];

      const error = await catchAppError(call());
      expect(error.code).toBe(code);
      expect(error.retryable).toBe(retryable);
      expect(isSupplierOperationError(error, operation)).toBe(true);
      expect(adapter.listOrders()).toHaveLength(ordersCreated);

      // A szkript elfogyott: a következő hívás a normál működés (ismeretlen rendelésnél NOT_FOUND).
      if (operation === "getOrderStatus") {
        expect((await catchAppError(call())).code).toBe("SUPPLIER.ORDER_NOT_FOUND");
      } else {
        await expect(call()).resolves.toBeDefined();
      }
    },
  );
});

describe("fake beszállító: rendelés", () => {
  it("sorszámos azonosítóval, accepted státusszal ad le rendelést", async () => {
    const adapter = createFakeSupplierAdapter({ now: fixedNow });
    const first = await adapter.placeOrder(orderRequest(1001));
    const second = await adapter.placeOrder(orderRequest(1002));

    expect(first).toEqual({
      supplierOrderId: "FAKE-000001",
      orderReference: "forward-order:gamer:1001",
      status: "accepted",
      duplicate: false,
    });
    expect(second.supplierOrderId).toBe("FAKE-000002");
  });

  it("bizonytalan kimenet után a rendelés a hivatkozással megtalálható, és ugyanarra a hivatkozásra nincs második rendelés", async () => {
    const adapter = createFakeSupplierAdapter({
      script: { placeOrder: ["timeout_after_send"] },
      now: fixedNow,
    });
    const request = orderRequest(1001);

    expect((await catchAppError(adapter.placeOrder(request))).code).toBe(
      "SUPPLIER.ORDER_FORWARD_UNCERTAIN",
    );
    const status = await adapter.getOrderStatus({ orderReference: request.orderReference });
    expect(status).toMatchObject({ supplierOrderId: "FAKE-000001", status: "accepted" });

    const replay = await adapter.placeOrder(request);
    expect(replay).toEqual({
      supplierOrderId: "FAKE-000001",
      orderReference: request.orderReference,
      status: "accepted",
      duplicate: true,
    });
    expect(adapter.listOrders()).toHaveLength(1);
  });

  it.each<[string, SupplierOrderRequest["lines"]]>([
    ["ismeretlen SKU", [{ supplierSku: "NINCS-ILYEN", quantity: 1 }]],
    ["nulla készlet", [{ supplierSku: "FAKE-PD-004", quantity: 1 }]],
    ["a készletnél több", [{ supplierSku: "FAKE-HS-003", quantity: 4 }]],
  ])("%s → SUPPLIER.ORDER_REJECTED, rendelés nélkül", async (_case, lines) => {
    const adapter = createFakeSupplierAdapter();
    const error = await catchAppError(adapter.placeOrder(orderRequest(1001, lines)));
    expect(error.code).toBe("SUPPLIER.ORDER_REJECTED");
    expect(adapter.listOrders()).toEqual([]);
  });

  it("ismeretlen készletnél (null) nem utasít el", async () => {
    const adapter = createFakeSupplierAdapter();
    const placement = await adapter.placeOrder(
      orderRequest(1001, [{ supplierSku: "FAKE-DC-005", quantity: 50 }]),
    );
    expect(placement.duplicate).toBe(false);
  });

  it("érvénytelen rendelésnél JOB.INVALID_PAYLOAD-ot dob, és nem fogyasztja a szkriptet", async () => {
    const adapter = createFakeSupplierAdapter({ script: { placeOrder: ["rejected"] } });
    const invalid = { ...orderRequest(1001), orderReference: "1001" };

    expect((await catchAppError(adapter.placeOrder(invalid))).code).toBe("JOB.INVALID_PAYLOAD");
    expect((await catchAppError(adapter.placeOrder(orderRequest(1001)))).code).toBe(
      "SUPPLIER.ORDER_REJECTED",
    );
  });
});

describe("fake beszállító: státusz", () => {
  it("visszaadja a szimulált feladást csomagkövetéssel", async () => {
    let clock = new Date("2026-12-01T10:00:00.000Z");
    const adapter = createFakeSupplierAdapter({ now: () => clock });
    const placement = await adapter.placeOrder(orderRequest(1001));

    clock = new Date("2026-12-02T08:30:00.000Z");
    const tracking = { carrier: "FakePost", trackingNumber: "FP123", trackingUrl: null };
    adapter.advanceOrder(placement.orderReference, { status: "shipped", tracking });

    const status = await adapter.getOrderStatus({
      orderReference: placement.orderReference,
      supplierOrderId: placement.supplierOrderId,
    });
    expect(status).toEqual({
      supplierOrderId: "FAKE-000001",
      orderReference: "forward-order:gamer:1001",
      status: "shipped",
      tracking,
      updatedAt: "2026-12-02T08:30:00.000Z",
    });

    // A visszaadott objektum másolat.
    status.tracking!.trackingNumber = "MODOSITVA";
    const again = await adapter.getOrderStatus({ orderReference: placement.orderReference });
    expect(again.tracking?.trackingNumber).toBe("FP123");
  });

  it.each<[string, { orderReference: string; supplierOrderId?: string }]>([
    ["ismeretlen hivatkozás", { orderReference: "forward-order:gamer:9999" }],
    [
      "eltérő beszállítói azonosító",
      { orderReference: "forward-order:gamer:1001", supplierOrderId: "FAKE-999999" },
    ],
  ])("%s → SUPPLIER.ORDER_NOT_FOUND", async (_case, lookup) => {
    const adapter = createFakeSupplierAdapter();
    await adapter.placeOrder(orderRequest(1001));
    const error = await catchAppError(adapter.getOrderStatus(lookup));
    expect(error.code).toBe("SUPPLIER.ORDER_NOT_FOUND");
    expect(error.retryable).toBe(false);
  });

  it("ismeretlen rendelés léptetése SUPPLIER.ORDER_NOT_FOUND", () => {
    const adapter = createFakeSupplierAdapter();
    expect(() => adapter.advanceOrder("forward-order:gamer:1", { status: "shipped" })).toThrowError(
      expect.objectContaining({ code: "SUPPLIER.ORDER_NOT_FOUND" }),
    );
  });
});

describe("beszállítói adapter kiválasztása", () => {
  it("üres környezetben (lokálisan, tesztben) a fake-et adja", async () => {
    const adapter = createSupplierAdapterFromEnv({ NODE_ENV: "test" });
    const catalog = await adapter.fetchCatalog();
    expect(catalog.items.every((item) => item.supplierSku.startsWith("FAKE-"))).toBe(true);
  });

  it.each<[string, NodeJS.ProcessEnv]>([
    ["élesben", { NODE_ENV: "production" }],
    ["NODE_ENV nélkül", {}],
  ])("hiányzó SUPPLIER_ADAPTER %s → JOB.CONFIG_MISSING, nincs csendes fake", (_case, env) => {
    expect(() => createSupplierAdapterFromEnv(env)).toThrowError(
      expect.objectContaining({ code: "JOB.CONFIG_MISSING" }),
    );
  });
});
