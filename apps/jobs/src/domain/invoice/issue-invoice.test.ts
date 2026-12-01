import { brands } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { createBillingoClient } from "../../adapters/billingo/client";
import { createFakeBillingoServer } from "../../adapters/billingo/fake-server";
import { INVOICE_META, INVOICE_STATUS, issueInvoiceForOrder } from "./issue-invoice";
import { buildOrder, createFakeWoo } from "./testing";

const gamer = brands.find((brand) => brand.id === "gamer")!;
const input = { brand: gamer, orderId: 1001 };
const now = () => new Date("2026-12-01T12:00:00Z");

function setup(order = buildOrder()) {
  const server = createFakeBillingoServer();
  const billingo = createBillingoClient({
    apiKey: server.apiKey,
    baseUrl: "https://billingo.test/v3",
    fetchImpl: server.fetch,
  });
  const woo = createFakeWoo(order);
  const deps = { woo: woo.port, billingo, blockId: 4242, now };
  return { server, woo, deps };
}

describe("issueInvoiceForOrder: kiállítás és visszaírás", () => {
  it("magánszemély rendelésére partnert és számlát hoz létre, és visszaírja a Woo-metába", async () => {
    const { server, woo, deps } = setup();

    const result = await issueInvoiceForOrder(input, deps);

    expect(result).toEqual({
      brandId: "gamer",
      orderId: 1001,
      vendorId: "kg-gamer-1001",
      documentId: 9001,
      invoiceNumber: "KG-2026-000001",
      outcome: "created",
    });
    expect(server.partners).toHaveLength(1);
    expect(server.documents).toHaveLength(1);
    expect(server.documents[0]!.body).toMatchObject({
      vendor_id: "kg-gamer-1001",
      partner_id: server.partners[0]!.id,
      block_id: 4242,
      type: "invoice",
    });
    expect(woo.meta(INVOICE_META.documentId)).toBe("9001");
    expect(woo.meta(INVOICE_META.invoiceNumber)).toBe("KG-2026-000001");
    expect(woo.meta(INVOICE_META.publicUrl)).toBe("https://app.billingo.test/document-access/9001");
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.issued);
    expect(woo.notes).toEqual(["Billingo-számla kiállítva: KG-2026-000001 (dokumentum: 9001)."]);
  });

  it("céges rendelésnél a partner a kg-headless cégadataival jön létre", async () => {
    const { server, deps } = setup(
      buildOrder({
        meta_data: [
          { id: 1, key: "_billing_is_company", value: "yes" },
          { id: 2, key: "_billing_company_name", value: "Goblin Kincs Kft." },
          { id: 3, key: "_billing_tax_number", value: "12345678-2-42" },
        ],
      }),
    );

    await issueInvoiceForOrder(input, deps);

    expect(server.partners[0]!.body).toMatchObject({
      name: "Goblin Kincs Kft.",
      taxcode: "12345678-2-42",
      tax_type: "HAS_TAX_NUMBER",
    });
  });

  it("nem fizetett rendelésnél INVOICE.ORDER_NOT_PAID, Billingo-hívás nélkül", async () => {
    const { server, deps } = setup(buildOrder({ status: "pending", date_paid: null }));

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "INVOICE.ORDER_NOT_PAID",
      retryable: false,
    });
    expect(server.calls).toEqual([]);
  });

  it("leképezési hibánál nem hoz létre partnert és számlát", async () => {
    const { server, deps } = setup(buildOrder({ tax_lines: [] }));

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "INVOICE.MAPPING_FAILED",
    });
    expect(server.count("POST /partners")).toBe(0);
    expect(server.count("POST /documents")).toBe(0);
  });

  it("Woo-kiesésnél újrapróbálható WOO.UNAVAILABLE", async () => {
    const { server, woo, deps } = setup();
    woo.failNextGets(1);

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "WOO.UNAVAILABLE",
      retryable: true,
    });
    expect(server.calls).toEqual([]);
  });
});

describe("issueInvoiceForOrder: idempotencia (dupla kiállítás kizárva)", () => {
  it("dupla esemény: a második futás a Woo-meta alapján kész, nem hív Billingót", async () => {
    const { server, deps } = setup();

    await issueInvoiceForOrder(input, deps);
    const second = await issueInvoiceForOrder(input, deps);

    expect(second.outcome).toBe("already_issued");
    expect(second.documentId).toBe(9001);
    expect(server.count("POST /documents")).toBe(1);
    expect(server.documents).toHaveLength(1);
  });

  it("dupla esemény sikertelen Woo-visszaírás után: a vendor_id lekérdezés megtalálja, nincs második számla", async () => {
    const { server, woo, deps } = setup();
    woo.failNextUpdateWhen((update) =>
      (update.meta_data ?? []).some((entry) => entry.key === INVOICE_META.documentId),
    );

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "WOO.UNAVAILABLE",
      retryable: true,
    });
    const retry = await issueInvoiceForOrder(input, deps);

    expect(retry.outcome).toBe("recovered");
    expect(server.count("POST /documents")).toBe(1);
    expect(server.documents).toHaveLength(1);
    expect(woo.meta(INVOICE_META.documentId)).toBe("9001");
  });

  it("bizonytalan POST (a válasz elveszett, de létrejött): a vendor_id lekérdezés megtalálja", async () => {
    const { server, woo, deps } = setup();
    server.failNext("POST /documents", { kind: "network-after-commit" });

    const result = await issueInvoiceForOrder(input, deps);

    expect(result.outcome).toBe("recovered");
    expect(server.documents).toHaveLength(1);
    expect(server.count("GET /documents/vendor")).toBe(2);
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.issued);
  });

  it("bizonytalan POST, de igazoltan nem jött létre: újrapróbálható, a következő futás egyszer állít ki", async () => {
    const { server, woo, deps } = setup();
    server.failNext("POST /documents", { kind: "status", status: 503 });

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "BILLINGO.UNAVAILABLE",
      retryable: true,
    });
    expect(server.documents).toHaveLength(0);
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.pending);

    const retry = await issueInvoiceForOrder(input, deps);
    expect(retry.outcome).toBe("created");
    expect(server.documents).toHaveLength(1);
  });

  it("duplikált vendor_id elutasítás (422): a lekérdezés dönt, nincs második számla", async () => {
    const { server, deps } = setup();
    await issueInvoiceForOrder(input, deps);
    // A Woo-meta elveszett, és a kezdeti lekérdezés tévesen 404-et ad: a POST 422-vel elutasul.
    const { woo: freshWoo } = setup();
    server.failNext("GET /documents/vendor", { kind: "status", status: 404 });

    const result = await issueInvoiceForOrder(input, { ...deps, woo: freshWoo.port });

    expect(result.outcome).toBe("recovered");
    expect(server.documents).toHaveLength(1);
    expect(server.count("POST /documents")).toBe(2);
  });

  it("a POST és a vendor_id lekérdezés is bizonytalan: invoice_uncertain, riasztás, nincs vak újralétrehozás", async () => {
    const { server, woo, deps } = setup();
    server.failNext("POST /documents", { kind: "network-after-commit" });
    server.failNext("GET /documents/vendor", { kind: "none" }, { kind: "network" });

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "INVOICE.UNCERTAIN",
      retryable: false,
    });
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.uncertain);
    expect(woo.notes.at(-1)).toMatch(/bizonytalan \(vendor_id: kg-gamer-1001\)/);

    // Automatikus újrafuttatás: semmilyen Billingo-hívás, továbbra is kézi ellenőrzés.
    const callsBefore = server.calls.length;
    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "INVOICE.UNCERTAIN",
    });
    expect(server.calls.length).toBe(callsBefore);

    // Kézi újrapróba: a vendor_id lekérdezés megtalálja a már létrejött számlát.
    const manual = await issueInvoiceForOrder({ ...input, manualRetry: true }, deps);
    expect(manual.outcome).toBe("recovered");
    expect(server.documents).toHaveLength(1);
    expect(server.count("POST /documents")).toBe(1);
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.issued);
  });

  it("korábbi félbeszakadt POST (pending) után a lekérdezés hibája is invoice_uncertain", async () => {
    const order = buildOrder({
      meta_data: [{ id: 9, key: INVOICE_META.status, value: INVOICE_STATUS.pending }],
    });
    const { server, woo, deps } = setup(order);
    server.failNext("GET /documents/vendor", { kind: "network" });

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "INVOICE.UNCERTAIN",
    });
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.uncertain);
    expect(server.count("POST /documents")).toBe(0);
  });

  it("POST előtti lekérdezési hiba (nem volt korábbi POST) újrapróbálható, POST nélkül", async () => {
    const { server, woo, deps } = setup();
    server.failNext("GET /documents/vendor", { kind: "network" });

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "BILLINGO.UNAVAILABLE",
      retryable: true,
    });
    expect(server.count("POST /documents")).toBe(0);
    expect(woo.meta(INVOICE_META.status)).toBeUndefined();
  });

  it("hiányzó PDF-link: a dokumentum mentve, PDF_NOT_READY, a következő futás csak a linket kéri", async () => {
    const { server, woo, deps } = setup();
    server.failNext("GET /documents/public-url", { kind: "status", status: 400 });

    await expect(issueInvoiceForOrder(input, deps)).rejects.toMatchObject({
      code: "INVOICE.PDF_NOT_READY",
      retryable: true,
    });
    expect(woo.meta(INVOICE_META.documentId)).toBe("9001");
    expect(woo.meta(INVOICE_META.publicUrl)).toBeUndefined();

    const retry = await issueInvoiceForOrder(input, deps);
    expect(retry.outcome).toBe("already_issued");
    expect(woo.meta(INVOICE_META.publicUrl)).toBe("https://app.billingo.test/document-access/9001");
    expect(server.count("POST /documents")).toBe(1);
    expect(server.count("GET /documents/vendor")).toBe(1);
  });

  it("hitelesítési hibánál (401) nem újrapróbálható BILLINGO.AUTH_FAILED", async () => {
    const { server, deps } = setup();
    const badKey = createBillingoClient({
      apiKey: "rossz-kulcs",
      baseUrl: "https://billingo.test/v3",
      fetchImpl: server.fetch,
    });

    await expect(issueInvoiceForOrder(input, { ...deps, billingo: badKey })).rejects.toMatchObject({
      code: "BILLINGO.AUTH_FAILED",
      retryable: false,
    });
  });
});
