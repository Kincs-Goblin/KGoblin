import { getBrandById, type Brand } from "@kg/brand-config";
import { isWooError } from "@kg/woo-client";
import type { RestOrder, RestOrderUpdateInput } from "@kg/woo-client/rest";
import { z } from "zod";

import { AppError, isAppError } from "../errors";
import type { BillingoDocument, BillingoPort } from "./billingo-port";
import { mapOrderToInvoiceDraft, orderTotalForints, toBudapestDate } from "./mapping";

export const issueInvoicePayloadSchema = z.object({
  brandId: z.string().min(1),
  orderId: z.number().int().positive(),
  /** Kézi újrapróba bizonytalan (`invoice_uncertain` vagy félbeszakadt `pending`) rendelésre, ellenőrzés után. */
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
  /** A `POST /documents` elindult, az eredménye még nincs rögzítve. */
  pending: "pending",
  /** Egy korábbi kísérlet igazoltan nem hozott létre számlát (pl. kapcsolódási hiba, elutasítás). */
  notCreated: "not_created",
  issued: "issued",
  uncertain: "invoice_uncertain",
  cancelled: "invoice_cancelled",
  totalMismatch: "invoice_total_mismatch",
} as const;

/** Csak fizetett rendelés számlázható. */
const INVOICEABLE_ORDER_STATUSES = new Set(["processing", "completed"]);

/**
 * A nyilvános link lekérésének várakozásai: az aszinkron PDF-generálás miatt a számla után néhány percig
 * próbálkozunk (Trigger.dev `wait.for`, a futás nem bukik el miatta). Utána a link egy későbbi futásban pótolható.
 */
export const PUBLIC_URL_WAITS_MS = [0, 15_000, 60_000, 120_000] as const;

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
  sleep?: (ms: number) => Promise<void>;
};

export type IssueInvoiceResult = {
  brandId: string;
  orderId: number;
  vendorId: string;
  documentId: number;
  invoiceNumber: string;
  /** `created`: most jött létre; `recovered`: `vendor_id` alapján megtalálva; `already_issued`: a Woo-meta szerint kész. */
  outcome: "created" | "recovered" | "already_issued";
  /** `null`, ha a PDF-link a várakozások után sem volt elérhető (egy későbbi futás pótolja). */
  publicUrl: string | null;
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

async function bestEffort(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch {
    // Tájékoztató írás (jelölés, megjegyzés): a hiánya nem okoz dupla számlát, mert minden futás a
    // `vendor_id` lekérdezéssel indul.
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

/** A `POST /documents` biztosan nem érte el a Billingót, vagy az még a feldolgozás előtt elutasította. */
function isDefinitelyNotCreated(error: unknown): boolean {
  return (
    isAppError(error) &&
    (error.code === "BILLINGO.CONNECT_FAILED" ||
      error.code === "BILLINGO.AUTH_FAILED" ||
      error.code === "BILLINGO.RATE_LIMITED")
  );
}

async function setStatus(woo: InvoiceOrderPort, orderId: number, status: string): Promise<void> {
  await woo.updateOrder(orderId, { meta_data: [{ key: INVOICE_META.status, value: status }] });
}

/**
 * `invoice_uncertain` jelölés (best-effort Woo-meta és belső megjegyzés), majd nem újrapróbálható
 * `INVOICE.UNCERTAIN` hiba: riasztás megy (`reportTaskFailure`), és kézi ellenőrzés következik.
 */
async function markUncertain(
  woo: InvoiceOrderPort,
  orderId: number,
  vendorId: string,
  reason: string,
  cause?: unknown,
): Promise<never> {
  await bestEffort(() => setStatus(woo, orderId, INVOICE_STATUS.uncertain));
  await bestEffort(() =>
    woo.addOrderNote(
      orderId,
      `Billingo-számla: a kiállítás eredménye bizonytalan (vendor_id: ${vendorId}). Ellenőrizd a Billingo felületén; újrapróba csak kézzel (manualRetry).`,
    ),
  );
  throw new AppError("INVOICE.UNCERTAIN", {
    cause,
    internalReason: `${reason} (vendor_id: ${vendorId})`,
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

  await callWoo("updateOrder:pending", () => setStatus(deps.woo, order.id, INVOICE_STATUS.pending));

  try {
    const document = await deps.billingo.createDocument({
      ...draft.document,
      partner_id: partner.id,
    });
    return { document, outcome: "created" };
  } catch (error) {
    if (isDefinitelyNotCreated(error)) {
      await bestEffort(() => setStatus(deps.woo, order.id, INVOICE_STATUS.notCreated));
      throw error;
    }

    // Minden más hiba után a `vendor_id` dönt. Ha a válasz kétértelmű volt (időtúllépés, küldés utáni hálózati
    // hiba, 5xx, érvénytelen válasz), a 404 is csak pillanatfelvétel: nincs automatikus újra-POST (ADR-0015).
    const lookup = await lookupByVendorId(deps.billingo, vendorId);
    if (lookup.kind === "found") {
      return { document: lookup.document, outcome: "recovered" };
    }
    if (lookup.kind === "not_found" && isAppError(error) && error.code === "BILLINGO.REJECTED") {
      // A 400/422 elutasítás a feldolgozás előtti végleges válasz (pl. érvénytelen adat).
      await bestEffort(() => setStatus(deps.woo, order.id, INVOICE_STATUS.notCreated));
      throw error;
    }
    return markUncertain(
      deps.woo,
      order.id,
      vendorId,
      lookup.kind === "failed"
        ? "Bizonytalan POST /documents után a vendor_id lekérdezés is sikertelen"
        : "Bizonytalan POST /documents, a vendor_id lekérdezés még nem találja",
      lookup.kind === "failed" ? lookup.error : error,
    );
  }
}

async function fetchPublicUrl(
  billingo: BillingoPort,
  documentId: number,
  sleep: (ms: number) => Promise<void>,
): Promise<string | null> {
  for (const waitMs of PUBLIC_URL_WAITS_MS) {
    if (waitMs > 0) await sleep(waitMs);
    try {
      return await billingo.getPublicUrl(documentId);
    } catch {
      // „Document PDF has not generated yet.” vagy átmeneti hiba: késleltetett újrapróba.
    }
  }
  return null;
}

/**
 * A talált vagy most létrehozott számla ellenőrzése: sztornózott vagy a Woo végösszegétől eltérő számla nem
 * lehet `issued`; jelölés, belső megjegyzés és nem újrapróbálható hiba (riasztás). Sztornó itt nem történik.
 */
async function verifyDocument(
  woo: InvoiceOrderPort,
  order: RestOrder,
  document: BillingoDocument,
): Promise<void> {
  let problem: { status: string; code: "INVOICE.DOCUMENT_CANCELLED" | "INVOICE.TOTAL_MISMATCH" };
  if (document.cancelled) {
    problem = { status: INVOICE_STATUS.cancelled, code: "INVOICE.DOCUMENT_CANCELLED" };
  } else if (
    document.grossTotal === undefined ||
    Math.round(document.grossTotal * 100) !== orderTotalForints(order) * 100
  ) {
    problem = { status: INVOICE_STATUS.totalMismatch, code: "INVOICE.TOTAL_MISMATCH" };
  } else {
    return;
  }

  await callWoo("updateOrder:needs-review", () =>
    woo.updateOrder(order.id, {
      meta_data: [
        { key: INVOICE_META.documentId, value: String(document.id) },
        { key: INVOICE_META.invoiceNumber, value: document.invoiceNumber },
        { key: INVOICE_META.status, value: problem.status },
      ],
    }),
  );
  await bestEffort(() =>
    woo.addOrderNote(
      order.id,
      `Billingo-számla ellenőrzése sikertelen (${problem.status}): ${document.invoiceNumber || "-"} (dokumentum: ${document.id}). Kézi ellenőrzés szükséges.`,
    ),
  );
  throw new AppError(problem.code, {
    internalReason: `${problem.status} (dokumentum: ${document.id})`,
  });
}

/**
 * `issue-invoice` üzleti logika (ADR-0015), kettős idempotenciával: a Trigger.dev kulcs (és a rendelésenkénti
 * sorosítás) mellett minden kiállítás előtt `GET /documents/vendor/{vendor_id}` ellenőrzés fut. Kétértelmű
 * eredménynél nincs vak újralétrehozás: `invoice_uncertain` és kézi döntés. Sztornó itt soha nem történik.
 */
export async function issueInvoiceForOrder(
  input: { brand: Brand; orderId: number; manualRetry?: boolean | undefined },
  deps: IssueInvoiceDeps,
): Promise<IssueInvoiceResult> {
  const { brand, orderId } = input;
  const vendorId = buildInvoiceVendorId(brand.id, orderId);
  const today = toBudapestDate((deps.now ?? (() => new Date()))());
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const order = await callWoo("getOrder", () => deps.woo.getOrder(orderId));
  if (!order) {
    throw new AppError("INVOICE.ORDER_NOT_FOUND", {
      internalReason: `A(z) ${orderId} rendelés nem található (${brand.id})`,
    });
  }

  const result = (
    document: BillingoDocument,
    outcome: IssueInvoiceResult["outcome"],
    publicUrl: string | null,
  ): IssueInvoiceResult => ({
    brandId: brand.id,
    orderId,
    vendorId,
    documentId: document.id,
    invoiceNumber: document.invoiceNumber,
    outcome,
    publicUrl,
  });

  const storedDocumentId = Number(readMeta(order, INVOICE_META.documentId));
  if (Number.isInteger(storedDocumentId) && storedDocumentId > 0) {
    // Ellenőrzésen elbukott, rögzített számla: kézi döntésig minden futás (a kézi újrapróba is) riaszt, és
    // linket sem kér hozzá; a vendor_id foglalt, új számla erre a rendelésre nem állítható ki.
    const storedStatus = readMeta(order, INVOICE_META.status);
    if (
      storedStatus === INVOICE_STATUS.cancelled ||
      storedStatus === INVOICE_STATUS.totalMismatch
    ) {
      throw new AppError(
        storedStatus === INVOICE_STATUS.cancelled
          ? "INVOICE.DOCUMENT_CANCELLED"
          : "INVOICE.TOTAL_MISMATCH",
        { internalReason: `${storedStatus} (dokumentum: ${storedDocumentId})` },
      );
    }
    // Már rögzített számla: legfeljebb a hiányzó PDF-linket pótoljuk, az állapotot nem írjuk felül.
    const stored: BillingoDocument = {
      id: storedDocumentId,
      invoiceNumber: readMeta(order, INVOICE_META.invoiceNumber) ?? "",
      cancelled: false,
      grossTotal: undefined,
    };
    const storedUrl = readMeta(order, INVOICE_META.publicUrl);
    if (storedUrl) return result(stored, "already_issued", storedUrl);

    const publicUrl = await fetchPublicUrl(deps.billingo, stored.id, sleep);
    if (publicUrl) {
      await callWoo("updateOrder:public-url", () =>
        deps.woo.updateOrder(orderId, {
          meta_data: [{ key: INVOICE_META.publicUrl, value: publicUrl }],
        }),
      );
    }
    return result(stored, "already_issued", publicUrl);
  }

  const status = readMeta(order, INVOICE_META.status);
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

  // `pending` meta számlaazonosító nélkül: egy korábbi futás elindította a POST-ot, de nem rögzítette az eredményét
  // (pl. a folyamat leállt). Ilyenkor a 404 sem bizonyíték, csak kézi döntés után hozunk létre újat.
  const unresolvedAttempt =
    status === INVOICE_STATUS.pending || status === INVOICE_STATUS.uncertain;

  let document: BillingoDocument;
  let outcome: "created" | "recovered";
  const lookup = await lookupByVendorId(deps.billingo, vendorId);
  if (lookup.kind === "failed") {
    if (unresolvedAttempt) {
      return markUncertain(
        deps.woo,
        orderId,
        vendorId,
        "Korábbi félbeszakadt kiállítás után a vendor_id lekérdezés sikertelen",
        lookup.error,
      );
    }
    throw lookup.error;
  }
  if (lookup.kind === "found") {
    document = lookup.document;
    outcome = "recovered";
  } else {
    if (status === INVOICE_STATUS.pending && !input.manualRetry) {
      return markUncertain(
        deps.woo,
        orderId,
        vendorId,
        "Korábbi félbeszakadt kiállítás (pending), a vendor_id lekérdezés nem találja",
      );
    }
    ({ document, outcome } = await createDocumentOnce(deps, order, vendorId, today));
  }

  await verifyDocument(deps.woo, order, document);

  await callWoo("updateOrder:issued", () =>
    deps.woo.updateOrder(orderId, {
      meta_data: [
        { key: INVOICE_META.documentId, value: String(document.id) },
        { key: INVOICE_META.invoiceNumber, value: document.invoiceNumber },
        { key: INVOICE_META.status, value: INVOICE_STATUS.issued },
      ],
    }),
  );
  await bestEffort(() =>
    deps.woo.addOrderNote(
      orderId,
      `Billingo-számla kiállítva: ${document.invoiceNumber || "-"} (dokumentum: ${document.id}).`,
    ),
  );

  const publicUrl = await fetchPublicUrl(deps.billingo, document.id, sleep);
  if (publicUrl) {
    await callWoo("updateOrder:public-url", () =>
      deps.woo.updateOrder(orderId, {
        meta_data: [{ key: INVOICE_META.publicUrl, value: publicUrl }],
      }),
    );
  }
  return result(document, outcome, publicUrl);
}
