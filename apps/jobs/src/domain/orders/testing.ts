import { WooError } from "@kg/woo-client";
import {
  restProductSchema,
  type RestFulfillmentOrder,
  type RestOrderUpdateInput,
  type RestProduct,
} from "@kg/woo-client/rest";

import type { ForwardOrderWooPort } from "./forward-order";

/** Woo-termék a megadott metával (pl. a KG-70 által írt `_kg_supplier` és `_kg_supplier_sku`). */
export function wooProduct(
  id: number,
  meta: Record<string, string> = {},
  overrides: { sku?: string } = {},
): RestProduct {
  return restProductSchema.parse({
    id,
    name: `Termék ${id}`,
    slug: `termek-${id}`,
    status: "publish",
    sku: overrides.sku ?? "",
    meta_data: Object.entries(meta).map(([key, value], index) => ({ id: index + 1, key, value })),
  });
}

/** A feed-szinkronból (KG-70) származó termék: a beszállítói SKU a metában, a Woo-SKU üres. */
export function syncedProduct(id: number, supplierSku: string, supplier = "fake"): RestProduct {
  return wooProduct(id, { _kg_supplier: supplier, _kg_supplier_sku: supplierSku });
}

/**
 * Fizetett, továbbítható Woo-rendelés tesztekhez. A tétel Woo-SKU-ja szándékosan eltér a beszállítóitól: a beszállítói
 * SKU a `syncedProduct` metájából jön (a fake beszállító katalógusából).
 */
export function paidOrder(overrides: Partial<RestFulfillmentOrder> = {}): RestFulfillmentOrder {
  return {
    id: 1001,
    status: "processing",
    shipping: {
      first_name: "Teszt",
      last_name: "Elek",
      company: "",
      address_1: "Fő utca 1.",
      address_2: "",
      city: "Budapest",
      postcode: "1011",
      country: "HU",
      phone: "",
    },
    billing: { phone: "+36301234567" },
    line_items: [{ id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: "WOO-10" }],
    meta_data: [],
    ...overrides,
  };
}

export type FakeWooOrders = ForwardOrderWooPort & {
  order: () => RestFulfillmentOrder;
  meta: (key: string) => unknown;
  notes: string[];
  /** A következő `updateOrder` hívások hibája (sorban elfogynak). */
  failNextUpdates: (count: number) => void;
};

/**
 * Memóriában élő Woo-rendelés és -termékek: a meta-írás kulcs szerint felülír, mint a REST v3 `PUT /orders/{id}`.
 * Alapból a tétel terméke a feed-szinkronból jön (`syncedProduct(10, "FAKE-KB-001")`).
 */
export function createFakeWooOrders(
  initial: RestFulfillmentOrder,
  products: readonly RestProduct[] = [syncedProduct(10, "FAKE-KB-001")],
): FakeWooOrders {
  let order = structuredClone(initial);
  const notes: string[] = [];
  let failingUpdates = 0;

  return {
    async getFulfillmentOrder(id) {
      return id === order.id ? structuredClone(order) : null;
    },
    async listProducts(query) {
      const include = new Set(query.include ?? []);
      return structuredClone(products.filter((product) => include.has(product.id)));
    },
    async updateOrder(id, input: RestOrderUpdateInput) {
      if (id !== order.id) throw new Error("ismeretlen rendelés");
      if (failingUpdates > 0) {
        failingUpdates -= 1;
        throw new WooError("WOO.UNAVAILABLE", "REST v3 hiba (503): /orders");
      }
      const meta = [...order.meta_data];
      for (const entry of input.meta_data ?? []) {
        const index = meta.findIndex((item) => item.key === entry.key);
        if (index >= 0) meta[index] = { ...meta[index]!, value: entry.value };
        else meta.push({ key: entry.key, value: entry.value });
      }
      order = { ...order, ...(input.status ? { status: input.status } : {}), meta_data: meta };
      return structuredClone(order);
    },
    async addOrderNote(_orderId, note) {
      notes.push(note);
      return { id: notes.length, note };
    },
    order: () => structuredClone(order),
    meta: (key) => order.meta_data.find((item) => item.key === key)?.value,
    notes,
    failNextUpdates: (count) => {
      failingUpdates = count;
    },
  };
}
