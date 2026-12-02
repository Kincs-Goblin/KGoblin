import { WooError } from "@kg/woo-client";
import type { RestFulfillmentOrder, RestOrderUpdateInput } from "@kg/woo-client/rest";

import type { ForwardOrderWooPort } from "./forward-order";

/** Fizetett, továbbítható Woo-rendelés tesztekhez (a fake beszállító katalógusának SKU-jával). */
export function paidOrder(overrides: Partial<RestFulfillmentOrder> = {}): RestFulfillmentOrder {
  return {
    id: 1001,
    number: "1001",
    order_key: "wc_order_test",
    status: "processing",
    currency: "HUF",
    total: "25980",
    customer_id: 0,
    payment_method: "stripe",
    transaction_id: "",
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
    line_items: [{ id: 1, product_id: 10, variation_id: 0, quantity: 1, sku: "FAKE-KB-001" }],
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

/** Memóriában élő Woo-rendelés: a meta-írás kulcs szerint felülír, mint a REST v3 `PUT /orders/{id}`. */
export function createFakeWooOrders(initial: RestFulfillmentOrder): FakeWooOrders {
  let order = structuredClone(initial);
  const notes: string[] = [];
  let failingUpdates = 0;

  return {
    async getFulfillmentOrder(id) {
      return id === order.id ? structuredClone(order) : null;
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
