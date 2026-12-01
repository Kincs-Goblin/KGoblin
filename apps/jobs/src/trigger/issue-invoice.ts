import { createRestClient } from "@kg/woo-client/rest";
import { AbortTaskRunError, idempotencyKeys, logger, task } from "@trigger.dev/sdk";
import { z } from "zod";

import { createBillingoClient } from "../adapters/billingo/client";
import { getBrandBillingoConfig, getBrandWooCredentials } from "../domain/env";
import { AppError, isAppError } from "../domain/errors";
import { buildBrandIdempotencyKey } from "../domain/heartbeat";
import {
  issueInvoiceForOrder,
  parseIssueInvoicePayload,
  type IssueInvoicePayload,
  type IssueInvoiceResult,
} from "../domain/invoice/issue-invoice";

function handleTaskError(error: unknown): never {
  if (isAppError(error) && !error.retryable) {
    throw new AbortTaskRunError(`[${error.code}] ${error.userMessage}`);
  }
  throw error;
}

/**
 * `issue-invoice` (ADR-0015): fizetett Woo-rendelésből Billingo-számla API v3-mal.
 * Vékony wrapper: a brand Woo REST v3 és Billingo kliensét rakja össze a `domain/invoice` logikája köré.
 * Nem újrapróbálható hibánál (pl. `INVOICE.UNCERTAIN`) leáll, és az `init.ts` `onFailure` hookja riaszt.
 */
export const issueInvoiceTask = task({
  id: "issue-invoice",
  retry: {
    maxAttempts: 6,
    minTimeoutInMs: 5_000,
    maxTimeoutInMs: 120_000,
    factor: 2,
    randomize: true,
  },
  run: async (payload: IssueInvoicePayload): Promise<IssueInvoiceResult> => {
    try {
      const input = parseIssueInvoicePayload(payload);
      const billingoConfig = getBrandBillingoConfig(input.brand);
      const woo = createRestClient(getBrandWooCredentials(input.brand));
      const billingo = createBillingoClient({ apiKey: billingoConfig.apiKey });

      const result = await issueInvoiceForOrder(input, {
        woo,
        billingo,
        blockId: billingoConfig.blockId,
      });
      logger.info("Billingo invoice issued", {
        brandId: result.brandId,
        orderId: result.orderId,
        documentId: result.documentId,
        outcome: result.outcome,
      });
      return result;
    } catch (error) {
      handleTaskError(error);
    }
  },
});

const triggerIssueInvoiceSchema = z.object({
  brandId: z.string().min(1),
  orderId: z.number().int().positive(),
});

const triggerManualRetrySchema = triggerIssueInvoiceSchema.extend({
  /** Egyedi azonosító a kézi próbálkozáshoz (pl. időbélyeg), hogy ne ütközzön az automatikus kulccsal. */
  retryId: z.string().trim().min(1).max(64),
});

function validate<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError("JOB.INVALID_PAYLOAD", {
      cause: parsed.error,
      internalReason: parsed.error.message,
    });
  }
  return parsed.data;
}

/**
 * Fizetett rendelés számlázásának indítása `issue-invoice:<brand>:<orderId>` globális idempotencia-kulccsal:
 * a duplikált webhook-esemény ugyanazt a futást kapja vissza.
 */
export async function triggerIssueInvoice(payload: { brandId: string; orderId: number }) {
  const data = validate(triggerIssueInvoiceSchema, payload);
  const { brand, orderId } = parseIssueInvoicePayload(data);
  const rawKey = buildBrandIdempotencyKey("issue-invoice", brand.id, String(orderId));
  const idempotencyKey = await idempotencyKeys.create(rawKey, { scope: "global" });
  return issueInvoiceTask.trigger({ brandId: brand.id, orderId }, { idempotencyKey });
}

/**
 * Kézi újrapróba (pl. `invoice_uncertain` után, a Billingo-felület ellenőrzését követően). Saját kulcsot kap
 * (`issue-invoice:<brand>:<orderId>:manual:<retryId>`); dupla számlát a `vendor_id` ellenőrzés zár ki.
 */
export async function triggerIssueInvoiceManualRetry(payload: {
  brandId: string;
  orderId: number;
  retryId: string;
}) {
  const data = validate(triggerManualRetrySchema, payload);
  const { brand, orderId } = parseIssueInvoicePayload({
    brandId: data.brandId,
    orderId: data.orderId,
  });
  const rawKey = buildBrandIdempotencyKey(
    "issue-invoice",
    brand.id,
    `${orderId}:manual:${data.retryId}`,
  );
  const idempotencyKey = await idempotencyKeys.create(rawKey, { scope: "global" });
  return issueInvoiceTask.trigger(
    { brandId: brand.id, orderId, manualRetry: true },
    { idempotencyKey },
  );
}
