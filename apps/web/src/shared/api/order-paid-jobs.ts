import "server-only";

import { idempotencyKeys, tasks } from "@trigger.dev/sdk";

/**
 * Fizetett (`processing`) Woo-rendelésre induló Trigger.dev taskok (`apps/jobs`). Mindegyik a `{ brandId, orderId }`
 * payloadot kapja, `<taskId>:<brand>:<orderId>` globális idempotencia-kulccsal (a duplikált webhook ugyanazt a futást
 * kapja vissza) és rendelésenkénti `<brand>:<orderId>` `concurrencyKey`-jel. A számlázás (KG-81) és az emailek
 * (KG-86) ide kerülnek fel, ha a taskjuk a demón van.
 */
export const ORDER_PAID_TASK_IDS = ["forward-order"] as const;

export type OrderPaidTaskId = (typeof ORDER_PAID_TASK_IDS)[number];

export type OrderPaidPayload = { brandId: string; orderId: number };

export type OrderPaidTriggerOptions = { idempotencyKey: string; concurrencyKey: string };

export type OrderPaidJobResult =
  | { taskId: OrderPaidTaskId; ok: true; runId: string }
  | { taskId: OrderPaidTaskId; ok: false; reason: "timeout" | "error"; message: string };

export type OrderPaidJobsDependencies = {
  trigger?: (
    taskId: OrderPaidTaskId,
    payload: OrderPaidPayload,
    options: OrderPaidTriggerOptions,
  ) => Promise<{ id: string }>;
  /**
   * A task-indítás felső korlátja (alapból 3 mp), hogy a webhook-válasz a Woo kézbesítési időtúllépése előtt
   * megérkezzen (a Woo pontos időtúllépése nem ellenőrzött; a rövid korlát a biztonságos irány).
   */
  timeoutMs?: number;
};

const DEFAULT_TRIGGER_TIMEOUT_MS = 3_000;

export function buildOrderPaidTriggerOptions(
  taskId: OrderPaidTaskId,
  { brandId, orderId }: OrderPaidPayload,
): OrderPaidTriggerOptions {
  return {
    idempotencyKey: `${taskId}:${brandId}:${orderId}`,
    concurrencyKey: `${brandId}:${orderId}`,
  };
}

/** A titkot (`TRIGGER_SECRET_KEY`) az SDK a szerveroldali környezetből olvassa; a kliensre nem kerül. */
async function triggerWithSdk(
  taskId: OrderPaidTaskId,
  payload: OrderPaidPayload,
  options: OrderPaidTriggerOptions,
): Promise<{ id: string }> {
  const idempotencyKey = await idempotencyKeys.create(options.idempotencyKey, { scope: "global" });
  return tasks.trigger(taskId, payload, {
    idempotencyKey,
    concurrencyKey: options.concurrencyKey,
  });
}

const TIMEOUT = Symbol("timeout");

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Az összes order-paid task indítása egymástól függetlenül: egyik hibája nem akadályozza a többit. A hiba nem dob,
 * hanem az eredményben jelenik meg, hogy a webhook-válasz ne bukjon el miatta (a döntés indoka a `woo-webhook.ts`-ben).
 */
export async function triggerOrderPaidJobs(
  payload: OrderPaidPayload,
  deps: OrderPaidJobsDependencies = {},
): Promise<OrderPaidJobResult[]> {
  const trigger = deps.trigger ?? triggerWithSdk;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TRIGGER_TIMEOUT_MS;

  return Promise.all(
    ORDER_PAID_TASK_IDS.map(async (taskId): Promise<OrderPaidJobResult> => {
      try {
        const handle = await withTimeout(
          trigger(taskId, payload, buildOrderPaidTriggerOptions(taskId, payload)),
          timeoutMs,
        );
        if (handle === TIMEOUT) {
          return {
            taskId,
            ok: false,
            reason: "timeout",
            message: `Nincs válasz ${timeoutMs} ms alatt`,
          };
        }
        return { taskId, ok: true, runId: handle.id };
      } catch (error) {
        return {
          taskId,
          ok: false,
          reason: "error",
          message: error instanceof Error ? error.message : "Ismeretlen hiba",
        };
      }
    }),
  );
}
