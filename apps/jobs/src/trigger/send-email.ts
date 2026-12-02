import { AbortTaskRunError, idempotencyKeys, logger, task } from "@trigger.dev/sdk";

import { createResendClient } from "../adapters/resend/client";
import {
  SEND_EMAIL_TASK_ID,
  buildSendEmailIdempotencyKey,
  parseSendEmailPayload,
  retryIdSchema,
  sendTransactionalEmail,
  type SendEmailDeps,
  type SendEmailInput,
  type SendEmailPayload,
  type SendEmailResult,
} from "../domain/email/send-email";
import { getBrandEmailSenderConfig } from "../domain/env";
import { AppError, isAppError } from "../domain/errors";
import { buildBrandIdempotencyKey } from "../domain/heartbeat";

/** A kézi újrapróba kulcsa ennyi ideig dedupál (dupla kattintás); utána új kézi próbálkozás indítható. */
export const MANUAL_RETRY_IDEMPOTENCY_TTL = "1h";

const defaultRuntime: SendEmailDeps = {
  createSender: (apiKey) => createResendClient({ apiKey }),
};

export type SendEmailRunOptions = {
  /** A Trigger.dev `ctx.run.isReplay`: a dashboard vagy a `runs.replay` által indított futás. */
  isReplay?: boolean;
};

const brandIdPattern = /^[a-z][a-z0-9-]{0,63}$/;

/** A validálatlan payloadból csak a brand-azonosító formájú érték kerülhet logba. */
function loggableBrandId(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object" || !("brandId" in payload)) return undefined;
  const { brandId } = payload;
  return typeof brandId === "string" && brandIdPattern.test(brandId) ? brandId : undefined;
}

/**
 * A task törzse: a nem újrapróbálható hibát (pl. `EMAIL.SEND_UNCERTAIN`, `JOB.CONFIG_MISSING`)
 * `AbortTaskRunError`-rá alakítja, így nincs vak újrapróba, és az `init.ts` `onFailure` hookja riaszt. A
 * biztosan el nem ment levél hibája (kapcsolódási hiba, 429) újrapróbálható marad. A váratlan (nem `AppError`)
 * hiba a küldés előtt keletkezik (pl. sablonhiba), ezért újrapróba helyett `APP.UNEXPECTED`-del áll meg, a nyers
 * hibaüzenet nélkül. A Replay-futás nem küld (`EMAIL.REPLAY_BLOCKED`): a lejárt Resend-kulcs miatt duplán menne ki.
 * Csak személyes adat nélküli mezőket logol (brand, típus, referencia, Resend-azonosító, hibakód és a PII-mentes
 * `internalReason`).
 */
export async function runSendEmailTask(
  payload: SendEmailPayload,
  runtime: SendEmailDeps = defaultRuntime,
  options: SendEmailRunOptions = {},
): Promise<SendEmailResult> {
  try {
    if (options.isReplay) {
      throw new AppError("EMAIL.REPLAY_BLOCKED", {
        internalReason: "Replay-futás; kézi újraküldés: triggerSendEmailManualRetry",
      });
    }
    const result = await sendTransactionalEmail(parseSendEmailPayload(payload), runtime);
    logger.info("Email sent", {
      brandId: result.brandId,
      type: result.type,
      referenceId: result.referenceId,
      messageId: result.messageId,
    });
    return result;
  } catch (error) {
    const brandId = loggableBrandId(payload);
    if (!isAppError(error)) {
      logger.error("Email not sent", {
        brandId,
        code: "APP.UNEXPECTED",
        errorName: error instanceof Error ? error.name : typeof error,
      });
      throw new AbortTaskRunError("[APP.UNEXPECTED] Váratlan hiba az email küldése előtt.");
    }
    // Az `internalReason` itt PII-mentes (idempotencia-kulcs, HTTP-státusz, Resend-hibanév, mezőútvonal); a kézi
    // ellenőrzéshez kell, mert az `AbortTaskRunError` csak a kódot viszi tovább.
    const fields = { brandId, code: error.code, reason: error.internalReason };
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
  run: (payload: SendEmailPayload, { ctx }): Promise<SendEmailResult> =>
    runSendEmailTask(payload, defaultRuntime, { isReplay: ctx.run.isReplay }),
});

function toTaskPayload(input: SendEmailInput): SendEmailPayload {
  return {
    brandId: input.brand.id,
    type: input.type,
    referenceId: input.referenceId,
    to: input.to,
    props: input.props,
    ...(input.confirmedRetryId ? { confirmedRetryId: input.confirmedRetryId } : {}),
  };
}

/**
 * Email indítása `send-email:<brand>:<típus>:<referenceId>` globális idempotencia-kulccsal: a duplikált esemény
 * ugyanazt a futást kapja vissza, így egy email-típus egy rendeléshez egyszer megy ki. A feladó és a Resend-kulcs
 * meglétét már az indítás előtt ellenőrzi (fail-closed): beállítatlan brandre nincs futás és nincs riasztás; a
 * kulcs env-változójának ezért a hívó (jobs worker) környezetében is meg kell lennie. A futás is ellenőriz.
 */
export async function triggerSendEmail(
  payload: SendEmailPayload,
  env: NodeJS.ProcessEnv = process.env,
) {
  const input = parseSendEmailPayload({ ...payload, confirmedRetryId: undefined });
  getBrandEmailSenderConfig(input.brand, env);
  const rawKey = buildSendEmailIdempotencyKey(input.brand.id, input.type, input.referenceId);
  const idempotencyKey = await idempotencyKeys.create(rawKey, { scope: "global" });
  return sendEmailTask.trigger(toTaskPayload(input), { idempotencyKey });
}

export type SendEmailManualRetryRequest = SendEmailPayload & {
  /** Egyedi azonosító a kézi próbálkozáshoz (pl. időbélyeg). */
  retryId: string;
  /**
   * Kötelező operátori megerősítés: a Resend felületén (Emails lista) ellenőrizted, hogy a levél nem ment ki.
   * Nélküle a kézi újraküldés nem indul (fail-closed), mert 24 óra után a Resend már nem dedupál.
   */
  confirmedNotDeliveredInResend: true;
  /**
   * Friss Resend-kulcs (`...:confirmed:<retryId>`) az eredeti helyett. Akkor kell, ha a Resend az eredeti kulcsra
   * hibás választ tárolt (pl. 403 a domain hitelesítése előtt), vagy a tartalom változott (409
   * `invalid_idempotent_request`). Alapesetben az eredeti kulcs marad, így 24 órán belül a Resend még véd.
   */
  freshResendKey?: boolean;
};

/**
 * Kézi újraküldés (pl. `EMAIL.SEND_UNCERTAIN` után). Csak `confirmedNotDeliveredInResend: true` mellett indul
 * (`EMAIL.MANUAL_RETRY_UNCONFIRMED`), saját Trigger.dev kulccsal (`...:manual:<retryId>`,
 * `MANUAL_RETRY_IDEMPOTENCY_TTL`). Az eredeti futás korát a Trigger.dev-ből nem lehet megbízhatóan kiolvasni (a
 * bukott futás törli a Trigger-kulcsot, így egy későbbi automatikus futás is ugyanazt a Resend-kulcsot viheti),
 * ezért a 24 órás határt a megerősítés váltja ki.
 */
export async function triggerSendEmailManualRetry(
  request: SendEmailManualRetryRequest,
  env: NodeJS.ProcessEnv = process.env,
) {
  const { retryId, confirmedNotDeliveredInResend, freshResendKey, ...emailPayload } = request;
  if (confirmedNotDeliveredInResend !== true) {
    throw new AppError("EMAIL.MANUAL_RETRY_UNCONFIRMED", {
      internalReason: "Hiányzik a confirmedNotDeliveredInResend: true megerősítés",
    });
  }
  const parsedRetryId = retryIdSchema.safeParse(retryId);
  if (!parsedRetryId.success) {
    throw new AppError("JOB.INVALID_PAYLOAD", {
      internalReason: "Érvénytelen retryId a send-email kézi újrapróbához",
    });
  }

  const input = parseSendEmailPayload({
    ...emailPayload,
    confirmedRetryId: freshResendKey === true ? parsedRetryId.data : undefined,
  });
  getBrandEmailSenderConfig(input.brand, env);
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
