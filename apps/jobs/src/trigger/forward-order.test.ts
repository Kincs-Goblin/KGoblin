import { AbortTaskRunError } from "@trigger.dev/sdk";
import { describe, expect, it, vi } from "vitest";

import { createFakeSupplierAdapter, type FakeSupplierScript } from "../adapters/suppliers/fake";
import { isAppError } from "../domain/errors";
import { FORWARD_META, FORWARD_STATUS } from "../domain/orders";
import { createFakeWooOrders, paidOrder } from "../domain/orders/testing";
import {
  buildForwardOrderConcurrencyKey,
  FORWARD_ORDER_CONCURRENCY,
  forwardOrderTask,
  runForwardOrderTask,
} from "./forward-order";

function runtime(script?: FakeSupplierScript) {
  const woo = createFakeWooOrders(paidOrder());
  const supplier = createFakeSupplierAdapter({ script });
  return {
    woo,
    supplier,
    runtime: { createWoo: () => woo, createSupplier: () => ({ supplier, name: "fake" }) },
  };
}

describe("forward-order task", () => {
  it("forward-order azonosítóval, rendelésenként és összesen is sorosítva fut", () => {
    expect(forwardOrderTask.id).toBe("forward-order");
    expect(FORWARD_ORDER_CONCURRENCY).toEqual({ perKey: 1, total: 1 });
    expect(buildForwardOrderConcurrencyKey("gamer", 1001)).toBe("gamer:1001");
  });

  it("sikeres továbbításnál a domain eredményét adja vissza", async () => {
    const { runtime: rt } = runtime();
    await expect(
      runForwardOrderTask({ brandId: "gamer", orderId: 1001 }, rt),
    ).resolves.toMatchObject({ outcome: "forwarded", supplierOrderId: "FAKE-000001" });
  });

  it("bizonytalan kimenetnél AbortTaskRunError (nincs Trigger.dev-újrapróba, az onFailure riaszt)", async () => {
    const { runtime: rt, supplier } = runtime({ placeOrder: ["timeout_after_send"] });

    const error = await runForwardOrderTask({ brandId: "gamer", orderId: 1001 }, rt).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[SUPPLIER\.ORDER_FORWARD_UNCERTAIN\] /);
    expect(supplier.listOrders()).toHaveLength(1);
  });

  it("küldés előtti kapcsolódási hibánál az újrapróbálható AppError megy tovább (Trigger.dev backoff)", async () => {
    const { runtime: rt } = runtime({ placeOrder: ["timeout_before_send"] });

    const error = await runForwardOrderTask({ brandId: "gamer", orderId: 1001 }, rt).catch(
      (caught: unknown) => caught,
    );
    expect(error).not.toBeInstanceOf(AbortTaskRunError);
    expect(isAppError(error) && error.code).toBe("SUPPLIER.UNAVAILABLE");
  });

  it("ismeretlen brandnél nem próbálja újra, és a Woo-t sem hívja", async () => {
    let wooCreated = false;
    const error = await runForwardOrderTask(
      { brandId: "nincs", orderId: 1 },
      {
        createWoo: () => {
          wooCreated = true;
          throw new Error("nem hívható");
        },
        createSupplier: () => ({ supplier: createFakeSupplierAdapter(), name: "fake" }),
      },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[BRAND\.UNKNOWN_ID\] /);
    expect(wooCreated).toBe(false);
  });

  it("összeomlott kézi futás 2. kísérlete (forward_pending, a keresés NOT_FOUND) nem küld újra", async () => {
    const { woo, supplier, runtime: rt } = runtime();
    await woo.updateOrder(1001, {
      meta_data: [{ key: FORWARD_META.status, value: FORWARD_STATUS.pending }],
    });
    const placeOrder = vi.spyOn(supplier, "placeOrder");
    const getOrderStatus = vi.spyOn(supplier, "getOrderStatus");

    const error = await runForwardOrderTask(
      { brandId: "gamer", orderId: 1001, manualRetry: true },
      rt,
      2,
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[SUPPLIER\.ORDER_FORWARD_UNCERTAIN\] /);
    expect(placeOrder).not.toHaveBeenCalled();
    expect(getOrderStatus).not.toHaveBeenCalled();
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);
  });

  it("ugyanez az 1. kísérletben (kézi futás): keres, NOT_FOUND után küld", async () => {
    const { woo, supplier, runtime: rt } = runtime();
    await woo.updateOrder(1001, {
      meta_data: [{ key: FORWARD_META.status, value: FORWARD_STATUS.pending }],
    });
    const getOrderStatus = vi.spyOn(supplier, "getOrderStatus");

    await expect(
      runForwardOrderTask({ brandId: "gamer", orderId: 1001, manualRetry: true }, rt, 1),
    ).resolves.toMatchObject({ outcome: "forwarded" });
    expect(getOrderStatus).toHaveBeenCalledTimes(1);
    expect(supplier.listOrders()).toHaveLength(1);
  });

  it("R1: kézi futás 1. kísérlete újrapróbálható keresési hibát kap → nem újrapróbálható, a 2. (nem kézi) kísérlet sem küld", async () => {
    const { woo, supplier, runtime: rt } = runtime({ getOrderStatus: ["timeout_before_send"] });
    const placeOrder = vi.spyOn(supplier, "placeOrder");
    const payload = { brandId: "gamer", orderId: 1001, manualRetry: true };

    const first = await runForwardOrderTask(payload, rt, 1).catch((caught: unknown) => caught);
    expect(first).toBeInstanceOf(AbortTaskRunError);
    expect((first as Error).message).toMatch(/^\[SUPPLIER\.ORDER_FORWARD_UNCERTAIN\] /);

    const second = await runForwardOrderTask(payload, rt, 2).catch((caught: unknown) => caught);
    expect(second).toBeInstanceOf(AbortTaskRunError);
    expect(placeOrder).not.toHaveBeenCalled();
    expect(woo.meta(FORWARD_META.status)).toBe(FORWARD_STATUS.uncertain);
  });
});
