import type { Brand } from "@kg/brand-config";
import { createRestClient } from "@kg/woo-client/rest";
import { AbortTaskRunError, logger, task } from "@trigger.dev/sdk";

import { createResendClient } from "../adapters/resend/client";
import {
  SEND_ORDER_CONFIRMATION_TASK_ID,
  parseOrderConfirmationPayload,
  sendOrderConfirmation,
  type OrderConfirmationPayload,
  type OrderConfirmationResult,
  type OrderEmailWooPort,
} from "../domain/email/order-confirmation";
import type { SendEmailDeps } from "../domain/email/send-email";
import { getBrandWooCredentials } from "../domain/env";
import { isAppError } from "../domain/errors";

/**
 * Rendelésenkénti sorosítás (`perKey: 1`), és a `concurrencyKey` nélküli futások (dashboard) miatt összesen is egy
 * futás (`total: 1`): két párhuzamos futás a `sending` jelölés előtt ugyanazt az állapotot olvasná.
 */
export const SEND_ORDER_CONFIRMATION_CONCURRENCY = { perKey: 1, total: 1 } as const;

export type SendOrderConfirmationRuntime = {
  createWoo: (brand: Brand) => OrderEmailWooPort;
  email: SendEmailDeps;
};

const defaultRuntime: SendOrderConfirmationRuntime = {
  createWoo: (brand) => createRestClient(getBrandWooCredentials(brand)),
  email: { createSender: (apiKey) => createResendClient({ apiKey }) },
};

const brandIdPattern = /^[a-z][a-z0-9-]{0,63}$/;

/** A validálatlan payloadból csak a formailag ellenőrzött brand- és rendelés-azonosító kerülhet logba. */
function loggableReference(payload: unknown): { brandId?: string; orderId?: number } {
  if (!payload || typeof payload !== "object") return {};
  const { brandId, orderId } = payload as Record<string, unknown>;
  return {
    ...(typeof brandId === "string" && brandIdPattern.test(brandId) ? { brandId } : {}),
    ...(typeof orderId === "number" && Number.isSafeInteger(orderId) ? { orderId } : {}),
  };
}

/**
 * A task törzse. A nem újrapróbálható hibát (`EMAIL.SEND_UNCERTAIN`, `EMAIL.ORDER_*`, `JOB.CONFIG_MISSING`)
 * `AbortTaskRunError`-rá alakítja, így nincs vak újrapróba, és az `init.ts` `onFailure` hookja riaszt; a biztosan el
 * nem ment levél hibája (Woo-kiesés, kapcsolódási hiba, 429) újrapróbálható marad. A váratlan hiba `APP.UNEXPECTED`,
 * nyers üzenet nélkül. A Replay-futás nem kell külön tiltani: a Woo-meta (`sent`/`sending`) a 24 órán túli ismétlést is
 * megfogja. Csak brandet, rendelés-azonosítót, hibakódot és PII-mentes okot logol.
 */
export async function runSendOrderConfirmationTask(
  payload: OrderConfirmationPayload,
  runtime: SendOrderConfirmationRuntime = defaultRuntime,
): Promise<OrderConfirmationResult> {
  try {
    const input = parseOrderConfirmationPayload(payload);
    const result = await sendOrderConfirmation(input, {
      createWoo: () => runtime.createWoo(input.brand),
      email: runtime.email,
    });
    logger.info("Order confirmation email", { ...result });
    return result;
  } catch (error) {
    const reference = loggableReference(payload);
    if (!isAppError(error)) {
      logger.error("Order confirmation email not sent", {
        ...reference,
        code: "APP.UNEXPECTED",
        errorName: error instanceof Error ? error.name : typeof error,
      });
      throw new AbortTaskRunError("[APP.UNEXPECTED] Váratlan hiba a rendelés-visszaigazolásban.");
    }
    const fields = { ...reference, code: error.code, reason: error.internalReason };
    if (!error.retryable) {
      logger.error("Order confirmation email not sent", fields);
      throw new AbortTaskRunError(`[${error.code}] ${error.userMessage}`);
    }
    logger.warn("Order confirmation email not sent, will retry", fields);
    throw error;
  }
}

/** `send-order-confirmation` (KG-86): rendelés-visszaigazoló email fizetett Woo-rendelésre. */
export const sendOrderConfirmationTask = task({
  id: SEND_ORDER_CONFIRMATION_TASK_ID,
  concurrency: SEND_ORDER_CONFIRMATION_CONCURRENCY,
  retry: {
    maxAttempts: 5,
    minTimeoutInMs: 2_000,
    maxTimeoutInMs: 60_000,
    factor: 2,
    randomize: true,
  },
  run: (payload: OrderConfirmationPayload): Promise<OrderConfirmationResult> =>
    runSendOrderConfirmationTask(payload),
});
