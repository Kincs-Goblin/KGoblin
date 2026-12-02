import { describe, expect, it } from "vitest";

import { mapOrderToInvoiceDraft } from "./mapping";
import {
  buildOrder,
  splitGross,
  TAX_RATE_5,
  wooCouponLine,
  wooLineItem,
  wooShippingLine,
  wooTaxLine,
} from "./testing";

const options = { vendorId: "kg-gamer-1001", blockId: 4242, today: "2026-12-01" };

function itemsOf(order: ReturnType<typeof buildOrder>) {
  return mapOrderToInvoiceDraft(order, options).document.items.map((item) => ({
    name: item.name,
    unit_price: item.unit_price,
    quantity: item.quantity,
    vat: item.vat,
  }));
}

function grossTotal(order: ReturnType<typeof buildOrder>) {
  return mapOrderToInvoiceDraft(order, options).document.items.reduce(
    (sum, item) => sum + item.unit_price * item.quantity,
    0,
  );
}

describe("mapOrderToInvoiceDraft: partner", () => {
  it("magánszemély: vezetéknév + keresztnév, cím, email, adószám nélkül", () => {
    const draft = mapOrderToInvoiceDraft(buildOrder(), options);

    expect(draft.partner).toEqual({
      name: "Kovács János",
      address: {
        country_code: "HU",
        post_code: "1011",
        city: "Budapest",
        address: "Fő utca 1. 2. emelet",
      },
      emails: ["janos@example.test"],
      tax_type: "NO_TAX_NUMBER",
    });
  });

  it("cég: a kg-headless HPOS-mezőiből (cégnév, adószám, HAS_TAX_NUMBER)", () => {
    const order = buildOrder({
      meta_data: [
        { id: 1, key: "_billing_is_company", value: "yes" },
        { id: 2, key: "_billing_company_name", value: "Goblin Kincs Kft." },
        { id: 3, key: "_billing_tax_number", value: "12345678-2-42" },
      ],
    });

    const draft = mapOrderToInvoiceDraft(order, options);

    expect(draft.partner).toMatchObject({
      name: "Goblin Kincs Kft.",
      taxcode: "12345678-2-42",
      tax_type: "HAS_TAX_NUMBER",
    });
  });

  it("céges rendelésnél hiányzó adószámra fail-closed INVOICE.MAPPING_FAILED", () => {
    const order = buildOrder({
      meta_data: [
        { id: 1, key: "_billing_is_company", value: "yes" },
        { id: 2, key: "_billing_company_name", value: "Goblin Kincs Kft." },
      ],
    });

    expect(() => mapOrderToInvoiceDraft(order, options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED", retryable: false }),
    );
  });

  it("a 11 számjegyű adószámot 8-1-2 alakra normalizálja, az érvénytelent elutasítja", () => {
    const company = (taxNumber: string) =>
      buildOrder({
        meta_data: [
          { id: 1, key: "_billing_is_company", value: "yes" },
          { id: 2, key: "_billing_company_name", value: "Goblin Kincs Kft." },
          { id: 3, key: "_billing_tax_number", value: taxNumber },
        ],
      });

    expect(mapOrderToInvoiceDraft(company("12345678242"), options).partner.taxcode).toBe(
      "12345678-2-42",
    );
    expect(() => mapOrderToInvoiceDraft(company("1234-5678"), options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
  });

  it("hiányzó vagy ismeretlen _billing_is_company értékre fail-closed (nem lesz csendben magánszemély)", () => {
    for (const meta_data of [[], [{ id: 1, key: "_billing_is_company", value: "1" }]]) {
      expect(() => mapOrderToInvoiceDraft(buildOrder({ meta_data }), options)).toThrowError(
        expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
      );
    }
  });

  it("cégnév a számlázási címben, de a rendelés nem céges: INVOICE.MAPPING_FAILED", () => {
    const order = buildOrder({
      billing: {
        first_name: "János",
        last_name: "Kovács",
        company: "Goblin Kincs Kft.",
        address_1: "Fő utca 1.",
        city: "Budapest",
        postcode: "1011",
        country: "HU",
        email: "janos@example.test",
      },
    });
    expect(() => mapOrderToInvoiceDraft(order, options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
  });

  it("hiányos számlázási címre INVOICE.MAPPING_FAILED", () => {
    const order = buildOrder({
      billing: { first_name: "János", last_name: "Kovács", country: "HU", city: "Budapest" },
    });
    expect(() => mapOrderToInvoiceDraft(order, options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
  });
});

describe("mapOrderToInvoiceDraft: számlafej", () => {
  it("vendor_id, blokk, teljesítés a fizetés napján, fizetett, magyar nyelv, rendelésszám, kerekítés nélkül", () => {
    const draft = mapOrderToInvoiceDraft(
      buildOrder({ date_paid: "2026-11-30T23:50:00", date_paid_gmt: "2026-11-30T22:50:00" }),
      options,
    );

    expect(draft.document).toMatchObject({
      vendor_id: "kg-gamer-1001",
      block_id: 4242,
      type: "invoice",
      fulfillment_date: "2026-11-30",
      due_date: "2026-12-01",
      payment_method: "barion",
      language: "hu",
      currency: "HUF",
      paid: true,
      settings: { order_number: "1001", round: "none" },
    });
  });

  it("a teljesítés napját a date_paid_gmt-ből Europe/Budapest szerint számolja (éjfél körüli fizetés)", () => {
    const fulfillment = (overrides: Record<string, unknown>) =>
      mapOrderToInvoiceDraft(buildOrder(overrides), options).document.fulfillment_date;

    // 2026-11-30 23:30 UTC = 2026-12-01 00:30 Budapest (téli idő, UTC+1).
    expect(
      fulfillment({ date_paid: "2026-11-30T23:30:00", date_paid_gmt: "2026-11-30T23:30:00" }),
    ).toBe("2026-12-01");
    // 2026-07-31 22:30 UTC = 2026-08-01 00:30 Budapest (nyári idő, UTC+2).
    expect(
      fulfillment({ date_paid: "2026-07-31T22:30:00", date_paid_gmt: "2026-07-31T22:30:00" }),
    ).toBe("2026-08-01");
    // date_paid_gmt nélkül a bolt helyi dátuma, fizetés nélkül a mai nap.
    expect(fulfillment({ date_paid: "2026-11-29T10:00:00", date_paid_gmt: null })).toBe(
      "2026-11-29",
    );
    expect(fulfillment({ date_paid: null, date_paid_gmt: null })).toBe("2026-12-01");
  });

  it("a Woo fizetési módjait a Billingo enumra képezi (Stripe, SimplePay, ismeretlen)", () => {
    const method = (payment_method: string) =>
      mapOrderToInvoiceDraft(buildOrder({ payment_method }), options).document.payment_method;

    expect(method("stripe")).toBe("online_bankcard");
    expect(method("stripe_cc")).toBe("online_bankcard");
    expect(method("simplepay")).toBe("online_bankcard");
    expect(method("simplepay_wire")).toBe("wire_transfer");
    expect(method("ismeretlen")).toBe("other");
  });

  it("nem HUF pénznemre INVOICE.MAPPING_FAILED (árfolyam nélkül nincs pontos számla)", () => {
    expect(() => mapOrderToInvoiceDraft(buildOrder({ currency: "EUR" }), options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
  });
});

describe("mapOrderToInvoiceDraft: tételek, szállítás, kedvezmény, ÁFA", () => {
  it("terméktétel bruttó egységáron 27%-kal és a szállítási díj külön tételként", () => {
    const order = buildOrder();
    expect(itemsOf(order)).toEqual([
      { name: "Gamer egérpad", unit_price: 9990, quantity: 1, vat: "27%" },
      { name: "Házhozszállítás (GLS)", unit_price: 1490, quantity: 1, vat: "27%" },
    ]);
    expect(grossTotal(order)).toBe(Number(order.total));
  });

  it("több darabnál a bruttó egységár szerepel, a díjmentes szállítás kimarad, a díjtétel bekerül", () => {
    const fee = splitGross(500);
    const order = buildOrder({
      total: "10480",
      line_items: [
        wooLineItem({ id: 11, name: "Rúnakő kulcstartó", quantity: 2, unitGross: 4990 }),
      ],
      shipping_lines: [wooShippingLine(0, "Ingyenes szállítás")],
      fee_lines: [
        {
          id: 7,
          name: "Utánvét díja",
          total: fee.net,
          total_tax: fee.tax,
          taxes: [{ id: 1, total: fee.tax, subtotal: "" }],
        },
      ],
    });

    expect(itemsOf(order)).toEqual([
      { name: "Rúnakő kulcstartó", unit_price: 4990, quantity: 2, vat: "27%" },
      { name: "Utánvét díja", unit_price: 500, quantity: 1, vat: "27%" },
    ]);
    expect(grossTotal(order)).toBe(10480);
  });

  it("kupon: negatív tétel a kupon kódjával, a tételek összege a fizetett végösszeg", () => {
    const order = buildOrder({
      total: "10481",
      line_items: [
        wooLineItem({
          id: 11,
          name: "Gamer egérpad",
          quantity: 1,
          unitGross: 9990,
          discountGross: 999,
        }),
      ],
      coupon_lines: [wooCouponLine(31, "goblin10", 999)],
    });

    expect(itemsOf(order)).toEqual([
      { name: "Gamer egérpad", unit_price: 9990, quantity: 1, vat: "27%" },
      { name: "Kedvezmény (goblin10)", unit_price: -999, quantity: 1, vat: "27%" },
      { name: "Házhozszállítás (GLS)", unit_price: 1490, quantity: 1, vat: "27%" },
    ]);
    expect(grossTotal(order)).toBe(10481);
  });

  it("két kupon egy ÁFA-kulcson: kuponónként egy negatív tétel", () => {
    const order = buildOrder({
      total: "9980",
      line_items: [
        wooLineItem({
          id: 11,
          name: "Gamer egérpad",
          quantity: 1,
          unitGross: 9990,
          discountGross: 1500,
        }),
      ],
      coupon_lines: [wooCouponLine(31, "goblin10", 999), wooCouponLine(32, "ajandek501", 501)],
    });

    expect(itemsOf(order)).toEqual([
      { name: "Gamer egérpad", unit_price: 9990, quantity: 1, vat: "27%" },
      { name: "Kedvezmény (goblin10)", unit_price: -999, quantity: 1, vat: "27%" },
      { name: "Kedvezmény (ajandek501)", unit_price: -501, quantity: 1, vat: "27%" },
      { name: "Házhozszállítás (GLS)", unit_price: 1490, quantity: 1, vat: "27%" },
    ]);
  });

  it("vegyes ÁFA-kulcsnál a kedvezmény kulcsonként külön negatív tétel", () => {
    const coupon27 = splitGross(999);
    const coupon5 = splitGross(399, 5);
    const order = buildOrder({
      total: "14072",
      line_items: [
        wooLineItem({
          id: 11,
          name: "Gamer egérpad",
          quantity: 1,
          unitGross: 9990,
          discountGross: 999,
        }),
        wooLineItem({
          id: 12,
          name: "Goblin kézikönyv",
          quantity: 1,
          unitGross: 3990,
          discountGross: 399,
          rateId: TAX_RATE_5,
          ratePercent: 5,
        }),
      ],
      tax_lines: [wooTaxLine(1, 27), wooTaxLine(TAX_RATE_5, 5)],
      coupon_lines: [
        {
          id: 31,
          code: "goblin10",
          discount: (Number(coupon27.net) + Number(coupon5.net)).toFixed(6),
          discount_tax: (Number(coupon27.tax) + Number(coupon5.tax)).toFixed(6),
        },
      ],
    });

    expect(itemsOf(order)).toEqual([
      { name: "Gamer egérpad", unit_price: 9990, quantity: 1, vat: "27%" },
      { name: "Goblin kézikönyv", unit_price: 3990, quantity: 1, vat: "5%" },
      { name: "Kedvezmény (goblin10) - 27%", unit_price: -999, quantity: 1, vat: "27%" },
      { name: "Kedvezmény (goblin10) - 5%", unit_price: -399, quantity: 1, vat: "5%" },
      { name: "Házhozszállítás (GLS)", unit_price: 1490, quantity: 1, vat: "27%" },
    ]);
    expect(grossTotal(order)).toBe(14072);
  });

  it("a darabszámmal nem osztható sorösszeg maradékát egész forintban osztja ki (1270 Ft / 7 db)", () => {
    const line = splitGross(1270);
    const order = buildOrder({
      total: "1270",
      line_items: [
        {
          id: 11,
          name: "Rúnakocka",
          quantity: 7,
          subtotal: line.net,
          subtotal_tax: line.tax,
          total: line.net,
          total_tax: line.tax,
          taxes: [{ id: 1, total: line.tax, subtotal: line.tax }],
        },
      ],
      shipping_lines: [],
    });

    expect(itemsOf(order)).toEqual([
      { name: "Rúnakocka", unit_price: 182, quantity: 3, vat: "27%" },
      { name: "Rúnakocka", unit_price: 181, quantity: 4, vat: "27%" },
    ]);
    expect(grossTotal(order)).toBe(1270);
  });

  it("tört forintos sorösszegre (nettó árazás) fail-closed, nem kerekít csendben", () => {
    const net = 33.33;
    const order = buildOrder({
      total: "42",
      prices_include_tax: false,
      line_items: [
        {
          id: 11,
          name: "Nettó áras tétel",
          quantity: 1,
          subtotal: net.toFixed(6),
          subtotal_tax: (net * 0.27).toFixed(6),
          total: net.toFixed(6),
          total_tax: (net * 0.27).toFixed(6),
          taxes: [{ id: 1, total: (net * 0.27).toFixed(6), subtotal: "" }],
        },
      ],
      shipping_lines: [],
    });
    expect(() => mapOrderToInvoiceDraft(order, options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
  });

  it("ÁFA-kulcs nélküli sorra fail-closed (nem találgat 0%-ot vagy mentességet)", () => {
    expect(() => mapOrderToInvoiceDraft(buildOrder({ tax_lines: [] }), options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
    expect(() =>
      mapOrderToInvoiceDraft(buildOrder({ tax_lines: [wooTaxLine(1, 0)] }), options),
    ).toThrowError(expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }));
  });

  it("a kuponokkal nem egyező sorszintű kedvezményre és eltérő végösszegre INVOICE.MAPPING_FAILED", () => {
    const couponMismatch = buildOrder({
      total: "10481",
      line_items: [
        wooLineItem({
          id: 11,
          name: "Gamer egérpad",
          quantity: 1,
          unitGross: 9990,
          discountGross: 999,
        }),
      ],
      coupon_lines: [wooCouponLine(31, "goblin10", 500)],
    });
    expect(() => mapOrderToInvoiceDraft(couponMismatch, options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );

    // Nincs tűrés: már 1 Ft (vagy 1 fillér) eltérés is kézi ellenőrzést kér.
    for (const total of ["11481", "11480.01"]) {
      expect(() => mapOrderToInvoiceDraft(buildOrder({ total }), options)).toThrowError(
        expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
      );
    }
    expect(() => mapOrderToInvoiceDraft(buildOrder({ total: "12000" }), options)).toThrowError(
      expect.objectContaining({ code: "INVOICE.MAPPING_FAILED" }),
    );
  });
});
