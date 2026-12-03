import { brands } from "@kg/brand-config";
import type { StoreClient } from "@kg/woo-client";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetBffRateLimiter } from "@/shared/api/index.server";

import {
  encodeGuestOrderCookie,
  extractPaymentNextAction,
  getGuestOrderCookieName,
  handleOrderGet,
  handleOrderLookup,
  handleRetryOrderPayment,
  loadOrderForConfirmation,
  resetInFlightOrderRetries,
} from "./order-bff";
import { parseReturnedPaymentError } from "../model/types";

const gamerBrand = brands[0]!;

function createMockStoreClient(overrides: Partial<StoreClient> = {}): StoreClient {
  return {
    getOrder: vi.fn(async () => ({
      id: 42,
      status: "pending",
      order_key: "wc_order_42",
      order_number: "42",
      needs_payment: true,
      needs_shipping: true,
      payment_method: "barion",
      payment_method_title: "Barion",
      billing_address: {
        first_name: "Elek",
        last_name: "Teszt",
        company: "",
        address_1: "Fő utca 1.",
        address_2: "",
        city: "Budapest",
        state: "",
        postcode: "1053",
        country: "HU",
        email: "elek@example.com",
        phone: "+36301234567",
      },
      shipping_address: {
        first_name: "Elek",
        last_name: "Teszt",
        company: "",
        address_1: "Fő utca 1.",
        address_2: "",
        city: "Budapest",
        state: "",
        postcode: "1053",
        country: "HU",
        email: "",
        phone: "+36301234567",
      },
      items: [],
      totals: {
        subtotal: "10000",
        total_discount: "0",
        total_shipping: "0",
        total_fees: "0",
        total_tax: "0",
        total_price: "10000",
        currency_code: "HUF",
        currency_minor_unit: 0,
      },
      errors: [],
      extensions: {},
    })),
    payOrder: vi.fn(async () => ({
      checkout: {
        order_id: 42,
        status: "pending",
        order_key: "wc_order_42",
        customer_note: "",
        billing_address: {} as never,
        shipping_address: {} as never,
        payment_method: "simplepay",
        payment_result: {
          payment_status: "pending",
          payment_details: [],
          redirect_url: "https://sandbox.simplepay.hu/pay/42",
        },
        extensions: {},
      },
      cartToken: undefined,
      nonce: undefined,
    })),
    ...overrides,
  } as unknown as StoreClient;
}

describe("order-bff", () => {
  beforeEach(() => {
    resetBffRateLimiter();
    resetInFlightOrderRetries();
  });

  it("vendég cookie nélkül needs_email eredményt ad (PII nem kerülhet URL query-be)", async () => {
    const result = await loadOrderForConfirmation({
      brand: gamerBrand,
      orderId: 42,
      orderKey: "wc_order_42",
      storeClient: createMockStoreClient(),
    });
    expect(result).toEqual({ kind: "needs_email" });
  });

  it("érvényes vendég cookie-val betölti a rendelést", async () => {
    const cookie = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const result = await loadOrderForConfirmation({
      brand: gamerBrand,
      orderId: 42,
      orderKey: "wc_order_42",
      guestCookieRaw: cookie,
      storeClient: createMockStoreClient(),
    });
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.order.id).toBe(42);
    }
  });

  it("handleOrderLookup email-megerősítéssel beállítja a cookie-t és visszaadja a rendelést", async () => {
    const req = new NextRequest("http://gamer.localhost:3000/api/checkout/order/42", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
      },
      body: JSON.stringify({ key: "wc_order_42", billingEmail: "elek@example.com" }),
    });

    const res = await handleOrderLookup(req, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
      isSecure: false,
    });
    expect(res.status).toBe(200);
    expect(res.cookies.get(getGuestOrderCookieName(gamerBrand.id))?.value).toBeTruthy();
  });

  it("handleRetryOrderPayment elutasítja a nem engedélyezett redirect_url hostot", async () => {
    const cookie = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const req = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookie}`,
      },
      body: JSON.stringify({ key: "wc_order_42", paymentMethod: "simplepay" }),
    });

    const res = await handleRetryOrderPayment(req, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () =>
        createMockStoreClient({
          payOrder: vi.fn(async () => ({
            checkout: {
              order_id: 42,
              status: "pending",
              order_key: "wc_order_42",
              customer_note: "",
              billing_address: {} as never,
              shipping_address: {} as never,
              payment_method: "simplepay",
              payment_result: {
                payment_status: "pending" as const,
                payment_details: [],
                redirect_url: "https://phishing.example/pay",
              },
              extensions: {},
            },
            cartToken: undefined,
            nonce: undefined,
          })),
        }),
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      ok: false,
      code: "CHECKOUT.REDIRECT_NOT_ALLOWED",
    });
  });

  it("handleOrderGet frissíti a rendelésstátuszt a httpOnly cookie-ból, és nem szivárogtat billingEmail PII-t az OrderDto-ba", async () => {
    const cookie = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const req = new NextRequest(
      "http://gamer.localhost:3000/api/checkout/order/42?key=wc_order_42",
      {
        method: "GET",
        headers: {
          host: "gamer.localhost:3000",
          cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookie}`,
        },
      },
    );

    const res = await handleOrderGet(req, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.order.billingEmail).toBeUndefined();
  });

  it("parseReturnedPaymentError csak zárt hibakódot és biztonságos transactionId-t enged át", () => {
    expect(
      parseReturnedPaymentError({ payment_error: "cancelled", transactionId: "sp_tx_12345" }),
    ).toEqual({ code: "cancelled", transactionId: "sp_tx_12345" });

    expect(
      parseReturnedPaymentError({
        payment_error: "<script>alert(1)</script>",
        transactionId: "bad spaces!!",
      }),
    ).toBeUndefined();
  });

  it("handleRetryOrderPayment elutasítja a párhuzamos dupla újrapróbát CHECKOUT.IN_PROGRESS (409) hibával (K2)", async () => {
    let releasePay!: () => void;
    const gate = new Promise<void>((resolve) => {
      releasePay = resolve;
    });
    const slowClient = createMockStoreClient({
      payOrder: vi.fn(async () => {
        await gate;
        return {
          checkout: {
            order_id: 42,
            status: "processing",
            order_key: "wc_order_42",
            customer_note: "",
            billing_address: {} as never,
            shipping_address: {} as never,
            payment_method: "barion",
            payment_result: {
              payment_status: "success" as const,
              payment_details: [],
              redirect_url: "",
            },
            extensions: {},
          },
          cartToken: undefined,
          nonce: undefined,
        };
      }),
    });

    const cookie = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const makeRetryReq = () =>
      new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "gamer.localhost:3000",
          origin: "http://gamer.localhost:3000",
          cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookie}`,
        },
        body: JSON.stringify({ key: "wc_order_42", paymentMethod: "simplepay" }),
      });

    const p1 = handleRetryOrderPayment(makeRetryReq(), "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => slowClient,
    });
    // Várunk egy tick-et, hogy p1 eljusson a lock megszerzéséig (és túl az auth/body olvasáson)
    await new Promise((r) => setTimeout(r, 10));
    const p2 = handleRetryOrderPayment(makeRetryReq(), "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => slowClient,
    });

    const res2 = await p2;
    expect(res2.status).toBe(409);
    expect(await res2.json()).toMatchObject({ ok: false, code: "CHECKOUT.IN_PROGRESS" });

    releasePay();
    const res1 = await p1;
    expect(res1.status).toBe(200);
    expect(res1.headers.get("set-cookie")).toContain("kg_gamer_cart=;");
  });

  it("extractPaymentNextAction elutasításként kezeli a HTTP 200-as failure/error választ redirect_url nélkül", () => {
    const failed = extractPaymentNextAction(gamerBrand, {
      order_id: 42,
      status: "pending",
      order_key: "wc_order_42",
      customer_note: "",
      billing_address: {} as never,
      shipping_address: {} as never,
      payment_method: "stripe",
      payment_result: {
        payment_status: "failure",
        payment_details: [],
        redirect_url: "",
      },
      extensions: {},
    });
    expect(failed).toEqual({ ok: false, code: "CHECKOUT.PAYMENT_DECLINED" });

    const errored = extractPaymentNextAction(gamerBrand, {
      order_id: 42,
      status: "failed",
      order_key: "wc_order_42",
      customer_note: "",
      billing_address: {} as never,
      shipping_address: {} as never,
      payment_method: "barion",
      payment_result: {
        payment_status: "error",
        payment_details: [],
        redirect_url: "",
      },
      extensions: {},
    });
    expect(errored).toEqual({ ok: false, code: "CHECKOUT.PAYMENT_DECLINED" });
  });

  it("handleOrderGet elutasítja a nem tisztán numerikus (pl. 42abc) orderId-t", async () => {
    const req = new NextRequest(
      "http://gamer.localhost:3000/api/checkout/order/42abc?key=wc_order_42",
      {
        method: "GET",
        headers: { host: "gamer.localhost:3000" },
      },
    );
    const res = await handleOrderGet(req, "42abc", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ ok: false, code: "CHECKOUT.ORDER_NOT_FOUND" });
  });

  it("elutasítja az idegen rendelés-cookie-t és az idegen brand cookie-nevét retry-nál", async () => {
    const foreignOrderCookie = encodeGuestOrderCookie({
      orderId: 999,
      orderKey: "wc_order_999",
      billingEmail: "elek@example.com",
    });
    const reqForeignOrder = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        "content-type": "application/json",
        cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${foreignOrderCookie}`,
      },
      body: JSON.stringify({ key: "wc_order_42", paymentMethod: "barion" }),
    });
    const res1 = await handleRetryOrderPayment(reqForeignOrder, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res1.status).toBe(404);
    expect(await res1.json()).toMatchObject({ ok: false, code: "CHECKOUT.ORDER_NOT_FOUND" });

    const validCookieForOtherBrand = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const reqForeignBrandCookie = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        "content-type": "application/json",
        cookie: `${getGuestOrderCookieName("masik")}=${validCookieForOtherBrand}`,
      },
      body: JSON.stringify({ key: "wc_order_42", paymentMethod: "barion" }),
    });
    const res2 = await handleRetryOrderPayment(reqForeignBrandCookie, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res2.status).toBe(404);
    expect(await res2.json()).toMatchObject({ ok: false, code: "CHECKOUT.ORDER_NOT_FOUND" });
  });

  it("409 CHECKOUT.ORDER_ALREADY_PAID választ ad, ha a rendelés már ki van fizetve vagy nem igényel fizetést", async () => {
    const cookieVal = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const payOrderSpy = vi.fn();
    const client = createMockStoreClient({
      getOrder: vi.fn(async () => ({
        id: 42,
        status: "processing",
        order_key: "wc_order_42",
        order_number: "42",
        needs_payment: false,
        needs_shipping: true,
        payment_method: "barion",
        payment_method_title: "Barion",
        billing_address: {} as never,
        shipping_address: {} as never,
        items: [],
        totals: {} as never,
        errors: [],
        extensions: {},
      })),
      payOrder: payOrderSpy,
    });
    const req = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        "content-type": "application/json",
        cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookieVal}`,
      },
      body: JSON.stringify({ key: "wc_order_42", paymentMethod: "barion" }),
    });
    const res = await handleRetryOrderPayment(req, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => client,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "CHECKOUT.ORDER_ALREADY_PAID" });
    expect(payOrderSpy).not.toHaveBeenCalled();
  });

  it("elutasítja a nem engedélyezett paymentData kulcsokat retry-nál", async () => {
    const cookieVal = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const req = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        "content-type": "application/json",
        cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookieVal}`,
      },
      body: JSON.stringify({
        key: "wc_order_42",
        paymentMethod: "barion",
        paymentData: [{ key: "evil_post_override", value: "1" }],
      }),
    });
    const res = await handleRetryOrderPayment(req, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, code: "CHECKOUT.VALIDATION_FAILED" });
  });

  it("felszabadítja a retry zárat akkor is, ha a getStoreClient hibát dob", async () => {
    const cookieVal = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const makeReq = () =>
      new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
        method: "POST",
        headers: {
          host: "gamer.localhost:3000",
          origin: "http://gamer.localhost:3000",
          "content-type": "application/json",
          cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookieVal}`,
        },
        body: JSON.stringify({ key: "wc_order_42", paymentMethod: "simplepay" }),
      });

    const res1 = await handleRetryOrderPayment(makeReq(), "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => {
        throw new Error("missing env");
      },
    });
    expect(res1.status).toBe(503);

    const res2 = await handleRetryOrderPayment(makeReq(), "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res2.status).toBe(200);
  });

  it("extractPaymentNextAction csak a választott gateway redirect hostjait engedi meg", () => {
    const res = extractPaymentNextAction(
      gamerBrand,
      {
        order_id: 42,
        status: "pending",
        order_key: "wc_order_42",
        customer_note: "",
        billing_address: {} as never,
        shipping_address: {} as never,
        payment_method: "barion",
        payment_result: {
          payment_status: "pending",
          payment_details: [],
          redirect_url: "https://hooks.stripe.com/3d_secure/test",
        },
        extensions: {},
      },
      { paymentMethod: "barion" },
    );
    expect(res).toEqual({ ok: false, code: "CHECKOUT.REDIRECT_NOT_ALLOWED" });
  });

  it("handleRetryOrderPayment nem küld hardcode-olt accept_terms: true-t és leképezi a hibás key/email Woo hibát", async () => {
    const cookieVal = encodeGuestOrderCookie({
      orderId: 42,
      orderKey: "wc_order_42",
      billingEmail: "elek@example.com",
    });
    const payOrderSpy = vi.fn(async () => ({
      checkout: {
        order_id: 42,
        status: "pending",
        order_key: "wc_order_42",
        customer_note: "",
        billing_address: {} as never,
        shipping_address: {} as never,
        payment_method: "barion",
        payment_result: {
          payment_status: "pending" as const,
          payment_details: [],
          redirect_url: "https://secure.test.barion.com/Pay?Id=1",
        },
        extensions: {},
      },
      cartToken: undefined,
      nonce: undefined,
    }));
    const req1 = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        "content-type": "application/json",
        cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookieVal}`,
      },
      body: JSON.stringify({ key: "wc_order_42", paymentMethod: "barion" }),
    });
    const res1 = await handleRetryOrderPayment(req1, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient({ payOrder: payOrderSpy }),
    });
    expect(res1.status).toBe(200);
    expect(payOrderSpy).toHaveBeenCalledTimes(1);
    expect(
      (payOrderSpy.mock.calls[0] as unknown as [Record<string, unknown>])[0],
    ).not.toHaveProperty("extensions");

    const { WooError } = await import("@kg/woo-client");
    const reqBadKey = new NextRequest("http://gamer.localhost:3000/api/checkout/42", {
      method: "POST",
      headers: {
        host: "gamer.localhost:3000",
        origin: "http://gamer.localhost:3000",
        "content-type": "application/json",
        cookie: `${getGuestOrderCookieName(gamerBrand.id)}=${cookieVal}`,
      },
      body: JSON.stringify({ key: "wrong_key", paymentMethod: "barion" }),
    });
    const resBadKey = await handleRetryOrderPayment(reqBadKey, "42", {
      resolveBrand: () => gamerBrand,
      getStoreClient: () =>
        createMockStoreClient({
          getOrder: vi.fn(async () => {
            throw new WooError("CHECKOUT.ORDER_NOT_FOUND", "Invalid order key", { status: 404 });
          }),
        }),
    });
    expect(resBadKey.status).toBe(404);
    expect(await resBadKey.json()).toMatchObject({ ok: false, code: "CHECKOUT.ORDER_NOT_FOUND" });
  });
});
