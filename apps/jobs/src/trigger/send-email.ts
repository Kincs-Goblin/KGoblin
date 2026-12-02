import { AbortTaskRunError, idempotencyKeys, logger, task } from "@trigger.dev/sdk";
import { z } from "zod";

import { createResendClient } from "../adapters/resend/client";
import {
  SEND_EMAIL_TASK_ID,
  buildSendEmailIdempotencyKey,
  parseSendEmailPayload,
  sendTransactionalEmail,
  type SendEmailDeps,
  type SendEmailInput,
  type SendEmailPayload,
  type SendEmailResult,
} from "../domain/email/send-email";
import { AppError, isAppError } from "../domain/errors";
import { buildBrandIdempotencyKey } from "../domain/heartbeat";

/** A kézi újrapróba kulcsa ennyi ideig dedupál (dupla kattintás); utána új kézi próbálkozás indítható. */
export const MANUAL_RETRY_IDEMPOTENCY_TTL = "1h";

const defaultRuntime: SendEmailDeps = {
  createSender: (apiKey) => createResendClient({ apiKey }),
};

/**
 * A task törzse: a nem újrapróbálható hibát (pl. `EMAIL.SEND_UNCERTAIN`, `JOB.CONFIG_MISSING`)
 * `AbortTaskRunError`-rá alakítja, így nincs vak újrapróba, és az `init.ts` `onFailure` hookja riaszt. A
 * biztosan el nem ment levél hibája (kapcsolódási hiba, 429) újrapróbálható marad. Csak személyes adat nélküli
 * mezőket logol (brand, típus, referencia, Resend-azonosító, hibakód és a PII-mentes `internalReason`).
 */
export async function runSendEmailTask(
  payload: SendEmailPayload,
  runtime: SendEmailDeps = defaultRuntime,
): Promise<SendEmailResult> {
  try {
    const result = await sendTransactionalEmail(parseSendEmailPayload(payload), runtime);
    logger.info("Email sent", {
      brandId: result.brandId,
      type: result.type,
      referenceId: result.referenceId,
      messageId: result.messageId,
    });
    return result;
  } catch (error) {
    if (!isAppError(error)) throw error;
    // Az `internalReason` itt PII-mentes (idempotencia-kulcs, HTTP-státusz, Resend-hibanév, mezőútvonal); a kézi
    // ellenőrzéshez kell, mert az `AbortTaskRunError` csak a kódot viszi tovább.
    const fields = { brandId: payload.brandId, code: error.code, reason: error.internalReason };
    if (!error.retryable) {
      logger.error("Email not sent", fields);
      throw new AbortTaskRunError(`[${error.code}] ${error.userMessage}`);
    }
    logger.warn("Email not sent, will retry", fields);
    throw error;
  }
}

/** `send-email` (KG-85): tranzakciós email az `@kg/emails` regiszteréből, Resenddel. */
export const sendEmailTask = task({
  id: SEND_EMAIL_TASK_ID,
  retry: {
    maxAttempts: 5,
    minTimeoutInMs: 2_000,
    maxTimeoutInMs: 60_000,
    factor: 2,
    randomize: true,
  },
  run: (payload: SendEmailPayload): Promise<SendEmailResult> => runSendEmailTask(payload),
});

function toTaskPayload(input: SendEmailInput): SendEmailPayload {
  return {
    brandId: input.brand.id,
    type: input.type,
    referenceId: input.referenceId,
    to: input.to,
    props: input.props,
  };
}

/**
 * Email indítása `send-email:<brand>:<típus>:<referenceId>` globális idempotencia-kulccsal: a duplikált esemény
 * ugyanazt a futást kapja vissza, így egy email-típus egy rendeléshez egyszer megy ki.
 */
export async function triggerSendEmail(payload: SendEmailPayload) {
  const input = parseSendEmailPayload(payload);
  const rawKey = buildSendEmailIdempotencyKey(input.brand.id, input.type, input.referenceId);
  const idempotencyKey = await idempotencyKeys.create(rawKey, { scope: "global" });
  return sendEmailTask.trigger(toTaskPayload(input), { idempotencyKey });
}

const manualRetryIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * Kézi újraküldés (pl. `EMAIL.SEND_UNCERTAIN` után, a Resend-felület ellenőrzését követően). Saját Trigger.dev
 * kulcsot kap (`...:manual:<retryId>`, `MANUAL_RETRY_IDEMPOTENCY_TTL`), a Resend `Idempotency-Key` viszont
 * ugyanaz marad: ha az eredeti levél 24 órán belül mégis kiment, a Resend nem küldi újra.
 */
export async function triggerSendEmailManualRetry(payload: SendEmailPayload & { retryId: string }) {
  const { retryId, ...emailPayload } = payload;
  const parsedRetryId = manualRetryIdSchema.safeParse(retryId);
  if (!parsedRetryId.success) {
    throw new AppError("JOB.INVALID_PAYLOAD", {
      internalReason: "Érvénytelen retryId a send-email kézi újrapróbához",
    });
  }

  const input = parseSendEmailPayload(emailPayload);
  const rawKey = buildBrandIdempotencyKey(
    SEND_EMAIL_TASK_ID,
    input.brand.id,
    `${input.type}:${input.referenceId}:manual:${parsedRetryId.data}`,
  );
  const idempotencyKey = await idempotencyKeys.create(rawKey, { scope: "global" });
  return sendEmailTask.trigger(toTaskPayload(input), {
    idempotencyKey,
    idempotencyKeyTTL: MANUAL_RETRY_IDEMPOTENCY_TTL,
  });
}
