import type { RestFulfillmentOrder } from "@kg/woo-client/rest";

import { AppError, isAppError } from "../errors";
import { parseSupplierOrderRequest, type SupplierOrderRequest } from "../suppliers";

function optional(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function invalidOrder(reason: string, cause?: unknown): AppError {
  return new AppError("FORWARD.ORDER_INVALID", { cause, internalReason: reason });
}

/**
 * Woo-rendelésből beszállítói rendelés (`SupplierOrderRequest`).
 * - A tétel SKU-ja a beszállítói SKU (a feed-szinkron ezt írja a Woo-termékbe); SKU nélküli tétel esetén a rendelés
 *   egésze nem továbbítható (fail-closed: részleges továbbítás nincs).
 * - Az azonos SKU-jú tételek mennyisége összeadódik, mert a beszállítói rendelésben egy SKU egy sor.
 * - A szállítási telefonszám hiányában a számlázási a tartalék (a futárnak kell); email nem megy a beszállítónak.
 * A hiba oka csak tételazonosítót, SKU-t és mezőnevet tartalmaz, címadatot nem.
 */
export function buildSupplierOrderRequest(
  order: RestFulfillmentOrder,
  orderReference: string,
): SupplierOrderRequest {
  const problems: string[] = [];
  const quantities = new Map<string, number>();

  if (order.line_items.length === 0) problems.push("a rendelésben nincs tétel");
  for (const item of order.line_items) {
    const sku = optional(item.sku);
    if (!sku) {
      problems.push(`hiányzó SKU (tétel: ${item.id})`);
      continue;
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      problems.push(`érvénytelen mennyiség (tétel: ${item.id})`);
      continue;
    }
    quantities.set(sku, (quantities.get(sku) ?? 0) + item.quantity);
  }
  if (!order.shipping) problems.push("hiányzó szállítási cím");
  if (problems.length > 0) throw invalidOrder(problems.join("; "));

  const shipping = order.shipping!;
  const name = [shipping.first_name, shipping.last_name]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");

  try {
    return parseSupplierOrderRequest({
      orderReference,
      lines: [...quantities].map(([supplierSku, quantity]) => ({ supplierSku, quantity })),
      shippingAddress: {
        name,
        company: optional(shipping.company),
        addressLine1: shipping.address_1.trim(),
        addressLine2: optional(shipping.address_2),
        postcode: shipping.postcode.trim(),
        city: shipping.city.trim(),
        country: shipping.country.trim().toUpperCase(),
        phone: optional(shipping.phone) ?? optional(order.billing?.phone),
      },
    });
  } catch (error) {
    // A `parseSupplierOrderRequest` oka csak mezőútvonalat és hibakódot tartalmaz, értéket nem.
    if (isAppError(error) && error.code === "JOB.INVALID_PAYLOAD") {
      throw invalidOrder(error.internalReason ?? "érvénytelen beszállítói rendelés", error);
    }
    throw error;
  }
}
