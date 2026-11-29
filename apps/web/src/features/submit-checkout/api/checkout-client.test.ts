import { afterEach, describe, expect, it, vi } from "vitest";

import { errorCatalog } from "@/shared/lib/errors";

import {
  lookupOrderRequest,
  refreshOrderRequest,
  retryOrderPaymentRequest,
  submitCheckoutRequest,
} from "./checkout-client";

describe("checkout-client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hálózati hiba esetén sem dob kezeletlen kivételt, hanem APP.UNEXPECTED választ ad", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network error"));

    await expect(
      retryOrderPaymentRequest(42, { key: "wc_order_42", paymentMethod: "barion" }),
    ).resolves.toEqual({
      ok: false,
      code: "APP.UNEXPECTED",
      message: errorCatalog["APP.UNEXPECTED"].message,
    });

    await expect(
      lookupOrderRequest(42, { key: "wc_order_42", billingEmail: "a@b.hu" }),
    ).resolves.toEqual({
      ok: false,
      code: "APP.UNEXPECTED",
      message: errorCatalog["APP.UNEXPECTED"].message,
    });

    await expect(refreshOrderRequest(42, "wc_order_42")).resolves.toEqual({
      ok: false,
      code: "APP.UNEXPECTED",
      message: errorCatalog["APP.UNEXPECTED"].message,
    });

    await expect(
      submitCheckoutRequest({
        billingAddress: {
          firstName: "Elek",
          lastName: "Teszt",
          email: "elek@example.com",
          phone: "+36301234567",
          country: "HU",
          postcode: "1111",
          city: "Budapest",
          address1: "Fő utca 1.",
          address2: "",
        },
        sameAsBilling: true,
        isCompany: false,
        companyName: "",
        taxNumber: "",
        paymentMethod: "barion",
        customerNote: "",
        acceptTerms: true,
        acceptPaymentObligation: true,
      }),
    ).resolves.toEqual({
      ok: false,
      code: "APP.UNEXPECTED",
      message: errorCatalog["APP.UNEXPECTED"].message,
    });
  });

  it("nem BFF-formátumú JSON válaszra is APP.UNEXPECTED tartalék hibát ad", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Bad Gateway" }), {
        status: 502,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(refreshOrderRequest(42, "wc_order_42")).resolves.toEqual({
      ok: false,
      code: "APP.UNEXPECTED",
      message: errorCatalog["APP.UNEXPECTED"].message,
    });
  });
});
