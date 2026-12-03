import { describe, expect, it, vi } from "vitest";

import { isAppError } from "../../domain/errors";
import { BILLINGO_API_BASE_URL, createBillingoClient } from "./client";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SECRET_KEY = "billingo-secret-key-123";

describe("createBillingoClient", () => {
  it("X-API-KEY fejléccel hívja az API v3 alap URL-t, és URL-kódolja a vendor_id-t", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        id: 9001,
        invoice_number: "KG-2026-000001",
        cancelled: false,
        type: "invoice",
      }),
    );
    const client = createBillingoClient({ apiKey: SECRET_KEY, fetchImpl: fetchMock });

    const doc = await client.findDocumentByVendorId("kg-gamer-1001/x");

    expect(doc).toEqual({
      id: 9001,
      invoiceNumber: "KG-2026-000001",
      cancelled: false,
      grossTotal: undefined,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BILLINGO_API_BASE_URL}/documents/vendor/kg-gamer-1001%2Fx`);
    expect((init.headers as Record<string, string>)["X-API-KEY"]).toBe(SECRET_KEY);
    expect(url).not.toContain(SECRET_KEY);
  });

  it("a vendor_id lekérdezés 404-re null-t ad (nincs ilyen bizonylat)", async () => {
    const client = createBillingoClient({
      apiKey: SECRET_KEY,
      fetchImpl: async () => jsonResponse({ error: { message: "Not found." } }, 404),
    });
    expect(await client.findDocumentByVendorId("kg-gamer-1")).toBeNull();
  });

  it("a HTTP-státuszokat stabil hibakódokra képezi, a kulcs és a hibaszöveg nélkül", async () => {
    const cases: Array<[number, string, boolean]> = [
      [401, "BILLINGO.AUTH_FAILED", false],
      [402, "BILLINGO.AUTH_FAILED", false],
      [422, "BILLINGO.REJECTED", false],
      [429, "BILLINGO.RATE_LIMITED", true],
      [500, "BILLINGO.UNAVAILABLE", true],
    ];
    for (const [status, code, retryable] of cases) {
      const client = createBillingoClient({
        apiKey: SECRET_KEY,
        fetchImpl: async () =>
          jsonResponse(
            {
              message: "The given data was invalid.",
              errors: [{ field: "partner.emails.0", message: "janos@example.test nem érvényes" }],
            },
            status,
          ),
      });
      const error = await client
        .createPartner({
          name: "Kovács János",
          address: {
            country_code: "HU",
            post_code: "1011",
            city: "Budapest",
            address: "Fő utca 1.",
          },
          emails: ["janos@example.test"],
          tax_type: "NO_TAX_NUMBER",
        })
        .then(
          () => undefined,
          (caught: unknown) => caught,
        );

      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(code);
        expect(error.retryable).toBe(retryable);
        expect(error.internalReason).not.toContain(SECRET_KEY);
        expect(error.internalReason).not.toContain("janos@example.test");
        if (status === 422) expect(error.internalReason).toContain("partner.emails.0");
      }
    }
  });

  it("a kapcsolódás előtti hibát (ECONNREFUSED, ENOTFOUND) BILLINGO.CONNECT_FAILED-ként jelzi", async () => {
    for (const code of ["ECONNREFUSED", "ENOTFOUND"]) {
      const client = createBillingoClient({
        apiKey: SECRET_KEY,
        fetchImpl: async () => {
          throw new TypeError("fetch failed", {
            cause: Object.assign(new Error(code), { code }),
          });
        },
      });
      await expect(client.findDocumentByVendorId("kg-gamer-1")).rejects.toMatchObject({
        code: "BILLINGO.CONNECT_FAILED",
        retryable: true,
      });
    }
  });

  it("a gross_total-t megtartja a végösszeg-ellenőrzéshez", async () => {
    const client = createBillingoClient({
      apiKey: SECRET_KEY,
      fetchImpl: async () =>
        jsonResponse({ id: 9001, invoice_number: "KG-1", cancelled: true, gross_total: 11480 }),
    });
    expect(await client.findDocumentByVendorId("kg-gamer-1001")).toEqual({
      id: 9001,
      invoiceNumber: "KG-1",
      cancelled: true,
      grossTotal: 11480,
    });
  });

  it("hálózati hibánál (pl. időtúllépés küldés után) BILLINGO.UNAVAILABLE-t dob, a kulcs nélkül", async () => {
    const client = createBillingoClient({
      apiKey: SECRET_KEY,
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(client.getPublicUrl(9001)).rejects.toMatchObject({
      code: "BILLINGO.UNAVAILABLE",
      retryable: true,
    });
  });

  it.each(["ECONNRESET", "UND_ERR_SOCKET"])(
    "küldés közbeni kapcsolatbontás (%s) BILLINGO.UNAVAILABLE, nem CONNECT_FAILED",
    async (code) => {
      const client = createBillingoClient({
        apiKey: SECRET_KEY,
        fetchImpl: async () => {
          throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
        },
      });
      await expect(client.getPublicUrl(9001)).rejects.toMatchObject({
        code: "BILLINGO.UNAVAILABLE",
      });
    },
  );

  it("a sémának nem megfelelő válaszra BILLINGO.INVALID_RESPONSE", async () => {
    const client = createBillingoClient({
      apiKey: SECRET_KEY,
      fetchImpl: async () => jsonResponse({ invoice_number: "id nélkül" }, 201),
    });
    await expect(
      client.createDocument({
        vendor_id: "kg-gamer-1",
        partner_id: 1,
        block_id: 1,
        type: "invoice",
        fulfillment_date: "2026-12-01",
        due_date: "2026-12-01",
        payment_method: "barion",
        language: "hu",
        currency: "HUF",
        electronic: false,
        paid: true,
        items: [],
        settings: { order_number: "1", round: "none" },
      }),
    ).rejects.toMatchObject({ code: "BILLINGO.INVALID_RESPONSE" });
  });
});
