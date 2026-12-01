import { getBrandById, type Brand } from "@kg/brand-config";
import { isWooError } from "@kg/woo-client";
import type { RestOrder, RestOrderUpdateInput } from "@kg/woo-client/rest";
import { z } from "zod";

import { AppError, isAppError } from "../errors";
import type { BillingoDocument, BillingoPort } from "./billingo-port";
import { mapOrderToInvoiceDraft } from "./mapping";

export const issueInvoicePayloadSchema = z.object({
  brandId: z.string().min(1),
  orderId: z.number().int().positive(),
  /** Kézi újrapróba `invoice_uncertain` állapotú rendelésre, a Billingo-felület ellenőrzése után. */
  manualRetry: z.boolean().optional(),
});

export type IssueInvoicePayload = z.infer<typeof issueInvoicePayloadSchema>;

/** Woo rendelés-meta kulcsok: a számla adatai és a kiállítás állapota (ADR-0015). */
export const INVOICE_META = {
  documentId: "billingo_document_id",
  invoiceNumber: "billingo_invoice_number",
  publicUrl: "billingo_public_url",
  status: "kg_invoice_status",
} as const;

export const INVOICE_STATUS = {
  /** A `POST /documents` elindult; ha ezután a `vendor_id` lekérdezés sem sikerül, az eredmény bizonytalan. */
  pending: "pending",
  issued: "issued",
  uncertain: "invoice_uncertain",
} as const;

/** Csak fizetett rendelés számlázható. */
const INVOICEABLE_ORDER_STATUSES = new Set(["processing", "completed"]);

export type InvoiceOrderPort = {
  getOrder(id: number): Promise<RestOrder | null>;
  updateOrder(id: number, input: RestOrderUpdateInput): Promise<unknown>;
  addOrderNote(orderId: number, note: string): Promise<unknown>;
};

export type IssueInvoiceDeps = {
  woo: InvoiceOrderPort;
  billingo: BillingoPort;
  blockId: number;
  now?: () => Date;
};

export type IssueInvoiceResult = {
  brandId: string;
  orderId: number;
  vendorId: string;
  documentId: number;
  invoiceNumber: string;
  /** `created`: most jött létre; `recovered`: `vendor_id` alapján megtalálva; `already_issued`: a Woo-meta szerint kész. */
  outcome: "created" | "recovered" | "already_issued";
};

type VendorLookup =
  | { kind: "found"; document: BillingoDocument }
  | { kind: "not_found" }
  | { kind: "failed"; error: unknown };

/** A Billingo `vendor_id` egyedi kulcsa: `kg-<brand>-<orderId>` (a KG-16 story szabálya). */
export function buildInvoiceVendorId(brandId: string, orderId: number): string {
  return `kg-${brandId}-${orderId}`;
}

export function parseIssueInvoicePayload(payload: unknown): IssueInvoicePayload & { brand: Brand } {
  const parsed = issueInvoicePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError("JOB.INVALID_PAYLOAD", {
      cause: parsed.error,
      internalReason: parsed.error.message,
    });
  }
  const brand = getBrandById(parsed.data.brandId);
  if (!brand) {
    throw new AppError("BRAND.UNKNOWN_ID", {
      internalReason: `Ismeretlen brandId: ${parsed.data.brandId}`,
    });
  }
  return { ...parsed.data, brand };
}

function toBudapestDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function readMeta(order: RestOrder, key: string): string | undefined {
  const entry = order.meta_data.find((item) => item.key === key);
  if (entry === undefined) return undefined;
  const value =
    typeof entry.value === "string" || typeof entry.value === "number" ? String(entry.value) : "";
  return value.trim() || undefined;
}

async function callWoo<T>(step: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isWooError(error)) throw error;
    throw new AppError(
      error.code === "WOO.UNAVAILABLE" ? "WOO.UNAVAILABLE" : "WOO.INVALID_RESPONSE",
      {
        cause: error,
        internalReason: `Woo REST v3 hiba (${step}): ${error.code}${error.status ? ` ${error.status}` : ""}`,
      },
    );
  }
}

async function lookupByVendorId(billingo: BillingoPort, vendorId: string): Promise<VendorLookup> {
  try {
    const document = await billingo.findDocumentByVendorId(vendorId);
    return document ? { kind: "found", document } : { kind: "not_found" };
  } catch (error) {
    return { kind: "failed", error };
  }
}

/** A biztosan meg nem történt `POST /documents` hibái: ezek után nem kell `vendor_id` lekérdezés. */
function isDefinitelyNotCreated(error: unknown): boolean {
  return (
    isAppError(error) &&
    (error.code === "BILLINGO.AUTH_FAILED" || error.code === "BILLINGO.RATE_LIMITED")
  );
}

/**
 * `invoice_uncertain` jelölés (best-effort Woo-meta és belső megjegyzés), majd nem újrapróbálható
 * `INVOICE.UNCERTAIN` hiba: riasztás megy (`reportTaskFailure`), és kézi ellenőrzés következik.
 */
async function markUncertain(
  woo: InvoiceOrderPort,
  orderId: number,
  vendorId: string,
  cause: unknown,
): Promise<never> {
  try {
    await woo.updateOrder(orderId, {
      meta_data: [{ key: INVOICE_META.status, value: INVOICE_STATUS.uncertain }],
    });
    await woo.addOrderNote(
      orderId,
      `Billingo-számla: a kiállítás eredménye bizonytalan (vendor_id: ${vendorId}). Ellenőrizd a Billingo felületén; újrapróba csak kézzel (manualRetry).`,
    );
  } catch {
    // A jelölés hiánya nem okoz dupla számlát: minden újabb futás előbb a `vendor_id`-t kérdezi le.
  }
  throw new AppError("INVOICE.UNCERTAIN", {
    cause,
    internalReason: `A számla állapota bizonytalan (vendor_id: ${vendorId})`,
  });
}

async function createDocumentOnce(
  deps: IssueInvoiceDeps,
  order: RestOrder,
  vendorId: string,
  today: string,
): Promise<{ document: BillingoDocument; outcome: "created" | "recovered" }> {
  const draft = mapOrderToInvoiceDraft(order, { vendorId, blockId: deps.blockId, today });
  const partner = await deps.billingo.createPartner(draft.partner);

  await callWoo("updateOrder:pending", () =>
    deps.woo.updateOrder(order.id, {
      meta_data: [{ key: INVOICE_META.status, value: INVOICE_STATUS.pending }],
    }),
  );

  try {
    const document = await deps.billingo.createDocument({
      ...draft.document,
      partner_id: partner.id,
    });
    return { document, outcome: "created" };
  } catch (error) {
    if (isDefinitelyNotCreated(error)) throw error;

    // Bizonytalan válasz (hálózati hiba, időtúllépés, 5xx, érvénytelen válasz vagy elutasítás, pl. duplikált
    // `vendor_id`): vak újralétrehozás helyett a `vendor_id` dönt.
    const lookup = await lookupByVendorId(deps.billingo, vendorId);
    if (lookup.kind === "found") {
      return { document: lookup.document, outcome: "recovered" };
    }
    if (lookup.kind === "failed") {
      return markUncertain(deps.woo, order.id, vendorId, lookup.error);
    }
    if (isAppError(error) && !error.retryable) throw error;
    // Igazoltan nem jött létre: a Trigger.dev backoffal újrapróbálhatja (a következő futás is a lekérdezéssel indul).
    throw new AppError("BILLINGO.UNAVAILABLE", {
      cause: error,
      internalReason: `POST /documents sikertelen, vendor_id szerint nem jött létre (${vendorId})`,
    });
  }
}

/**
 * `issue-invoice` üzleti logika (ADR-0015), kettős idempotenciával: a Trigger.dev kulcs mellett minden
 * kiállítás előtt `GET /documents/vendor/{vendor_id}` ellenőrzés fut, és bizonytalan esetben nincs vak
 * újralétrehozás. Sztornó itt soha nem történik.
 */
export async function issueInvoiceForOrder(
  input: { brand: Brand; orderId: number; manualRetry?: boolean | undefined },
  deps: IssueInvoiceDeps,
): Promise<IssueInvoiceResult> {
  const { brand, orderId } = input;
  const vendorId = buildInvoiceVendorId(brand.id, orderId);
  const today = toBudapestDate((deps.now ?? (() => new Date()))());

  const order = await callWoo("getOrder", () => deps.woo.getOrder(orderId));
  if (!order) {
    throw new AppError("INVOICE.ORDER_NOT_FOUND", {
      internalReason: `A(z) ${orderId} rendelés nem található (${brand.id})`,
    });
  }

  const storedDocumentId = Number(readMeta(order, INVOICE_META.documentId));
  const storedPublicUrl = readMeta(order, INVOICE_META.publicUrl);
  const status = readMeta(order, INVOICE_META.status);

  let document: BillingoDocument;
  let outcome: IssueInvoiceResult["outcome"];

  if (Number.isInteger(storedDocumentId) && storedDocumentId > 0) {
    document = {
      id: storedDocumentId,
      invoiceNumber: readMeta(order, INVOICE_META.invoiceNumber) ?? "",
      cancelled: false,
    };
    outcome = "already_issued";
    if (storedPublicUrl) {
      return {
        brandId: brand.id,
        orderId,
        vendorId,
        documentId: document.id,
        invoiceNumber: document.invoiceNumber,
        outcome,
      };
    }
  } else {
    if (status === INVOICE_STATUS.uncertain && !input.manualRetry) {
      throw new AppError("INVOICE.UNCERTAIN", {
        internalReason: `invoice_uncertain rendelés, automatikus újrapróba tiltva (vendor_id: ${vendorId})`,
      });
    }
    if (!INVOICEABLE_ORDER_STATUSES.has(order.status)) {
      throw new AppError("INVOICE.ORDER_NOT_PAID", {
        internalReason: `Nem számlázható rendelésstátusz: ${order.status}`,
      });
    }

    const lookup = await lookupByVendorId(deps.billingo, vendorId);
    if (lookup.kind === "failed") {
      // Ha egy korábbi futás már elindította a `POST /documents`-et, a lekérdezés hibája bizonytalanná teszi az állapotot.
      if (status === INVOICE_STATUS.pending || status === INVOICE_STATUS.uncertain) {
        return markUncertain(deps.woo, orderId, vendorId, lookup.error);
      }
      throw lookup.error;
    }

    if (lookup.kind === "found") {
      document = lookup.document;
      outcome = "recovered";
    } else {
      ({ document, outcome } = await createDocumentOnce(deps, order, vendorId, today));
    }
  }

  let publicUrl: string | undefined;
  try {
    publicUrl = await deps.billingo.getPublicUrl(document.id);
  } catch {
    // Az aszinkron PDF-generálás miatt a link később is lekérhető (`INVOICE.PDF_NOT_READY`, késleltetett újrapróba).
    publicUrl = undefined;
  }

  const meta: Array<{ key: string; value: string }> = [
    { key: INVOICE_META.documentId, value: String(document.id) },
    { key: INVOICE_META.invoiceNumber, value: document.invoiceNumber },
    { key: INVOICE_META.status, value: INVOICE_STATUS.issued },
  ];
  if (publicUrl) meta.push({ key: INVOICE_META.publicUrl, value: publicUrl });
  await callWoo("updateOrder:issued", () => deps.woo.updateOrder(orderId, { meta_data: meta }));

  if (outcome !== "already_issued") {
    try {
      await deps.woo.addOrderNote(
        orderId,
        `Billingo-számla kiállítva: ${document.invoiceNumber || "-"} (dokumentum: ${document.id}).`,
      );
    } catch {
      // A megjegyzés csak tájékoztató; a számla adatai már a rendelés-metában vannak.
    }
  }

  if (!publicUrl) {
    throw new AppError("INVOICE.PDF_NOT_READY", {
      internalReason: `A(z) ${document.id} dokumentum nyilvános linkje még nem érhető el`,
    });
  }

  return {
    brandId: brand.id,
    orderId,
    vendorId,
    documentId: document.id,
    invoiceNumber: document.invoiceNumber,
    outcome,
  };
}
