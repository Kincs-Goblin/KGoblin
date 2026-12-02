import { brands } from "@kg/brand-config";
import { describe, expect, it, vi } from "vitest";

import {
  createFakeSupplierAdapter,
  type FakeSupplierAdapter,
  type FakeSupplierScript,
} from "../../adapters/suppliers/fake";
import { isAppError, type AppError } from "../errors";
import { buildForwardOrderReference } from "../suppliers";
import {
  FORWARD_META,
  FORWARD_STATUS,
  forwardOrderToSupplier,
  parseForwardOrderPayload,
} from "./forward-order";
import {
  createFakeWooOrders,
  paidOrder,
  syncedProduct,
  wooProduct,
  type FakeWooOrders,
} from "./testing";

const gamer = brands[0]!;
const fixedNow = () => new Date("2026-12-02T09:30:00.000Z");
const reference = buildForwardOrderReference(gamer.id, 1001);

function setup(
  options: {
    script?: FakeSupplierScript;
    order?: ReturnType<typeof paidOrder>;
    products?: Parameters<typeof createFakeWooOrders>[1];
  } = {},
) {
  const woo = createFakeWooOrders(options.order ?? paidOrder(), options.products);
  const supplier = createFakeSupplierAdapter({ script: options.script, now: fixedNow });
  const placeOrder = vi.spyOn(supplier, "placeOrder");
  const getOrderStatus = vi.spyOn(supplier, "getOrderStatus");
  const run = (manualRetry?: boolean, overrides: { supplier?: FakeSupplierAdapter } = {}) =>
    forwardOrderToSupplier(
      { brand: gamer, orderId: 1001, manualRetry },
      { woo, supplier: overrides.supplier ?? supplier, supplierName: "fake", now: fixedNow },
    );
  return { woo, supplier, placeOrder, getOrderStatus, run };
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

function withStatus(woo: FakeWooOrders, status: string) {
  return woo.updateOrder(1001, { meta_data: [{ key: FORWARD_META.status, value: status }] });
}

describe("forward-order: idempotens továbbítás", () => {
  it("dupla webhook (két futás ugyanarra a rendelésre) → egy továbbítás", async () => {
    const { supplier, placeOrder, run } = setup();

    const first = await run();
    const second = await run();

    expect(first).toEqual({
      brandId: "gamer",
      orderId: 1001,
      orderReference: reference,
      supplierOrderId: "FAKE-000001",
      outcome: "forwarded",
    });
    expect(second).toMatchObject({ supplierOrderId: "FAKE-000001", outcome: "already_forwarded" });
    expect(placeOrder).toHaveBeenCalledTimes(1);
    expect(supplier.listOrders()).toHaveLength(1);
    expect(placeOrder.mock.calls[0]![0]).toMatchObject({
      orderReference: reference,
      lines: [{ supplierSku: "FAKE-KB-001", quantity: 1 }],
    });
  });

  it("a beszállítói azonosító és a továbbítás ideje a Woo-metába, megjegyzés az adminnak", async () => {
    const { woo, run } = setup();

    await run();

    expect(woo.meta(FORWARD_META.supplierOrderId)).toBe("FAKE-000001");
    expect(woo.meta(FORWARD_META.forwardedAt)).toBe("2026-12-02T09:30:00.000Z");
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.forwarded);
    expect(woo.notes).toEqual([
      `Rendelés továbbítva a beszállítónak. Beszállítói azonosító: FAKE-000001 (hivatkozás: ${reference}).`,
    ]);
  });
});

describe("forward-order: bizonytalan kimenet", () => {
  it("időtúllépés küldés után → forward_uncertain, riasztó (nem újrapróbálható) hiba, és nincs második hívás", async () => {
    const { woo, supplier, placeOrder, getOrderStatus, run } = setup({
      script: { placeOrder: ["timeout_after_send"] },
    });

    const error = await catchAppError(run());
    expect(error.code).toBe("SUPPLIER.ORDER_FORWARD_UNCERTAIN");
    expect(error.retryable).toBe(false);
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);
    expect(woo.meta(FORWARD_META.supplierOrderId)).toBeUndefined();
    expect(woo.notes.at(-1)).toContain("az eredmény bizonytalan");

    // Újabb webhook vagy futás ugyanarra a rendelésre: a beszállító nem kap második hívást.
    const again = await catchAppError(run());
    expect(again.code).toBe("SUPPLIER.ORDER_FORWARD_UNCERTAIN");
    expect(placeOrder).toHaveBeenCalledTimes(1);
    expect(getOrderStatus).not.toHaveBeenCalled();
    // A fake-nél a rendelés valójában létrejött: pontosan ezért nem szabad vakon újraküldeni.
    expect(supplier.listOrders()).toHaveLength(1);
  });

  it("váratlan (nem AppError) hiba a placeOrder közben szintén bizonytalan", async () => {
    const { woo, supplier, run } = setup();
    vi.spyOn(supplier, "placeOrder").mockRejectedValueOnce(new TypeError("socket hang up"));

    const error = await catchAppError(run());
    expect(error.code).toBe("SUPPLIER.ORDER_FORWARD_UNCERTAIN");
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);
  });

  it("félbeszakadt korábbi kísérlet (forward_pending) → bizonytalan, beszállítói hívás nélkül", async () => {
    const { woo, placeOrder, run } = setup();
    await withStatus(woo, FORWARD_STATUS.pending);

    const error = await catchAppError(run());
    expect(error.code).toBe("SUPPLIER.ORDER_FORWARD_UNCERTAIN");
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it("ha az azonosító rögzítése elbukik, FORWARD.RECORD_FAILED, és a következő futás sem küld újra", async () => {
    const { woo, placeOrder, run } = setup();
    const updateOrder = woo.updateOrder.bind(woo);
    let calls = 0;
    woo.updateOrder = async (id, input) => {
      calls += 1;
      // 1.: forward_pending jelölés; 2.: a beszállítói azonosító rögzítése elbukik.
      if (calls === 2) woo.failNextUpdates(1);
      return updateOrder(id, input);
    };

    const error = await catchAppError(run());
    expect(error.code).toBe("FORWARD.RECORD_FAILED");
    expect(error.retryable).toBe(false);
    expect(error.internalReason).toContain("FAKE-000001");
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.pending);

    const again = await catchAppError(run());
    expect(again.code).toBe("SUPPLIER.ORDER_FORWARD_UNCERTAIN");
    expect(placeOrder).toHaveBeenCalledTimes(1);
  });
});

describe("forward-order: biztosan meg nem történt küldés és elutasítás", () => {
  it("kapcsolódási hiba küldés előtt → újrapróbálható hiba, forward_not_sent, a következő kísérlet továbbít", async () => {
    const { woo, supplier, placeOrder, run } = setup({
      script: { placeOrder: ["timeout_before_send"] },
    });

    const error = await catchAppError(run());
    expect(error.code).toBe("SUPPLIER.UNAVAILABLE");
    expect(error.retryable).toBe(true);
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.notSent);

    // A Trigger.dev backoff utáni újrapróbája:
    await expect(run()).resolves.toMatchObject({ outcome: "forwarded" });
    expect(placeOrder).toHaveBeenCalledTimes(2);
    expect(supplier.listOrders()).toHaveLength(1);
  });

  it("ha a forward_pending jelölés nem írható, a beszállító nem kap hívást (újrapróbálható Woo-hiba)", async () => {
    const { woo, placeOrder, run } = setup();
    woo.failNextUpdates(1);

    const error = await catchAppError(run());
    expect(error.code).toBe("WOO.UNAVAILABLE");
    expect(error.retryable).toBe(true);
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it("elutasításnál forward_rejected és megjegyzés; automatikus futás nem küldi újra", async () => {
    const { woo, placeOrder, run } = setup({ script: { placeOrder: ["rejected"] } });

    const error = await catchAppError(run());
    expect(error.code).toBe("SUPPLIER.ORDER_REJECTED");
    expect(error.retryable).toBe(false);
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.rejected);
    expect(woo.notes.at(-1)).toContain("elutasította");

    await expect(run()).rejects.toMatchObject({ code: "SUPPLIER.ORDER_REJECTED" });
    expect(placeOrder).toHaveBeenCalledTimes(1);
  });
});

describe("forward-order: fail-closed bemenet", () => {
  it("nem fizetett (processing) rendelést nem továbbít", async () => {
    const { placeOrder, run } = setup({ order: paidOrder({ status: "pending" }) });
    await expect(run()).rejects.toMatchObject({ code: "FORWARD.ORDER_NOT_PAID", retryable: false });
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it("nem létező rendelésre FORWARD.ORDER_NOT_FOUND", async () => {
    const woo = createFakeWooOrders(paidOrder());
    const supplier = createFakeSupplierAdapter();
    await expect(
      forwardOrderToSupplier(
        { brand: gamer, orderId: 999 },
        { woo, supplier, supplierName: "fake" },
      ),
    ).rejects.toMatchObject({ code: "FORWARD.ORDER_NOT_FOUND" });
  });

  it("SKU nélküli tételnél nem továbbít semmit (nincs részleges továbbítás), és címadat nélküli megjegyzést ír", async () => {
    const { woo, placeOrder, run } = setup({
      order: paidOrder({
        line_items: [
          { id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: "FAKE-KB-001" },
          { id: 2, product_id: 11, variation_id: 0, quantity: 1, sku: "" },
        ],
      }),
    });

    const error = await catchAppError(run());
    expect(error.code).toBe("FORWARD.ORDER_INVALID");
    expect(error.internalReason).toBe("hiányzó SKU (tétel: 2)");
    expect(placeOrder).not.toHaveBeenCalled();
    expect(woo.meta(FORWARD_META.status)).toBeUndefined();
    expect(woo.notes.at(-1)).toContain("hiányzó SKU (tétel: 2)");
    expect(woo.notes.join(" ")).not.toContain("Fő utca");
  });

  it("a payload brandjét és rendelés-azonosítóját validálja", () => {
    expect(() => parseForwardOrderPayload({ brandId: "Gamer", orderId: 1 })).toThrow(
      expect.objectContaining({ code: "BRAND.UNKNOWN_ID" }),
    );
    expect(() => parseForwardOrderPayload({ brandId: "gamer", orderId: "1" })).toThrow(
      expect.objectContaining({ code: "JOB.INVALID_PAYLOAD" }),
    );
    expect(parseForwardOrderPayload({ brandId: "gamer", orderId: 7 }).brand.id).toBe("gamer");
  });
});

describe("forward-order: kézi újraküldés (runbook)", () => {
  it("bizonytalan állapotból előbb a hivatkozással keres: ha a beszállítónál megvan, csak rögzíti", async () => {
    const { woo, supplier, placeOrder, run } = setup({
      script: { placeOrder: ["timeout_after_send"] },
    });
    await catchAppError(run());

    const result = await run(true);
    expect(result).toMatchObject({ supplierOrderId: "FAKE-000001", outcome: "recovered" });
    expect(placeOrder).toHaveBeenCalledTimes(1);
    expect(supplier.listOrders()).toHaveLength(1);
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.forwarded);
    expect(woo.meta(FORWARD_META.supplierOrderId)).toBe("FAKE-000001");
  });

  it("bizonytalan állapotból, ha a beszállító nem ismeri a hivatkozást, újraküldi", async () => {
    const { woo, run } = setup();
    await withStatus(woo, FORWARD_STATUS.uncertain);
    const freshSupplier = createFakeSupplierAdapter({ now: fixedNow });

    await expect(run(true, { supplier: freshSupplier })).resolves.toMatchObject({
      outcome: "forwarded",
    });
    expect(freshSupplier.listOrders()).toHaveLength(1);
  });

  it("ha a hivatkozásos keresés sem ad egyértelmű választ, nem küld, és bizonytalan marad", async () => {
    const { woo, placeOrder, run } = setup({ script: { getOrderStatus: ["timeout_after_send"] } });
    await withStatus(woo, FORWARD_STATUS.uncertain);

    await expect(run(true)).rejects.toMatchObject({
      code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN",
      retryable: false,
    });
    expect(placeOrder).not.toHaveBeenCalled();
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);
  });

  it("már továbbított rendelésnél a kézi újraküldés sem hívja a beszállítót", async () => {
    const { placeOrder, run } = setup();
    await run();
    await expect(run(true)).resolves.toMatchObject({ outcome: "already_forwarded" });
    expect(placeOrder).toHaveBeenCalledTimes(1);
  });
});

describe("forward-order: beszállítói SKU a termék metájából (KG-70)", () => {
  it("a termékeket egy include-kéréssel kéri le, és a _kg_supplier_sku-t küldi, nem a Woo-SKU-t", async () => {
    const { woo, placeOrder, run } = setup({
      order: paidOrder({
        line_items: [
          { id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: "WOO-10" },
          { id: 2, product_id: 11, variation_id: 0, quantity: 2, sku: "WOO-11" },
        ],
      }),
      products: [syncedProduct(10, "FAKE-KB-001"), syncedProduct(11, "FAKE-MS-002")],
    });
    const listProducts = vi.spyOn(woo, "listProducts");

    await expect(run()).resolves.toMatchObject({ outcome: "forwarded" });
    expect(listProducts).toHaveBeenCalledExactlyOnceWith({
      include: [10, 11],
      perPage: 2,
      status: "any",
    });
    expect(placeOrder.mock.calls[0]![0].lines).toEqual([
      { supplierSku: "FAKE-KB-001", quantity: 1 },
      { supplierSku: "FAKE-MS-002", quantity: 2 },
    ]);
  });

  it("beszállítói meta nélküli terméknél a tétel Woo-SKU-ja a tartalék", async () => {
    const { placeOrder, run } = setup({
      order: paidOrder({
        line_items: [{ id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: "FAKE-MS-002" }],
      }),
      products: [wooProduct(10)],
    });

    await expect(run()).resolves.toMatchObject({ outcome: "forwarded" });
    expect(placeOrder.mock.calls[0]![0].lines).toEqual([
      { supplierSku: "FAKE-MS-002", quantity: 1 },
    ]);
  });

  it("más beszállító terméke esetén FORWARD.ORDER_INVALID, beszállítói hívás és pending jelölés nélkül", async () => {
    const { woo, placeOrder, run } = setup({
      products: [syncedProduct(10, "FAKE-KB-001", "masik-beszallito")],
    });

    const error = await catchAppError(run());
    expect(error.code).toBe("FORWARD.ORDER_INVALID");
    expect(error.internalReason).toBe(
      "más beszállító terméke (tétel: 1, beszállító: masik-beszallito)",
    );
    expect(placeOrder).not.toHaveBeenCalled();
    expect(woo.meta(FORWARD_META.status)).toBeUndefined();
  });

  it("sem meta, sem Woo-SKU: FORWARD.ORDER_INVALID", async () => {
    const { placeOrder, run } = setup({
      order: paidOrder({
        line_items: [{ id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: null }],
      }),
      products: [wooProduct(10)],
    });

    await expect(run()).rejects.toMatchObject({
      code: "FORWARD.ORDER_INVALID",
      internalReason: "hiányzó SKU (tétel: 1)",
    });
    expect(placeOrder).not.toHaveBeenCalled();
  });
});

describe("forward-order: review-javítások", () => {
  it("lezárt (cancelled, refunded, failed) rendelést riasztás nélkül kihagy", async () => {
    for (const status of ["cancelled", "refunded", "failed"]) {
      const { placeOrder, run } = setup({ order: paidOrder({ status }) });
      await expect(run()).resolves.toMatchObject({
        outcome: "skipped_closed",
        supplierOrderId: null,
      });
      expect(placeOrder).not.toHaveBeenCalled();
    }
  });

  it("a forward_not_sent jelölést egy átmeneti Woo-hiba után újra megpróbálja (a következő kísérlet továbbíthat)", async () => {
    const { woo, placeOrder, run } = setup({ script: { placeOrder: ["timeout_before_send"] } });
    const updateOrder = woo.updateOrder.bind(woo);
    let calls = 0;
    woo.updateOrder = async (id, input) => {
      calls += 1;
      // 1.: forward_pending; 2.: az első forward_not_sent írás elbukik, a 3. sikerül.
      if (calls === 2) woo.failNextUpdates(1);
      return updateOrder(id, input);
    };

    await expect(run()).rejects.toMatchObject({ code: "SUPPLIER.UNAVAILABLE", retryable: true });
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.notSent);

    await expect(run()).resolves.toMatchObject({ outcome: "forwarded" });
    expect(placeOrder).toHaveBeenCalledTimes(2);
  });

  it("kézi újraküldésnél forward_not_sent állapotból is előbb keres: ha megvan, nem küld újra", async () => {
    const { woo, supplier, placeOrder, run } = setup();
    await supplier.placeOrder({
      orderReference: reference,
      lines: [{ supplierSku: "FAKE-KB-001", quantity: 1 }],
      shippingAddress: {
        name: "Teszt Elek",
        addressLine1: "Fő utca 1.",
        postcode: "1011",
        city: "Budapest",
        country: "HU",
      },
    });
    placeOrder.mockClear();
    await withStatus(woo, FORWARD_STATUS.notSent);

    await expect(run(true)).resolves.toMatchObject({
      outcome: "recovered",
      supplierOrderId: "FAKE-000001",
    });
    expect(placeOrder).not.toHaveBeenCalled();
    expect(supplier.listOrders()).toHaveLength(1);
  });
});

describe("forward-order: kézi keresés és rögzítés (re-review R1, R2, R6)", () => {
  const knownOrder = {
    orderReference: reference,
    lines: [{ supplierSku: "FAKE-KB-001", quantity: 1 }],
    shippingAddress: {
      name: "Teszt Elek",
      addressLine1: "Fő utca 1.",
      postcode: "1011",
      city: "Budapest",
      country: "HU",
    },
  };

  for (const initial of [undefined, FORWARD_STATUS.notSent]) {
    it(`R1: kézi futás ${initial ?? "állapot nélküli"} rendelésen, újrapróbálható keresési hibával → bizonytalan, és a következő automatikus futás sem küld`, async () => {
      const { woo, placeOrder, run } = setup({
        script: { getOrderStatus: ["timeout_before_send"] },
      });
      if (initial) await withStatus(woo, initial);

      await expect(run(true)).rejects.toMatchObject({
        code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN",
        retryable: false,
      });
      expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);

      // A Trigger.dev-újrapróba vagy egy későbbi webhook már nem kézi futás.
      await expect(run()).rejects.toMatchObject({ code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN" });
      expect(placeOrder).not.toHaveBeenCalled();
    });
  }

  it("R1: ha a bizonytalan jelölés is elbukik, a keresés előtti forward_pending miatt sem küld automatikus futás", async () => {
    const { woo, placeOrder, run } = setup({ script: { getOrderStatus: ["timeout_before_send"] } });
    const updateOrder = woo.updateOrder.bind(woo);
    let calls = 0;
    woo.updateOrder = async (id, input) => {
      calls += 1;
      // 1.: forward_pending (a keresés előtt); 2.: a forward_uncertain jelölés elbukik.
      if (calls === 2) woo.failNextUpdates(1);
      return updateOrder(id, input);
    };

    await expect(run(true)).rejects.toMatchObject({ code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN" });
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.pending);

    await expect(run()).rejects.toMatchObject({ code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN" });
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it("R2: megtalált rendelés, de a rögzítés elbukik → a következő automatikus futás nem küld újra", async () => {
    const { woo, supplier, placeOrder, run } = setup();
    await supplier.placeOrder(knownOrder);
    placeOrder.mockClear();
    const updateOrder = woo.updateOrder.bind(woo);
    let calls = 0;
    woo.updateOrder = async (id, input) => {
      calls += 1;
      // 1.: forward_pending; 2.: a megtalált azonosító rögzítése elbukik.
      if (calls === 2) woo.failNextUpdates(1);
      return updateOrder(id, input);
    };

    await expect(run(true)).rejects.toMatchObject({
      code: "FORWARD.RECORD_FAILED",
      retryable: false,
    });
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.pending);

    await expect(run()).rejects.toMatchObject({ code: "SUPPLIER.ORDER_FORWARD_UNCERTAIN" });
    expect(placeOrder).not.toHaveBeenCalled();
    expect(supplier.listOrders()).toHaveLength(1);
  });

  it("R6: 100-nál több termék-azonosítót 100-as csomagokban kér le, ismétlődés nélkül", async () => {
    const ids = Array.from({ length: 101 }, (_, index) => 2000 + index);
    const { woo, run } = setup({
      order: paidOrder({
        line_items: [...ids, ids[0]!].map((productId, index) => ({
          id: index + 1,
          product_id: productId,
          variation_id: 0,
          quantity: 1,
          sku: "FAKE-KB-001",
        })),
      }),
      products: [],
    });
    const listProducts = vi.spyOn(woo, "listProducts");

    // Egy SKU-ra összevonva 102 db: a fake készlete kevés, de a csomagolás a küldés előtt dől el.
    await run().catch(() => undefined);
    expect(listProducts).toHaveBeenCalledTimes(2);
    expect(listProducts.mock.calls[0]![0]).toEqual({
      include: ids.slice(0, 100),
      perPage: 100,
      status: "any",
    });
    expect(listProducts.mock.calls[1]![0]).toEqual({
      include: [ids[100]],
      perPage: 1,
      status: "any",
    });
  });
});
