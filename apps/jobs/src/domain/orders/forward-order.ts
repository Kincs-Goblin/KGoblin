import { getBrandById, type Brand } from "@kg/brand-config";
import { isWooError } from "@kg/woo-client";
import type {
  RestFulfillmentOrder,
  RestListProductsQuery,
  RestOrderUpdateInput,
  RestProduct,
} from "@kg/woo-client/rest";
import { z } from "zod";

import { AppError, isAppError } from "../errors";
import {
  buildForwardOrderReference,
  type SupplierOrderPlacement,
  type SupplierOrderRequest,
  type SupplierPort,
} from "../suppliers";
import { buildSupplierOrderRequest } from "./supplier-request";

/**
 * A `forward-order` task payloadja. Szerződés az indítóval (`apps/web` Woo-webhook): `{ brandId, orderId }`.
 * A `manualRetry`-t csak a runbook szerinti kézi újraküldés állítja be (Trigger.dev dashboard); a task csak a futás első
 * kísérletében veszi figyelembe (`trigger/forward-order.ts`).
 */
export const forwardOrderPayloadSchema = z.object({
  brandId: z.string().min(1),
  orderId: z.number().int().positive(),
  manualRetry: z.boolean().optional(),
});

export type ForwardOrderPayload = z.infer<typeof forwardOrderPayloadSchema>;

/** Woo rendelés-meta kulcsok: a továbbítás eredménye és állapota (a Woo-rendelés az állapottár). */
export const FORWARD_META = {
  status: "kg_forward_status",
  supplierOrderId: "kg_supplier_order_id",
  forwardedAt: "kg_supplier_forwarded_at",
} as const;

export const FORWARD_STATUS = {
  /** A `placeOrder` elindult, az eredménye még nincs rögzítve. */
  pending: "forward_pending",
  /** Egy korábbi kísérlet biztosan nem jutott el a beszállítóhoz (pl. kapcsolódási hiba). */
  notSent: "forward_not_sent",
  forwarded: "forwarded",
  /** A kérés elérhette a beszállítót, de nincs egyértelmű válasz: kézi ellenőrzés, nincs automatikus újraküldés. */
  uncertain: "forward_uncertain",
  /** A beszállító egyértelműen elutasította. */
  rejected: "forward_rejected",
} as const;

/** Csak fizetett, teljesítésre váró rendelés továbbítható. */
const FORWARDABLE_ORDER_STATUS = "processing";

/**
 * Lezárt, nem teljesítendő rendelés: ha a webhook és a futás között ide váltott, a futás hiba és riasztás nélkül
 * kihagyja. Más nem fizetett állapot (pl. `pending`, `on-hold`, `completed`) továbbra is riaszt.
 */
const CLOSED_ORDER_STATUSES: ReadonlySet<string> = new Set([
  "cancelled",
  "refunded",
  "failed",
  "trash",
]);

/** A REST v3 `per_page` felső korlátja; ennyi termék-azonosító mehet egy `include` kérésbe. */
const PRODUCTS_PER_REQUEST = 100;

/** A `forward_not_sent` jelölés írása ennyiszer próbálkozik egy kísérleten belül (lásd `markNotSent`). */
const NOT_SENT_WRITE_ATTEMPTS = 3;

const RUNBOOK = "docs/runbooks/forward-order.md";

export type ForwardOrderWooPort = {
  getFulfillmentOrder(id: number): Promise<RestFulfillmentOrder | null>;
  listProducts(query: RestListProductsQuery): Promise<RestProduct[]>;
  updateOrder(id: number, input: RestOrderUpdateInput): Promise<unknown>;
  addOrderNote(orderId: number, note: string): Promise<unknown>;
};

export type ForwardOrderDeps = {
  woo: ForwardOrderWooPort;
  supplier: SupplierPort;
  /** A futó beszállítói adapter neve (`SUPPLIER_ADAPTER`); a termék `_kg_supplier` metájával vetjük össze. */
  supplierName: string;
  now?: () => Date;
};

export type ForwardOrderResult = {
  brandId: string;
  orderId: number;
  orderReference: string;
  /** `null`, ha a futás a lezárt rendelést kihagyta (`skipped_closed`). */
  supplierOrderId: string | null;
  /**
   * `forwarded`: most jött létre; `recovered`: a beszállító már ismerte a hivatkozást (kézi újraküldésnél vagy
   * idempotens beszállítónál); `already_forwarded`: a Woo-meta szerint kész, beszállítói hívás nem történt;
   * `skipped_closed`: a rendelés közben lezárult (pl. `cancelled`), beszállítói hívás nem történt.
   */
  outcome: "forwarded" | "recovered" | "already_forwarded" | "skipped_closed";
};

export function parseForwardOrderPayload(payload: unknown): ForwardOrderPayload & { brand: Brand } {
  const parsed = forwardOrderPayloadSchema.safeParse(payload);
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

function readMeta(order: RestFulfillmentOrder, key: string): string | undefined {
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
    // Tájékoztató írás (állapotjelölés, megjegyzés): a hiánya nem okoz dupla továbbítást, mert a `forward_pending`
    // jelölés megmarad, és minden későbbi futás azt bizonytalannak tekinti.
  }
}

function setStatus(woo: ForwardOrderWooPort, orderId: number, status: string): Promise<unknown> {
  return woo.updateOrder(orderId, { meta_data: [{ key: FORWARD_META.status, value: status }] });
}

/**
 * A `forward_not_sent` jelölés néhány próbával: ha nem sikerül, a következő kísérlet `forward_pending`-et lát, és a
 * biztosan meg nem történt küldésből is bizonytalan eset (kézi munka) lesz. Ez biztonságos, de kerülendő.
 */
async function markNotSent(woo: ForwardOrderWooPort, orderId: number): Promise<void> {
  for (let attempt = 1; attempt <= NOT_SENT_WRITE_ATTEMPTS; attempt += 1) {
    try {
      await setStatus(woo, orderId, FORWARD_STATUS.notSent);
      return;
    } catch {
      // Következő próba; az utolsó után a `forward_pending` marad (konzervatív).
    }
  }
}

/** A tételek termékei egy (legfeljebb 100 azonosítónként egy) REST v3 kéréssel, a beszállítói meta miatt. */
async function fetchLineProducts(
  woo: ForwardOrderWooPort,
  order: RestFulfillmentOrder,
): Promise<RestProduct[]> {
  const ids = [...new Set(order.line_items.map((item) => item.product_id).filter((id) => id > 0))];
  const products: RestProduct[] = [];
  for (let i = 0; i < ids.length; i += PRODUCTS_PER_REQUEST) {
    const chunk = ids.slice(i, i + PRODUCTS_PER_REQUEST);
    products.push(
      ...(await callWoo("listProducts", () =>
        woo.listProducts({ include: chunk, perPage: chunk.length, status: "any" }),
      )),
    );
  }
  return products;
}

/** A `placeOrder` biztosan nem érte el a beszállítót (a port szerződése szerint). */
function isDefinitelyNotSent(error: unknown): error is AppError {
  return (
    isAppError(error) &&
    (error.code === "SUPPLIER.UNAVAILABLE" || error.code === "JOB.INVALID_PAYLOAD")
  );
}

/**
 * `forward_uncertain` jelölés (best-effort Woo-meta és admin-megjegyzés), majd nem újrapróbálható
 * `SUPPLIER.ORDER_FORWARD_UNCERTAIN`: a riasztás az `onFailure` hookból megy, és kézi ellenőrzés következik.
 */
async function markUncertain(
  woo: ForwardOrderWooPort,
  orderId: number,
  orderReference: string,
  reason: string,
  cause?: unknown,
): Promise<never> {
  await bestEffort(() => setStatus(woo, orderId, FORWARD_STATUS.uncertain));
  await bestEffort(() =>
    woo.addOrderNote(
      orderId,
      `Beszállítói továbbítás: az eredmény bizonytalan (hivatkozás: ${orderReference}). Automatikus újraküldés nincs; ellenőrizd a beszállítónál, majd a ${RUNBOOK} szerint járj el.`,
    ),
  );
  throw new AppError("SUPPLIER.ORDER_FORWARD_UNCERTAIN", {
    cause,
    internalReason: `${reason} (hivatkozás: ${orderReference})`,
  });
}

/**
 * Kézi újraküldésnél előbb a hivatkozással megnézzük, létezik-e már a rendelés a beszállítónál; csak
 * `SUPPLIER.ORDER_NOT_FOUND` esetén megy új `placeOrder`. Minden más hibát a hívó bizonytalan kimenetként kezel.
 */
async function findExistingSupplierOrder(
  supplier: SupplierPort,
  orderReference: string,
): Promise<string | null> {
  try {
    const existing = await supplier.getOrderStatus({ orderReference });
    return existing.supplierOrderId;
  } catch (error) {
    if (isAppError(error) && error.code === "SUPPLIER.ORDER_NOT_FOUND") return null;
    throw error;
  }
}

/**
 * `forward-order` üzleti logika (`jobs-and-suppliers.md` → Szabályok), kettős idempotenciával: a Trigger.dev kulcs
 * (`forward-order:<brand>:<orderId>`) és a rendelésenkénti sorosítás mellett a Woo-meta az állapottár.
 * - Ha a meta szerint már továbbítva: nincs beszállítói hívás.
 * - A `placeOrder` előtt kötelezően `forward_pending` jelölés kerül a rendelésre (ha ez nem sikerül, nincs küldés).
 * - Küldés előtti hiba (`SUPPLIER.UNAVAILABLE`): `forward_not_sent`, a hiba újrapróbálható (Trigger.dev backoff).
 * - Minden más, nem egyértelmű kimenet (időtúllépés küldés után, ismeretlen hiba): `forward_uncertain`, riasztás,
 *   nincs második hívás. A `forward_pending` megtalálása egy későbbi futásban szintén bizonytalan eset.
 * - Bizonytalan, elutasított vagy félbeszakadt állapotból csak kézi újraküldés (`manualRetry`) indít újra; az előbb a
 *   hivatkozással keres a beszállítónál, és csak „nincs ilyen rendelés” válasznál küld.
 * A függvény maga nem párhuzamosság-biztos (a Woo REST v3-ban nincs feltételes írás): két egyidejű futás a
 * `forward_pending` jelölés előtt ugyanazt az állapotot olvashatná. A sorosítást a task `concurrency` beállítása adja.
 */
export async function forwardOrderToSupplier(
  input: { brand: Brand; orderId: number; manualRetry?: boolean | undefined },
  deps: ForwardOrderDeps,
): Promise<ForwardOrderResult> {
  const { brand, orderId } = input;
  const { woo, supplier, supplierName } = deps;
  const now = deps.now ?? (() => new Date());
  const orderReference = buildForwardOrderReference(brand.id, orderId);
  const result = (
    supplierOrderId: string | null,
    outcome: ForwardOrderResult["outcome"],
  ): ForwardOrderResult => ({
    brandId: brand.id,
    orderId,
    orderReference,
    supplierOrderId,
    outcome,
  });

  const order = await callWoo("getFulfillmentOrder", () => woo.getFulfillmentOrder(orderId));
  if (!order) {
    throw new AppError("FORWARD.ORDER_NOT_FOUND", {
      internalReason: `A(z) ${orderId} rendelés nem található (${brand.id})`,
    });
  }

  const storedSupplierOrderId = readMeta(order, FORWARD_META.supplierOrderId);
  if (storedSupplierOrderId) return result(storedSupplierOrderId, "already_forwarded");

  const status = readMeta(order, FORWARD_META.status);
  if (!input.manualRetry) {
    if (status === FORWARD_STATUS.pending) {
      return markUncertain(
        woo,
        orderId,
        orderReference,
        "Korábbi félbeszakadt továbbítás (forward_pending), automatikus újraküldés tiltva",
      );
    }
    if (status === FORWARD_STATUS.uncertain) {
      throw new AppError("SUPPLIER.ORDER_FORWARD_UNCERTAIN", {
        internalReason: `forward_uncertain rendelés, automatikus újraküldés tiltva (hivatkozás: ${orderReference})`,
      });
    }
    if (status === FORWARD_STATUS.rejected) {
      throw new AppError("SUPPLIER.ORDER_REJECTED", {
        internalReason: `forward_rejected rendelés, automatikus újraküldés tiltva (hivatkozás: ${orderReference})`,
      });
    }
  }

  if (CLOSED_ORDER_STATUSES.has(order.status)) return result(null, "skipped_closed");
  if (order.status !== FORWARDABLE_ORDER_STATUS) {
    throw new AppError("FORWARD.ORDER_NOT_PAID", {
      internalReason: `Nem továbbítható rendelésstátusz: ${order.status}`,
    });
  }

  const products = await fetchLineProducts(woo, order);
  let request: SupplierOrderRequest;
  try {
    request = buildSupplierOrderRequest(order, orderReference, { products, supplierName });
  } catch (error) {
    if (isAppError(error) && error.code === "FORWARD.ORDER_INVALID") {
      await bestEffort(() =>
        woo.addOrderNote(
          orderId,
          `Beszállítói továbbítás nem indult: a rendelés nem képezhető le (${error.internalReason ?? "ismeretlen ok"}). Javítás után kézi újraküldés: ${RUNBOOK}.`,
        ),
      );
    }
    throw error;
  }

  // A `forward_pending` jelölés minden beszállítói művelet előtt kötelező, a kézi keresés előtt is. Ha ez a Woo-írás nem
  // sikerül, még semmi nem történt (újrapróbálható Woo-hiba). Utána minden félbemaradt kimenet (keresési hiba,
  // összeomlás, sikertelen rögzítés) `forward_pending` vagy `forward_uncertain` állapotot hagy, amelyből automatikus
  // futás (a Trigger.dev-újrapróba és egy későbbi webhook sem) nem küld.
  await callWoo("updateOrder:pending", () => setStatus(woo, orderId, FORWARD_STATUS.pending));

  // Kézi újraküldésnél az előzetes keresés állapottól függetlenül fut: a `forward_not_sent` is csak az adapter
  // szerződésén múlik, a keresés pedig olcsó és ritka. Ha a keresés nem egyértelmű (nem „nincs ilyen rendelés”), a
  // rendelés bizonytalan lesz, és nincs küldés.
  let placement: Pick<SupplierOrderPlacement, "supplierOrderId" | "duplicate">;
  let existingId: string | null = null;
  if (input.manualRetry) {
    try {
      existingId = await findExistingSupplierOrder(supplier, orderReference);
    } catch (error) {
      return markUncertain(
        woo,
        orderId,
        orderReference,
        isAppError(error)
          ? `Kézi újraküldés: a hivatkozás szerinti keresés nem egyértelmű (${error.code})`
          : "Kézi újraküldés: váratlan hiba a hivatkozás szerinti keresésben",
        error,
      );
    }
  }
  if (existingId) {
    placement = { supplierOrderId: existingId, duplicate: true };
  } else {
    try {
      placement = await supplier.placeOrder(request);
    } catch (error) {
      if (isDefinitelyNotSent(error)) {
        await markNotSent(woo, orderId);
        throw error;
      }
      if (isAppError(error) && error.code === "SUPPLIER.ORDER_REJECTED") {
        await bestEffort(() => setStatus(woo, orderId, FORWARD_STATUS.rejected));
        await bestEffort(() =>
          woo.addOrderNote(
            orderId,
            `Beszállítói továbbítás: a beszállító elutasította a rendelést (hivatkozás: ${orderReference}). Kézi intézkedés: ${RUNBOOK}.`,
          ),
        );
        throw error;
      }
      return markUncertain(
        woo,
        orderId,
        orderReference,
        isAppError(error)
          ? `Bizonytalan placeOrder kimenet (${error.code})`
          : "Váratlan hiba a placeOrder közben",
        error,
      );
    }
  }

  try {
    await woo.updateOrder(orderId, {
      meta_data: [
        { key: FORWARD_META.supplierOrderId, value: placement.supplierOrderId },
        { key: FORWARD_META.forwardedAt, value: now().toISOString() },
        { key: FORWARD_META.status, value: FORWARD_STATUS.forwarded },
      ],
    });
  } catch (error) {
    // A beszállítónál a rendelés megvan, de a Woo nem tudja: a beszállítói művelet előtt megírt `forward_pending` miatt
    // minden későbbi futás bizonytalannak látja (a megtalált rendelés ágán is), így dupla továbbítás nem lesz; a
    // beszállítói azonosítót kézzel kell rögzíteni.
    throw new AppError("FORWARD.RECORD_FAILED", {
      cause: error,
      internalReason: `Beszállítói azonosító: ${placement.supplierOrderId} (hivatkozás: ${orderReference})`,
    });
  }

  await bestEffort(() =>
    woo.addOrderNote(
      orderId,
      placement.duplicate
        ? `Beszállítói továbbítás: a rendelés már létezett a beszállítónál, rögzítve. Beszállítói azonosító: ${placement.supplierOrderId} (hivatkozás: ${orderReference}).`
        : `Rendelés továbbítva a beszállítónak. Beszállítói azonosító: ${placement.supplierOrderId} (hivatkozás: ${orderReference}).`,
    ),
  );

  return result(placement.supplierOrderId, placement.duplicate ? "recovered" : "forwarded");
}
