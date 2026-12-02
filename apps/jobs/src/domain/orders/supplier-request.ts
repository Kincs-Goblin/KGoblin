import type { RestFulfillmentOrder, RestProduct } from "@kg/woo-client/rest";

import { SUPPLIER_META } from "../catalog-sync";
import { AppError, isAppError } from "../errors";
import { parseSupplierOrderRequest, type SupplierOrderRequest } from "../suppliers";

export type SupplierRequestContext = {
  /** A tételek termékei (REST v3 `products?include=`); a hiányzó termék tétele a Woo-SKU tartalékot kapja. */
  products: readonly RestProduct[];
  /** A futó beszállítói adapter neve (`SUPPLIER_ADAPTER`). */
  supplierName: string;
};

function optional(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function metaString(product: RestProduct | undefined, key: string): string | undefined {
  const value = product?.meta_data.find((entry) => entry.key === key)?.value;
  return typeof value === "string" || typeof value === "number"
    ? optional(String(value))
    : undefined;
}

function invalidOrder(reason: string, cause?: unknown): AppError {
  return new AppError("FORWARD.ORDER_INVALID", { cause, internalReason: reason });
}

/**
 * Woo-rendelésből beszállítói rendelés (`SupplierOrderRequest`).
 * - A beszállítói SKU forrása a termék `_kg_supplier_sku` metája (a KG-70 feed-szinkron írja, `SUPPLIER_META`); a tétel
 *   Woo-SKU-ja csak beszállítói meta nélküli terméknél tartalék (pl. kézzel felvett vagy seed-termék). Szinkronizált
 *   terméknél (van `_kg_supplier`) a `_kg_supplier_sku` hiánya fail-closed: a szerkeszthető Woo-SKU nem stabil kulcs.
 * - Ha a termék `_kg_supplier` metája más beszállítót jelöl, mint a futó adapter, a rendelés nem továbbítható.
 * - Variáció: a KG-70 csak egyszerű terméket hoz létre, így a variációra nincs beszállítói meta. A szülő termék
 *   `_kg_supplier_sku`-ja a variációt nem azonosítja, ezért ilyenkor a rendelés nem továbbítható; beszállítói meta
 *   nélküli szülőnél a variáció Woo-SKU-ja a tartalék.
 * - SKU nélküli tétel esetén a rendelés egésze nem továbbítható (fail-closed: részleges továbbítás nincs).
 * - Az azonos SKU-jú tételek mennyisége összeadódik, mert a beszállítói rendelésben egy SKU egy sor.
 * - A szállítási telefonszám hiányában a számlázási a tartalék (a futárnak kell); email nem megy a beszállítónak.
 * A hiba oka csak tételazonosítót, SKU-t, beszállító-azonosítót és mezőnevet tartalmaz, címadatot nem.
 */
export function buildSupplierOrderRequest(
  order: RestFulfillmentOrder,
  orderReference: string,
  context: SupplierRequestContext,
): SupplierOrderRequest {
  const productsById = new Map(context.products.map((product) => [product.id, product]));
  const problems: string[] = [];
  const quantities = new Map<string, number>();

  if (order.line_items.length === 0) problems.push("a rendelésben nincs tétel");
  for (const item of order.line_items) {
    const product = productsById.get(item.product_id);
    const productSupplier = metaString(product, SUPPLIER_META.supplier);
    if (productSupplier && productSupplier !== context.supplierName) {
      problems.push(`más beszállító terméke (tétel: ${item.id}, beszállító: ${productSupplier})`);
      continue;
    }
    const metaSku = metaString(product, SUPPLIER_META.supplierSku);
    const synced = Boolean(productSupplier || metaSku);
    if (item.variation_id > 0 && synced) {
      problems.push(`beszállítói termék variációja nem képezhető le (tétel: ${item.id})`);
      continue;
    }
    if (synced && !metaSku) {
      problems.push(`szinkronizált termék beszállítói SKU nélkül (tétel: ${item.id})`);
      continue;
    }
    const sku = synced ? metaSku : optional(item.sku);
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
