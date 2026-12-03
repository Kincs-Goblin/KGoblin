import { brands } from "@kg/brand-config";
import { WooError, type StoreClient } from "@kg/woo-client";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getCartCookieName } from "@/entities/cart/index.server";
import { getGuestOrderCookieName } from "@/entities/order/index.server";
import { resetBffRateLimiter } from "@/shared/api/index.server";

import { handleSubmitCheckout, resetInFlightCheckouts } from "./checkout-bff";
import { checkoutSubmitSchema } from "../model/checkout-schema";

const gamerBrand = brands[0]!;

function encodeCartSession(session: { cartToken: string; nonce?: string }): string {
  return Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
}

function makeCheckoutRequest(
  body: unknown,
  options?: { cookie?: string; origin?: string },
): NextRequest {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    host: "gamer.localhost:3000",
    origin: options?.origin ?? "http://gamer.localhost:3000",
  };
  if (options?.cookie) {
    headers.cookie = `${getCartCookieName(gamerBrand.id)}=${options.cookie}`;
  }
  return new NextRequest("http://gamer.localhost:3000/api/checkout", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const VALID_PAYLOAD = {
  billingAddress: {
    firstName: "Elek",
    lastName: "Teszt",
    email: "elek@example.com",
    phone: "+36301234567",
    country: "HU",
    postcode: "1053",
    city: "Budapest",
    address1: "Kossuth utca 1.",
  },
  sameAsBilling: true,
  isCompany: false,
  paymentMethod: "barion" as const,
  acceptTerms: true as const,
  acceptPaymentObligation: true as const,
};

function createMockStoreClient(overrides: Partial<StoreClient> = {}): StoreClient {
  return {
    getCart: vi.fn(async () => ({
      cart: {
        payment_methods: ["barion", "stripe", "simplepay"],
      },
      cartToken: "t",
      nonce: "n",
    })),
    submitCheckout: vi.fn(async () => ({
      checkout: {
        order_id: 101,
        status: "pending",
        order_key: "wc_order_xyz",
        order_number: "101",
        customer_note: "",
        billing_address: {
          first_name: "Elek",
          last_name: "Teszt",
          company: "",
          address_1: "Kossuth utca 1.",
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
          address_1: "Kossuth utca 1.",
          address_2: "",
          city: "Budapest",
          state: "",
          postcode: "1053",
          country: "HU",
          email: "",
          phone: "+36301234567",
        },
        payment_method: "barion",
        payment_result: {
          payment_status: "pending",
          payment_details: [],
          redirect_url: "https://secure.test.barion.com/Pay?Id=123",
        },
        extensions: {},
      },
      cartToken: "t",
      nonce: "n",
    })),
    ...overrides,
  } as unknown as StoreClient;
}

describe("checkout-bff", () => {
  beforeEach(() => {
    resetBffRateLimiter();
    resetInFlightCheckouts();
  });

  afterEach(() => {
    resetInFlightCheckouts();
  });

  it("kosársession nélkül CART.SESSION_INVALID (401) hibát ad", async () => {
    const req = makeCheckoutRequest(VALID_PAYLOAD);
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false, code: "CART.SESSION_INVALID" });
  });

  it("sikeres checkoutnál visszaadja a nextAction-t, beállítja a guest order cookie-t és törli a kosár cookie-t", async () => {
    const req = makeCheckoutRequest(VALID_PAYLOAD, {
      cookie: encodeCartSession({ cartToken: "tok-1", nonce: "n-1" }),
    });
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
      isSecure: false,
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      ok: true,
      result: {
        orderId: 101,
        orderKey: "wc_order_xyz",
        redirectUrl: "https://secure.test.barion.com/Pay?Id=123",
      },
    });
    const guestCookie = res.cookies.get(getGuestOrderCookieName(gamerBrand.id));
    expect(guestCookie?.value).toBeTruthy();
    expect(guestCookie?.httpOnly).toBe(true);

    const cartCookie = res.cookies.get(getCartCookieName(gamerBrand.id));
    // Külső fizetőoldali redirect (`pending`) esetén a kosár-cookie megmarad/frissül,
    // hogy megszakított fizetésnél a vásárló kosara ne vesszen el.
    expect(cartCookie?.value).toBeTruthy();
  });

  it("azonnali sikeres fizetésnél (redirect nélkül) törli a kosár cookie-t", async () => {
    const req = makeCheckoutRequest(VALID_PAYLOAD, {
      cookie: encodeCartSession({ cartToken: "tok-imm", nonce: "n-imm" }),
    });
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      isSecure: false,
      getStoreClient: () =>
        createMockStoreClient({
          submitCheckout: vi.fn(async () => ({
            checkout: {
              order_id: 109,
              status: "processing",
              order_key: "wc_order_imm",
              customer_note: "",
              billing_address: {} as never,
              shipping_address: {} as never,
              payment_method: "stripe",
              payment_result: {
                payment_status: "success" as const,
                payment_details: [],
                redirect_url: "",
              },
              extensions: {},
            },
            cartToken: "t",
            nonce: "n",
          })),
        }),
    });

    expect(res.status).toBe(200);
    expect(res.cookies.get(getCartCookieName(gamerBrand.id))?.value).toBe("");
  });

  it("nem engedélyezett redirect_url host esetén CHECKOUT.REDIRECT_NOT_ALLOWED (502) hibát ad (KG-128)", async () => {
    const req = makeCheckoutRequest(VALID_PAYLOAD, {
      cookie: encodeCartSession({ cartToken: "tok-2", nonce: "n-2" }),
    });
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () =>
        createMockStoreClient({
          submitCheckout: vi.fn(async () => ({
            checkout: {
              order_id: 102,
              status: "pending",
              order_key: "wc_order_evil",
              customer_note: "",
              billing_address: {} as never,
              shipping_address: {} as never,
              payment_method: "barion",
              payment_result: {
                payment_status: "pending" as const,
                payment_details: [],
                redirect_url: "https://evil.example/phish",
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

  it("kg-headless hibakódokat mezőszintű hibára képez le", async () => {
    const req = makeCheckoutRequest(VALID_PAYLOAD, {
      cookie: encodeCartSession({ cartToken: "tok-3", nonce: "n-3" }),
    });
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () =>
        createMockStoreClient({
          submitCheckout: vi.fn(async () => {
            throw new WooError("CHECKOUT.VALIDATION_FAILED", "Bad tax", {
              status: 400,
              wooCode: "kg_invalid_tax_number",
            });
          }),
        }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      ok: false,
      code: "CHECKOUT.INVALID_TAX_NUMBER",
      fieldErrors: { taxNumber: expect.any(String) },
    });
  });

  it("párhuzamos dupla beküldést CHECKOUT.IN_PROGRESS (409) hibával elutasít", async () => {
    let resolveFirst!: () => void;
    const firstPending = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });

    const slowClient = createMockStoreClient({
      submitCheckout: vi.fn(async () => {
        await firstPending;
        return {
          checkout: {
            order_id: 105,
            status: "processing",
            order_key: "wc_order_105",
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

    const cookie = encodeCartSession({ cartToken: "tok-dup", nonce: "n-dup" });
    const req1 = makeCheckoutRequest(VALID_PAYLOAD, { cookie });
    const req2 = makeCheckoutRequest(VALID_PAYLOAD, { cookie });

    const p1 = handleSubmitCheckout(req1, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => slowClient,
    });
    const p2 = handleSubmitCheckout(req2, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => slowClient,
    });

    const res2 = await p2;
    expect(res2.status).toBe(409);
    expect(await res2.json()).toMatchObject({ ok: false, code: "CHECKOUT.IN_PROGRESS" });

    resolveFirst();
    const res1 = await p1;
    expect(res1.status).toBe(200);
  });

  it("checkoutSubmitSchema egyszerre jelzi a hibás adószámot és a hiányzó jogi nyilatkozatokat", () => {
    const parsed = checkoutSubmitSchema.safeParse({
      ...VALID_PAYLOAD,
      isCompany: true,
      companyName: "KincsGoblin Teszt Kft.",
      taxNumber: "12345-HIBAS",
      acceptTerms: false,
      acceptPaymentObligation: false,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const paths = parsed.error.issues.map((i) => i.path.join("."));
      expect(paths).toContain("taxNumber");
      expect(paths).toContain("acceptTerms");
      expect(paths).toContain("acceptPaymentObligation");
    }
  });

  it("rendelés létrejötte utáni elutasításnál visszaadja az orderId/orderKey-t, beállítja a vendég-cookie-t és törli a kosarat", async () => {
    const cartCookie = encodeCartSession({ cartToken: "tok-declined" });
    const req = makeCheckoutRequest(VALID_PAYLOAD, { cookie: cartCookie });
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () =>
        createMockStoreClient({
          submitCheckout: vi.fn(async () => ({
            checkout: {
              order_id: 555,
              status: "pending",
              order_key: "wc_order_555",
              customer_note: "",
              billing_address: {} as never,
              shipping_address: {} as never,
              payment_method: "barion",
              payment_result: {
                payment_status: "failure" as const,
                payment_details: [],
                redirect_url: "",
              },
              extensions: {},
            },
            cartToken: undefined,
            nonce: undefined,
          })),
        }),
    });

    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({
      ok: false,
      code: "CHECKOUT.PAYMENT_DECLINED",
      orderId: 555,
      orderKey: "wc_order_555",
    });
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${getGuestOrderCookieName(gamerBrand.id)}=`);
    expect(setCookie).toContain(`${getCartCookieName(gamerBrand.id)}=;`);
  });

  it("elutasítja a nem engedélyezett paymentData kulcsokat", async () => {
    const cartCookie = encodeCartSession({ cartToken: "tok-bad-pdata" });
    const req = makeCheckoutRequest(
      {
        ...VALID_PAYLOAD,
        paymentMethod: "stripe",
        paymentData: [{ key: "arbitrary_woo_post_key", value: "injected" }],
      },
      { cookie: cartCookie },
    );
    const res = await handleSubmitCheckout(req, {
      resolveBrand: () => gamerBrand,
      getStoreClient: () => createMockStoreClient(),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, code: "CHECKOUT.VALIDATION_FAILED" });
  });

  it("felszabadítja az in-flight zárat akkor is, ha a getStoreClient hibát dob", async () => {
    const cartCookie = encodeCartSession({ cartToken: "tok-throw-client" });
    const res1 = await handleSubmitCheckout(
      makeCheckoutRequest(VALID_PAYLOAD, { cookie: cartCookie }),
      {
        resolveBrand: () => gamerBrand,
        getStoreClient: () => {
          throw new Error("missing env");
        },
      },
    );
    expect(res1.status).toBe(503);

    const res2 = await handleSubmitCheckout(
      makeCheckoutRequest(VALID_PAYLOAD, { cookie: cartCookie }),
      {
        resolveBrand: () => gamerBrand,
        getStoreClient: () => createMockStoreClient(),
      },
    );
    expect(res2.status).toBe(200);
  });

  it("elutasítja a fizetési módot, ha a kosár payment_methods listájában nem szerepel (fail-closed metszet)", async () => {
    const cartCookie = encodeCartSession({ cartToken: "tok-cart-methods" });
    const submitSpy = vi.fn();
    const res = await handleSubmitCheckout(
      makeCheckoutRequest(VALID_PAYLOAD, { cookie: cartCookie }),
      {
        resolveBrand: () => gamerBrand,
        getStoreClient: () =>
          createMockStoreClient({
            getCart: vi.fn(async () => ({
              cart: { payment_methods: ["simplepay"] } as never,
              cartToken: "t",
              nonce: "n",
            })),
            submitCheckout: submitSpy,
          }),
      },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      ok: false,
      code: "CHECKOUT.VALIDATION_FAILED",
      fieldErrors: {
        paymentMethod: expect.any(String),
      },
    });
    expect(submitSpy).not.toHaveBeenCalled();
  });

  it("a Woo billing_address hibarészlete alapján a konkrét mezőre képezi le a fieldErrort", async () => {
    const cartCookie = encodeCartSession({ cartToken: "tok-postcode" });
    const res = await handleSubmitCheckout(
      makeCheckoutRequest(VALID_PAYLOAD, { cookie: cartCookie }),
      {
        resolveBrand: () => gamerBrand,
        getStoreClient: () =>
          createMockStoreClient({
            submitCheckout: vi.fn(async () => {
              throw new WooError("CHECKOUT.VALIDATION_FAILED", "Invalid billing postcode", {
                status: 400,
                wooCode: "rest_invalid_param",
                wooParams: { billing_address: "Invalid postcode" },
              });
            }),
          }),
      },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      ok: false,
      code: "CHECKOUT.VALIDATION_FAILED",
      fieldErrors: {
        "billingAddress.postcode": expect.any(String),
      },
    });
  });
});
