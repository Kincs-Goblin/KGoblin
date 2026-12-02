import type { Brand } from "@kg/brand-config";
import { createRestClient } from "@kg/woo-client/rest";
import { AbortTaskRunError, logger, task } from "@trigger.dev/sdk";

import { createSupplierAdapter } from "../adapters/suppliers";
import { getBrandWooCredentials } from "../domain/env";
import { isAppError } from "../domain/errors";
import {
  forwardOrderToSupplier,
  parseForwardOrderPayload,
  type ForwardOrderPayload,
  type ForwardOrderResult,
  type ForwardOrderWooPort,
} from "../domain/orders";
import {
  FORWARD_ORDER_TASK,
  resolveSupplierAdapterName,
  type SupplierPort,
} from "../domain/suppliers";

/**
 * Rendelésenkénti sorosítás: egy `<brand>:<orderId>` kulcson egyszerre egy futás (`perKey: 1`), és mivel a
 * `concurrencyKey` nélküli futások (a runbook szerinti dashboard-újraküldés) a kulcsosokkal párhuzamosan futnának,
 * a task összesen is egy futást enged (`total: 1`). A két párhuzamos futás dupla továbbítást okozhatna, mert
 * mindkettő a `forward_pending` jelölés előtt olvasná a rendelést; a továbbítás kis volumenű, a sorosítás olcsó.
 */
export const FORWARD_ORDER_CONCURRENCY = { perKey: 1, total: 1 } as const;

/** Az indító (`apps/web` Woo-webhook) ugyanezt a formátumot használja `concurrencyKey`-ként. */
export function buildForwardOrderConcurrencyKey(brandId: string, orderId: number): string {
  return `${brandId}:${orderId}`;
}

export type ForwardOrderRuntime = {
  createWoo: (brand: Brand) => ForwardOrderWooPort;
  /** A beszállítói adapter és a neve (`SUPPLIER_ADAPTER`), amelyet a termék `_kg_supplier` metájával vetünk össze. */
  createSupplier: () => { supplier: SupplierPort; name: string };
};

const defaultRuntime: ForwardOrderRuntime = {
  createWoo: (brand) => createRestClient(getBrandWooCredentials(brand)),
  createSupplier: () => {
    const name = resolveSupplierAdapterName();
    return { supplier: createSupplierAdapter(name), name };
  },
};

function handleTaskError(error: unknown, payload: unknown): never {
  if (isAppError(error)) {
    // Az ok csak hivatkozást, azonosítót és hibakódot tartalmaz (cím, email, telefon nem); a riasztás az `onFailure`.
    logger.error("Forward order failed", {
      brandId: isRecord(payload) ? payload.brandId : undefined,
      orderId: isRecord(payload) ? payload.orderId : undefined,
      code: error.code,
      retryable: error.retryable,
      reason: error.internalReason,
    });
    if (!error.retryable) throw new AbortTaskRunError(`[${error.code}] ${error.userMessage}`);
  }
  throw error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * A task törzse: összerakja a brand Woo REST v3 kliensét és a `SUPPLIER_ADAPTER` szerinti beszállítót a
 * `domain/orders` logikája köré. Nem újrapróbálható hibánál (pl. `SUPPLIER.ORDER_FORWARD_UNCERTAIN`)
 * `AbortTaskRunError`; ekkor az `init.ts` `onFailure` hookja riaszt. Az újrapróbálható hiba (kapcsolódás küldés előtt,
 * Woo-kiesés) a task `retry` beállítása szerint backoff-fal újrafut.
 *
 * A `manualRetry` csak a futás első kísérletében érvényes. Ha egy kézi futás a `placeOrder` közben összeomlik, a
 * Trigger.dev-újrapróba `forward_pending`-et talál; ekkor az automatikus szabály kell (bizonytalan, nincs új küldés),
 * mert a hivatkozás szerinti keresés valódi beszállítónál késhet a létrejötthöz képest.
 */
export async function runForwardOrderTask(
  payload: ForwardOrderPayload,
  runtime: ForwardOrderRuntime = defaultRuntime,
  attemptNumber = 1,
): Promise<ForwardOrderResult> {
  try {
    const input = parseForwardOrderPayload(payload);
    const { supplier, name } = runtime.createSupplier();
    return await forwardOrderToSupplier(
      { ...input, manualRetry: input.manualRetry === true && attemptNumber === 1 },
      { woo: runtime.createWoo(input.brand), supplier, supplierName: name },
    );
  } catch (error) {
    handleTaskError(error, payload);
  }
}

/** `forward-order`: fizetett Woo-rendelés továbbítása a beszállítónak (KG-73). */
export const forwardOrderTask = task({
  id: FORWARD_ORDER_TASK,
  concurrency: FORWARD_ORDER_CONCURRENCY,
  retry: {
    maxAttempts: 6,
    minTimeoutInMs: 5_000,
    maxTimeoutInMs: 120_000,
    factor: 2,
    randomize: true,
  },
  run: async (payload: ForwardOrderPayload, { ctx }): Promise<ForwardOrderResult> => {
    const result = await runForwardOrderTask(payload, defaultRuntime, ctx.attempt.number);
    logger.info(
      result.outcome === "skipped_closed"
        ? "Closed order skipped, not forwarded"
        : "Order forwarded to supplier",
      { ...result },
    );
    return result;
  },
});
