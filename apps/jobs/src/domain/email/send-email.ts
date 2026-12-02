import { getBrandById, type Brand } from "@kg/brand-config";
import { isEmailType, renderEmailTemplate, type EmailType } from "@kg/emails";
import { z } from "zod";

import { getBrandEmailSenderConfig } from "../env";
import { AppError } from "../errors";
import { buildBrandIdempotencyKey } from "../heartbeat";
import type { EmailSenderPort } from "./port";

export const SEND_EMAIL_TASK_ID = "send-email";

export const sendEmailPayloadSchema = z.object({
  brandId: z.string().min(1),
  /** Az `@kg/emails` regiszterének kulcsa (`emailTemplates`); a regiszter kulcsainak formája. */
  type: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  /**
   * Üzleti kulcs, az email-típussal együtt az idempotencia-kulcs része: rendelés-emailnél a Woo rendelés-azonosító.
   * Szűk karakterkészlet, hogy személyes adat (pl. email-cím) ne kerülhessen a kulcsba és vele a logba.
   */
  referenceId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  to: z.email(),
  /** A típus props-sémája validálja (`renderEmailTemplate`). */
  props: z.unknown(),
});

export type SendEmailPayload = z.infer<typeof sendEmailPayloadSchema>;

export type SendEmailInput = {
  brand: Brand;
  type: EmailType;
  referenceId: string;
  to: string;
  props: unknown;
};

export type SendEmailResult = {
  brandId: string;
  type: EmailType;
  referenceId: string;
  idempotencyKey: string;
  messageId: string;
};

export type SendEmailDeps = {
  createSender: (apiKey: string) => EmailSenderPort;
  env?: NodeJS.ProcessEnv;
};

/** Csak a hibás mezők útvonala kerül a hibaokba: a Zod-hiba a címzettet vagy a tartalmat idézhetné. */
function invalidPayload(reason: string, paths: readonly string[]): AppError {
  return new AppError("JOB.INVALID_PAYLOAD", {
    internalReason: `${reason}${paths.length ? ` (mezők: ${paths.join(", ")})` : ""}`,
  });
}

export function parseSendEmailPayload(input: unknown): SendEmailInput {
  const parsed = sendEmailPayloadSchema.safeParse(input);
  if (!parsed.success) {
    throw invalidPayload(
      "Érvénytelen send-email payload",
      parsed.error.issues.map((issue) => issue.path.join(".") || "(payload)"),
    );
  }

  const brand = getBrandById(parsed.data.brandId);
  if (!brand) {
    throw new AppError("BRAND.UNKNOWN_ID", {
      internalReason: `Unknown brandId: ${parsed.data.brandId}`,
    });
  }

  if (!isEmailType(parsed.data.type)) {
    throw invalidPayload(`Ismeretlen email-típus: ${parsed.data.type}`, []);
  }

  return {
    brand,
    type: parsed.data.type,
    referenceId: parsed.data.referenceId,
    to: parsed.data.to,
    props: parsed.data.props,
  };
}

/**
 * `send-email:<brand>:<típus>:<referenceId>`: ugyanez a kulcs indítja a Trigger.dev futást (duplikált esemény →
 * egy futás), és ez megy a Resend `Idempotency-Key` fejlécében is (újrapróba vagy kézi újraküldés 24 órán belül
 * nem küld kétszer).
 */
export function buildSendEmailIdempotencyKey(
  brandId: string,
  type: EmailType,
  referenceId: string,
): string {
  return buildBrandIdempotencyKey(SEND_EMAIL_TASK_ID, brandId, `${type}:${referenceId}`);
}

/**
 * Egy tranzakciós email elküldése: fail-closed feladó-ellenőrzés (`email.sender` és API-kulcs nélkül nincs
 * küldés), sablon a regiszterből, küldés idempotencia-kulccsal. Nem logol; a hívó csak a visszaadott, személyes
 * adat nélküli eredményt naplózhatja.
 */
export async function sendTransactionalEmail(
  input: SendEmailInput,
  deps: SendEmailDeps,
): Promise<SendEmailResult> {
  const sender = getBrandEmailSenderConfig(input.brand, deps.env);

  const rendered = await renderEmailTemplate(input.type, input.brand, input.props);
  if (!rendered.ok) {
    throw rendered.reason === "invalid-props"
      ? invalidPayload(`Érvénytelen props a(z) ${input.type} emailhez`, rendered.paths)
      : invalidPayload(`Ismeretlen email-típus: ${input.type}`, []);
  }

  const idempotencyKey = buildSendEmailIdempotencyKey(
    input.brand.id,
    input.type,
    input.referenceId,
  );
  const { id } = await deps.createSender(sender.apiKey).send(
    {
      from: sender.from,
      to: input.to,
      replyTo: sender.replyTo,
      subject: rendered.email.subject,
      html: rendered.email.html,
      text: rendered.email.text,
      tags: [
        { name: "brand", value: input.brand.id },
        { name: "email_type", value: input.type },
      ],
    },
    { idempotencyKey },
  );

  return {
    brandId: input.brand.id,
    type: input.type,
    referenceId: input.referenceId,
    idempotencyKey,
    messageId: id,
  };
}
