import { AppError } from "../../../domain/errors";
import {
  parseSupplierOrderLookup,
  parseSupplierOrderRequest,
  supplierCatalogItemSchema,
  supplierTransportError,
  type SupplierCatalogItem,
  type SupplierCatalogRejectedRow,
  type SupplierOperation,
  type SupplierOrderPlacement,
  type SupplierOrderRequest,
  type SupplierOrderStatus,
  type SupplierOrderStatusResult,
  type SupplierPort,
  type SupplierTracking,
} from "../../../domain/suppliers";
import { fakeSupplierCatalog } from "./catalog";

type TimeoutOutcome = "timeout_before_send" | "timeout_after_send";

/** Műveletenként beállítható kimenetek; az `ok` a normál, determinisztikus működés. */
export type FakeSupplierOutcomes = {
  fetchCatalog: "ok" | TimeoutOutcome | "invalid_response";
  placeOrder: "ok" | TimeoutOutcome | "rejected";
  getOrderStatus: "ok" | TimeoutOutcome | "invalid_response";
};

/** Hívássorrendben elfogyó kimenetek műveletenként; ha elfogy, minden további hívás `ok`. */
export type FakeSupplierScript = {
  [Op in SupplierOperation]?: ReadonlyArray<FakeSupplierOutcomes[Op]>;
};

export type FakeSupplierOptions = {
  catalog?: readonly SupplierCatalogItem[];
  rejected?: readonly SupplierCatalogRejectedRow[];
  script?: FakeSupplierScript;
  now?: () => Date;
};

export type FakeSupplierOrderUpdate = {
  status: SupplierOrderStatus;
  tracking?: SupplierTracking | null;
};

/** A port mellett teszt- és fejlesztői segédek; ezeket csak a fake ismeri. */
export type FakeSupplierAdapter = SupplierPort & {
  /** Beszállítói oldali státuszváltás szimulálása (pl. feladás csomagkövetési számmal). */
  advanceOrder: (orderReference: string, update: FakeSupplierOrderUpdate) => void;
  /** A fake-nél ténylegesen létrejött rendelések, létrehozási sorrendben. */
  listOrders: () => SupplierOrderStatusResult[];
};

const FAKE = "Fake beszállító";

/**
 * Determinisztikus, memóriában élő fake beszállító (`SupplierPort`). A lokális fejlesztés és minden teszt ezt
 * használja. A rendelési azonosító sorszámos (`FAKE-000001`), és ugyanarra a hivatkozásra nem jön létre új
 * rendelés (idempotens beszállítót szimulál). A küldés utáni időtúllépés a rendelést rögzíti, de bizonytalan
 * hibát dob: pontosan ez az az eset, amikor vak újrapróba dupla rendelést okozna egy valódi beszállítónál.
 */
export function createFakeSupplierAdapter(options: FakeSupplierOptions = {}): FakeSupplierAdapter {
  const catalog = supplierCatalogItemSchema.array().parse(options.catalog ?? fakeSupplierCatalog);
  const rejected = (options.rejected ?? []).map((row) => ({ ...row }));
  const now = options.now ?? (() => new Date());
  const queues: { [Op in SupplierOperation]: Array<FakeSupplierOutcomes[Op]> } = {
    fetchCatalog: [...(options.script?.fetchCatalog ?? [])],
    placeOrder: [...(options.script?.placeOrder ?? [])],
    getOrderStatus: [...(options.script?.getOrderStatus ?? [])],
  };
  const ordersByReference = new Map<string, SupplierOrderStatusResult>();
  let sequence = 0;

  function nextOutcome<Op extends SupplierOperation>(operation: Op): FakeSupplierOutcomes[Op] {
    const queue = queues[operation] as Array<FakeSupplierOutcomes[Op]>;
    return queue.shift() ?? "ok";
  }

  function isTimeout(outcome: string): outcome is TimeoutOutcome {
    return outcome === "timeout_before_send" || outcome === "timeout_after_send";
  }

  function timeoutError(operation: SupplierOperation, outcome: TimeoutOutcome): AppError {
    const phase = outcome === "timeout_before_send" ? "before_send" : "after_send";
    return supplierTransportError(operation, phase, {
      internalReason: `${FAKE}: időtúllépés ${phase === "before_send" ? "küldés előtt" : "küldés után"} (${operation})`,
    });
  }

  function createOrder(request: SupplierOrderRequest): SupplierOrderPlacement {
    for (const line of request.lines) {
      const item = catalog.find((candidate) => candidate.supplierSku === line.supplierSku);
      if (!item) {
        throw new AppError("SUPPLIER.ORDER_REJECTED", {
          internalReason: `${FAKE}: ismeretlen SKU (${line.supplierSku})`,
        });
      }
      if (item.stockQuantity !== null && line.quantity > item.stockQuantity) {
        throw new AppError("SUPPLIER.ORDER_REJECTED", {
          internalReason: `${FAKE}: nincs elég készlet (${line.supplierSku})`,
        });
      }
    }

    sequence += 1;
    const order: SupplierOrderStatusResult = {
      supplierOrderId: `FAKE-${String(sequence).padStart(6, "0")}`,
      orderReference: request.orderReference,
      status: "accepted",
      tracking: null,
      updatedAt: now().toISOString(),
    };
    ordersByReference.set(request.orderReference, order);
    return {
      supplierOrderId: order.supplierOrderId,
      orderReference: order.orderReference,
      status: order.status,
      duplicate: false,
    };
  }

  function copyOrder(order: SupplierOrderStatusResult): SupplierOrderStatusResult {
    return { ...order, tracking: order.tracking ? { ...order.tracking } : null };
  }

  return {
    async fetchCatalog() {
      const outcome = nextOutcome("fetchCatalog");
      if (isTimeout(outcome)) throw timeoutError("fetchCatalog", outcome);
      if (outcome === "invalid_response") {
        throw new AppError("SUPPLIER.FEED_INVALID", {
          internalReason: `${FAKE}: szimulált sémahibás feed`,
        });
      }
      return {
        items: catalog.map((item) => ({ ...item })),
        rejected: rejected.map((row) => ({ ...row })),
        fetchedAt: now().toISOString(),
      };
    },

    async placeOrder(input) {
      const request = parseSupplierOrderRequest(input);
      const outcome = nextOutcome("placeOrder");
      if (outcome === "timeout_before_send") throw timeoutError("placeOrder", outcome);
      if (outcome === "rejected") {
        throw new AppError("SUPPLIER.ORDER_REJECTED", {
          internalReason: `${FAKE}: szimulált elutasítás`,
        });
      }

      const existing = ordersByReference.get(request.orderReference);
      const placement = existing
        ? {
            supplierOrderId: existing.supplierOrderId,
            orderReference: existing.orderReference,
            status: existing.status,
            duplicate: true,
          }
        : createOrder(request);

      // A rendelés létrejött (vagy már megvolt), de a válasz "elveszett": a hívó csak bizonytalan kimenetet lát.
      if (outcome === "timeout_after_send") throw timeoutError("placeOrder", outcome);
      return placement;
    },

    async getOrderStatus(input) {
      const lookup = parseSupplierOrderLookup(input);
      const outcome = nextOutcome("getOrderStatus");
      if (isTimeout(outcome)) throw timeoutError("getOrderStatus", outcome);
      if (outcome === "invalid_response") {
        throw new AppError("SUPPLIER.INVALID_RESPONSE", {
          internalReason: `${FAKE}: szimulált értelmezhetetlen státuszválasz`,
        });
      }
      const order = ordersByReference.get(lookup.orderReference);
      if (
        !order ||
        (lookup.supplierOrderId !== undefined && lookup.supplierOrderId !== order.supplierOrderId)
      ) {
        throw new AppError("SUPPLIER.ORDER_NOT_FOUND", {
          internalReason: `${FAKE}: nincs ilyen rendelés`,
        });
      }
      return copyOrder(order);
    },

    advanceOrder(orderReference, update) {
      const order = ordersByReference.get(orderReference);
      if (!order) {
        throw new AppError("SUPPLIER.ORDER_NOT_FOUND", {
          internalReason: `${FAKE}: nincs ilyen rendelés`,
        });
      }
      order.status = update.status;
      if (update.tracking !== undefined) {
        order.tracking = update.tracking ? { ...update.tracking } : null;
      }
      order.updatedAt = now().toISOString();
    },

    listOrders() {
      return [...ordersByReference.values()].map(copyOrder);
    },
  };
}
