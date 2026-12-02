import type { Brand } from "@kg/brand-config";
import { createRestClient } from "@kg/woo-client/rest";
import { AbortTaskRunError, idempotencyKeys, logger, task, wait } from "@trigger.dev/sdk";
import { z } from "zod";

import { createBillingoClient } from "../adapters/billingo/client";
import { getBrandBillingoConfig, getBrandWooCredentials } from "../domain/env";
import { AppError, isAppError } from "../domain/errors";
import { buildBrandIdempotencyKey } from "../domain/heartbeat";
import type { BillingoPort } from "../domain/invoice/billingo-port";
import {
  issueInvoiceForOrder,
  parseIssueInvoicePayload,
  type InvoiceOrderPort,
  type IssueInvoicePayload,
  type IssueInvoiceResult,
} from "../domain/invoice/issue-invoice";

/**
 * Rendelésenkénti sorosítás: egy `<brand>:<orderId>` kulcson egyszerre csak egy futás (`perKey: 1`), és mivel a
 * `concurrencyKey` nélküli futások (pl. dashboard „Test”) közös poolban, a kulcsosokkal párhuzamosan futnának,
 * a task összesen is legfeljebb egy futást enged (`total: 1`). A számlázás kis volumenű, a sorosítás olcsó.
 */
export const ISSUE_INVOICE_CONCURRENCY = { perKey: 1, total: 1 } as const;

/** A kézi újrapróba kulcsa ennyi ideig dedupál (dupla kattintás); utána új kézi próbálkozás indítható. */
export const MANUAL_RETRY_IDEMPOTENCY_TTL = "1h";

export function buildIssueInvoiceConcurrencyKey(brandId: string, orderId: number): string {
  return `${brandId}:${orderId}`;
}

export function handleTaskError(error: unknown): never {
  if (isAppError(error) && !error.retryable) {
    throw new AbortTaskRunError(`[${error.code}] ${error.userMessage}`);
  }
  throw error;
}

export type IssueInvoiceRuntime = {
  createWoo: (brand: Brand) => InvoiceOrderPort;
  createBillingo: (brand: Brand) => { billingo: BillingoPort; blockId: number };
  sleep: (ms: number) => Promise<void>;
};

const defaultRuntime: IssueInvoiceRuntime = {
  createWoo: (brand) => createRestClient(getBrandWooCredentials(brand)),
  createBillingo: (brand) => {
    const config = getBrandBillingoConfig(brand);
    return { billingo: createBillingoClient({ apiKey: config.apiKey }), blockId: config.blockId };
  },
  // A `wait.for` checkpointol: a várakozás alatt a futás nem fogyaszt gépidőt.
  sleep: (ms) => wait.for({ seconds: Math.ceil(ms / 1000) }),
};

/**
 * A task törzse: összerakja a brand Woo REST v3 és Billingo kliensét a `domain/invoice` logikája köré, és a nem
 * újrapróbálható hibát (pl. `INVOICE.UNCERTAIN`) `AbortTaskRunError`-rá alakítja; ekkor az `init.ts` `onFailure`
 * hookja riaszt.
 */
export async function runIssueInvoiceTask(
  payload: IssueInvoicePayload,
  runtime: IssueInvoiceRuntime = defaultRuntime,
): Promise<IssueInvoiceResult> {
  try {
    const input = parseIssueInvoicePayload(payload);
    const { billingo, blockId } = runtime.createBillingo(input.brand);
    return await issueInvoiceForOrder(input, {
      woo: runtime.createWoo(input.brand),
      billingo,
      blockId,
      sleep: runtime.sleep,
    });
  } catch (error) {
    handleTaskError(error);
  }
}

/** `issue-invoice` (ADR-0015): fizetett Woo-rendelésből Billingo-számla API v3-mal. */
export const issueInvoiceTask = task({
  id: "issue-invoice",
  concurrency: ISSUE_INVOICE_CONCURRENCY,
  retry: {
    maxAttempts: 6,
    minTimeoutInMs: 5_000,
    maxTimeoutInMs: 120_000,
    factor: 2,
    randomize: true,
  },
  run: async (payload: IssueInvoicePayload): Promise<IssueInvoiceResult> => {
    const result = await runIssueInvoiceTask(payload);
    logger.info("Billingo invoice issued", {
      brandId: result.brandId,
      orderId: result.orderId,
      documentId: result.documentId,
      outcome: result.outcome,
    });
    if (!result.publicUrl) {
      // A számla rendben van; a link egy későbbi futásban (pl. kézi újrapróba) pótolható.
      logger.warn("Billingo public URL not available yet", {
        brandId: result.brandId,
        orderId: result.orderId,
        documentId: result.documentId,
      });
    }
    return result;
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
 * Fizetett rendelés számlázásának indítása `issue-invoice:<brand>:<orderId>` globális idempotencia-kulccsal
 * (a duplikált webhook-esemény ugyanazt a futást kapja vissza) és rendelésenkénti `concurrencyKey`-jel.
 */
export async function triggerIssueInvoice(payload: { brandId: string; orderId: number }) {
  const data = validate(triggerIssueInvoiceSchema, payload);
  const { brand, orderId } = parseIssueInvoicePayload(data);
  const rawKey = buildBrandIdempotencyKey("issue-invoice", brand.id, String(orderId));
  const idempotencyKey = await idempotencyKeys.create(rawKey, { scope: "global" });
  return issueInvoiceTask.trigger(
    { brandId: brand.id, orderId },
    { idempotencyKey, concurrencyKey: buildIssueInvoiceConcurrencyKey(brand.id, orderId) },
  );
}

/**
 * Kézi újrapróba (pl. `invoice_uncertain` után, a Billingo-felület ellenőrzését követően). Saját kulcsot kap
 * (`issue-invoice:<brand>:<orderId>:manual:<retryId>`, `MANUAL_RETRY_IDEMPOTENCY_TTL`), és ugyanazon a
 * rendelésenkénti `concurrencyKey`-en fut, így az automatikus futással sem párhuzamos.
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
    {
      idempotencyKey,
      idempotencyKeyTTL: MANUAL_RETRY_IDEMPOTENCY_TTL,
      concurrencyKey: buildIssueInvoiceConcurrencyKey(brand.id, orderId),
    },
  );
}
