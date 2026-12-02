import { restOrderSchema, type RestOrder, type RestOrderUpdateInput } from "@kg/woo-client/rest";
import { WooError } from "@kg/woo-client";

import type { InvoiceOrderPort } from "./issue-invoice";

/**
 * Tesztsegédek a számlázáshoz: Woo REST v3 rendelés-builder (a Woo szerkezete szerint, 27%-os ÁFÁ-val, bruttó
 * egész forint árakkal) és memóriabeli Woo-port. A rendelés ugyanazon a Zod-sémán megy át, mint az élő válasz.
 */

const TAX_RATE_27 = 1;
export const TAX_RATE_5 = 2;

/** Bruttó HUF → a Woo nettó/adó bontása (6 tizedes, ahogy a Woo tárolja). */
export function splitGross(gross: number, ratePercent = 27): { net: string; tax: string } {
  const net = gross / (1 + ratePercent / 100);
  return { net: net.toFixed(6), tax: (gross - net).toFixed(6) };
}

export function wooLineItem(input: {
  id: number;
  name: string;
  quantity: number;
  unitGross: number;
  discountGross?: number;
  rateId?: number;
  ratePercent?: number;
}) {
  const rateId = input.rateId ?? TAX_RATE_27;
  const ratePercent = input.ratePercent ?? 27;
  const before = splitGross(input.unitGross * input.quantity, ratePercent);
  const after = splitGross(
    input.unitGross * input.quantity - (input.discountGross ?? 0),
    ratePercent,
  );
  return {
    id: input.id,
    name: input.name,
    product_id: 100 + input.id,
    variation_id: 0,
    quantity: input.quantity,
    tax_class: "",
    subtotal: before.net,
    subtotal_tax: before.tax,
    total: after.net,
    total_tax: after.tax,
    taxes: [{ id: rateId, total: after.tax, subtotal: before.tax }],
    sku: `KG-${input.id}`,
    price: Number(after.net) / input.quantity,
    meta_data: [],
  };
}

export function wooTaxLine(rateId: number, ratePercent: number) {
  return {
    id: 50 + rateId,
    rate_code: `HU-AFA-${rateId}`,
    rate_id: rateId,
    label: "ÁFA",
    compound: false,
    tax_total: "0",
    shipping_tax_total: "0",
    rate_percent: ratePercent,
  };
}

export function wooShippingLine(gross: number, title = "Házhozszállítás (GLS)") {
  const split = splitGross(gross);
  return {
    id: 2,
    method_title: title,
    method_id: "flat_rate",
    total: split.net,
    total_tax: split.tax,
    taxes: gross === 0 ? [] : [{ id: TAX_RATE_27, total: split.tax, subtotal: "" }],
  };
}

export function wooCouponLine(id: number, code: string, gross: number, ratePercent = 27) {
  const split = splitGross(gross, ratePercent);
  return { id, code, discount: split.net, discount_tax: split.tax };
}

/** Alap: magánszemély, 1 db 9 990 Ft-os termék + 1 490 Ft szállítás, Barionnal fizetve. */
export function buildOrder(overrides: Record<string, unknown> = {}): RestOrder {
  return restOrderSchema.parse({
    id: 1001,
    number: "1001",
    status: "processing",
    currency: "HUF",
    prices_include_tax: true,
    date_paid: "2026-12-01T10:15:00",
    date_paid_gmt: "2026-12-01T09:15:00",
    total: "11480",
    billing: {
      first_name: "János",
      last_name: "Kovács",
      company: "",
      address_1: "Fő utca 1.",
      address_2: "2. emelet",
      city: "Budapest",
      state: "",
      postcode: "1011",
      country: "HU",
      email: "janos@example.test",
      phone: "+36301234567",
    },
    payment_method: "barion",
    line_items: [wooLineItem({ id: 11, name: "Gamer egérpad", quantity: 1, unitGross: 9990 })],
    tax_lines: [wooTaxLine(TAX_RATE_27, 27)],
    shipping_lines: [wooShippingLine(1490)],
    fee_lines: [],
    coupon_lines: [],
    meta_data: [{ id: 1, key: "_billing_is_company", value: "no" }],
    ...overrides,
  });
}

export function createFakeWoo(initial: RestOrder) {
  const order: RestOrder = structuredClone(initial);
  const notes: string[] = [];
  const updates: RestOrderUpdateInput[] = [];
  let updateFailure: ((input: RestOrderUpdateInput) => boolean) | undefined;
  let getFailures = 0;

  const port: InvoiceOrderPort = {
    async getOrder(id) {
      if (getFailures > 0) {
        getFailures -= 1;
        throw new WooError("WOO.UNAVAILABLE", "fake Woo kiesés", { status: 503 });
      }
      return id === order.id ? structuredClone(order) : null;
    },
    async updateOrder(id, input) {
      if (updateFailure?.(input)) {
        updateFailure = undefined;
        throw new WooError("WOO.UNAVAILABLE", "fake Woo kiesés", { status: 503 });
      }
      updates.push(input);
      for (const entry of input.meta_data ?? []) {
        const existing = order.meta_data.find((item) => item.key === entry.key);
        if (existing) existing.value = entry.value;
        else order.meta_data.push({ key: entry.key, value: entry.value });
      }
      return structuredClone(order);
    },
    async addOrderNote(_orderId, note) {
      notes.push(note);
      return { id: notes.length, note };
    },
  };

  return {
    port,
    order,
    notes,
    updates,
    meta: (key: string) => order.meta_data.find((item) => item.key === key)?.value,
    failNextUpdateWhen(predicate: (input: RestOrderUpdateInput) => boolean) {
      updateFailure = predicate;
    },
    failNextGets(count: number) {
      getFailures = count;
    },
  };
}
