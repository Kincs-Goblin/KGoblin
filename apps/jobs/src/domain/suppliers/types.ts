import { z } from "zod";

import { AppError } from "../errors";
import { buildBrandIdempotencyKey } from "../heartbeat";

/**
 * Beszállító-független domain-típusok a `SupplierPort` szerződéséhez.
 * Az adapter a saját (beszállítói) formátumát ezekre képezi le; a stabil kulcs a beszállítói SKU, mellette az EAN.
 */

/** ISO 4217 pénznem nagybetűvel (pl. `HUF`). */
const currencySchema = z.string().regex(/^[A-Z]{3}$/, "ISO 4217 pénznemkód kell");

/** EAN-8, UPC-A (12), EAN-13 vagy GTIN-14; csak számjegyek. */
const eanSchema = z.string().regex(/^(\d{8}|\d{12,14})$/, "Érvénytelen EAN/GTIN");

export const supplierCatalogItemSchema = z.object({
  /** Stabil üzleti kulcs: ez köti össze a feedet és a Woo-terméket (Woo meta mezőben). */
  supplierSku: z.string().trim().min(1),
  ean: eanSchema.nullable(),
  name: z.string().trim().min(1),
  /** Beszerzési ár minor unitban, ÁFA nélkül; az eladási árat a `domain/pricing` számolja. */
  costPriceMinor: z.number().int().nonnegative(),
  currency: currencySchema,
  /** Beszállítói készlet; `null`, ha a beszállító nem ad darabszámot. */
  stockQuantity: z.number().int().nonnegative().nullable(),
  /** Beszállítói kategória (a brand `supplierSync.categoryMap` képezi Woo-kategóriára); `null`, ha nincs. */
  category: z.string().trim().min(1).nullable().default(null),
  /** Beszállítói attribútumok név → érték (a brand `supplierSync.attributeMap` választja ki, mi kerül át). */
  attributes: z.record(z.string().trim().min(1), z.string().trim().min(1)).default({}),
});

export type SupplierCatalogItem = z.infer<typeof supplierCatalogItemSchema>;

/** A feed egy hibás sora: nem dobjuk el csendben, a feed-szinkron riportjába kerül. */
export type SupplierCatalogRejectedRow = {
  /** A sor azonosítója a beszállítói feedben (sorszám vagy saját azonosító). */
  rowRef: string;
  supplierSku: string | null;
  reason: string;
};

export type SupplierCatalog = {
  items: SupplierCatalogItem[];
  rejected: SupplierCatalogRejectedRow[];
  /** ISO 8601 időbélyeg. */
  fetchedAt: string;
};

/** A rendelés-továbbítás idempotencia-kulcsa, egyben a beszállító felé küldött saját hivatkozás. */
export const FORWARD_ORDER_TASK = "forward-order";

const forwardOrderReferenceSchema = z
  .string()
  .regex(
    /^forward-order:[a-z0-9][a-z0-9-]*:\S+$/,
    "A hivatkozás formátuma forward-order:<brand>:<orderId>",
  );

/** `forward-order:<brand>:<orderId>` - ugyanaz a kulcs, amivel a `forward-order` task indul. */
export function buildForwardOrderReference(brandId: string, orderId: string | number): string {
  return buildBrandIdempotencyKey(FORWARD_ORDER_TASK, brandId, String(orderId));
}

export const supplierOrderLineSchema = z.object({
  supplierSku: z.string().trim().min(1),
  quantity: z.number().int().positive(),
});

export const supplierShippingAddressSchema = z.object({
  name: z.string().trim().min(1),
  company: z.string().trim().min(1).optional(),
  addressLine1: z.string().trim().min(1),
  addressLine2: z.string().trim().min(1).optional(),
  postcode: z.string().trim().min(1),
  city: z.string().trim().min(1),
  /** ISO 3166-1 alpha-2 országkód. */
  country: z.string().regex(/^[A-Z]{2}$/, "ISO 3166-1 alpha-2 országkód kell"),
  phone: z.string().trim().min(1).optional(),
  email: z.email().optional(),
});

export const supplierOrderRequestSchema = z.object({
  orderReference: forwardOrderReferenceSchema,
  lines: z
    .array(supplierOrderLineSchema)
    .min(1)
    .refine(
      (lines) => new Set(lines.map((line) => line.supplierSku)).size === lines.length,
      "Egy SKU csak egy rendelési sorban szerepelhet",
    ),
  shippingAddress: supplierShippingAddressSchema,
  note: z.string().max(500).optional(),
});

export type SupplierOrderLine = z.infer<typeof supplierOrderLineSchema>;
export type SupplierShippingAddress = z.infer<typeof supplierShippingAddressSchema>;
export type SupplierOrderRequest = z.infer<typeof supplierOrderRequestSchema>;

export const supplierOrderLookupSchema = z.object({
  orderReference: forwardOrderReferenceSchema,
  /** Ha ismert (sikeres `placeOrder` után); bizonytalan kimenet után csak a hivatkozás van meg. */
  supplierOrderId: z.string().trim().min(1).optional(),
});

export type SupplierOrderLookup = z.infer<typeof supplierOrderLookupSchema>;

export const supplierOrderStatuses = [
  "accepted",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

export type SupplierOrderStatus = (typeof supplierOrderStatuses)[number];

export type SupplierTracking = {
  carrier: string;
  trackingNumber: string;
  trackingUrl: string | null;
};

export type SupplierOrderPlacement = {
  supplierOrderId: string;
  orderReference: string;
  status: SupplierOrderStatus;
  /** `true`, ha a beszállító ezt a hivatkozást már ismerte, és nem jött létre új rendelés. */
  duplicate: boolean;
};

export type SupplierOrderStatusResult = {
  supplierOrderId: string;
  orderReference: string;
  status: SupplierOrderStatus;
  tracking: SupplierTracking | null;
  /** ISO 8601 időbélyeg. */
  updatedAt: string;
};

function invalidPayload(subject: string, error: z.ZodError): AppError {
  // Csak a mezőútvonal és a hibakód kerül a hibába, az érték (név, cím, email) nem.
  const issues = error.issues
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.code}`)
    .join("; ");
  return new AppError("JOB.INVALID_PAYLOAD", {
    cause: error,
    internalReason: `Érvénytelen ${subject} (${issues})`,
  });
}

/** A beszállítónak küldött rendelés validálása küldés előtt; hibánál `JOB.INVALID_PAYLOAD`. */
export function parseSupplierOrderRequest(input: unknown): SupplierOrderRequest {
  const parsed = supplierOrderRequestSchema.safeParse(input);
  if (!parsed.success) throw invalidPayload("beszállítói rendelés", parsed.error);
  return parsed.data;
}

/** A státuszlekérdezés bemenetének validálása; hibánál `JOB.INVALID_PAYLOAD`. */
export function parseSupplierOrderLookup(input: unknown): SupplierOrderLookup {
  const parsed = supplierOrderLookupSchema.safeParse(input);
  if (!parsed.success) throw invalidPayload("beszállítói státuszlekérdezés", parsed.error);
  return parsed.data;
}
