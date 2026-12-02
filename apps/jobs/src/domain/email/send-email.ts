import { getBrandById, type Brand } from "@kg/brand-config";
import { isEmailType, isPayloadEmailType, renderEmailTemplate, type EmailType } from "@kg/emails";
import { z } from "zod";

import { getBrandEmailSenderConfig } from "../env";
import { AppError } from "../errors";
import { buildBrandIdempotencyKey } from "../heartbeat";
import type { EmailSenderPort } from "./port";

export const SEND_EMAIL_TASK_ID = "send-email";

/** Kézi újraküldés azonosítója (Trigger-kulcs része, megerősített esetben a Resend-kulcsé is). */
export const retryIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const sendEmailPayloadSchema = z.object({
  /** A brand-azonosító formája (`brand-config`), így a hibás hívó szövege nem kerülhet logba. */
  brandId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  /** Az `@kg/emails` regiszterének kulcsa (`emailTemplates`); a regiszter kulcsainak formája. */
  type: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  /**
   * Üzleti kulcs, az email-típussal együtt az idempotencia-kulcs része: rendelés-emailnél a Woo rendelés-azonosító.
   * Szűk karakterkészlet, hogy személyes adat (pl. email-cím) ne kerülhessen a kulcsba és vele a logba.
   */
  referenceId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  to: z.email(),
  /**
   * A típus props-sémája validálja (`renderEmailTemplate`). A payload a Trigger.dev futásadataiban tárolódik:
   * titok (pl. jelszó-visszaállító token) nem kerülhet bele (lásd `@kg/emails` regiszter).
   */
  props: z.unknown(),
  /**
   * Csak a megerősített, friss Resend-kulcsos kézi újraküldés állítja (`triggerSendEmailManualRetry`,
   * `freshResendKey`): a Resend-kulcs ekkor `...:confirmed:<id>`, vagyis a Resend nem dedupál az eredetire.
   */
  confirmedRetryId: retryIdSchema.optional(),
});

export type SendEmailPayload = z.infer<typeof sendEmailPayloadSchema>;

export type SendEmailInput = {
  brand: Brand;
  type: EmailType;
  referenceId: string;
  to: string;
  props: unknown;
  confirmedRetryId?: string | undefined;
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
  // A rendelés- és titkot hordozó típusok (`serverOnly`) props-a nem utazhat a Trigger.dev payloadban: ezeket a
  // saját, adatot szerveroldalon betöltő task küldi (pl. `send-order-confirmation`).
  if (!isPayloadEmailType(parsed.data.type)) {
    throw invalidPayload(`Payloadból nem küldhető email-típus: ${parsed.data.type}`, []);
  }

  return {
    brand,
    type: parsed.data.type,
    referenceId: parsed.data.referenceId,
    to: parsed.data.to,
    props: parsed.data.props,
    confirmedRetryId: parsed.data.confirmedRetryId,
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
 * A Resend `Idempotency-Key`: alapesetben a fenti kulcs; megerősített kézi újraküldésnél (az operátor a Resend
 * felületén ellenőrizte, hogy a levél nem ment ki) friss kulcs, hogy a lejárt vagy hibás válasszal tárolt kulcs ne
 * akadályozza a küldést.
 */
export function buildResendIdempotencyKey(input: SendEmailInput): string {
  const base = buildSendEmailIdempotencyKey(input.brand.id, input.type, input.referenceId);
  return input.confirmedRetryId ? `${base}:confirmed:${input.confirmedRetryId}` : base;
}

/** A küldésre kész levél: a `send()` már csak a Resend-hívás, előtte minden (konfiguráció, render) lefutott. */
export type PreparedTransactionalEmail = {
  send(): Promise<SendEmailResult>;
};

/**
 * A küldés előkészítése mellékhatás nélkül: fail-closed feladó-ellenőrzés (`email.sender` és API-kulcs nélkül nincs
 * küldés), sablon a regiszterből, a küldő kliens. Ami itt elbukik, az biztosan nem ment el; a hívó (pl. a
 * `send-order-confirmation`) ezért az állapotjelölést csak ez után írja.
 */
export async function prepareTransactionalEmail(
  input: SendEmailInput,
  deps: SendEmailDeps,
): Promise<PreparedTransactionalEmail> {
  const sender = getBrandEmailSenderConfig(input.brand, deps.env);

  const rendered = await renderEmailTemplate(input.type, input.brand, input.props);
  if (!rendered.ok) {
    throw rendered.reason === "invalid-props"
      ? invalidPayload(`Érvénytelen props a(z) ${input.type} emailhez`, rendered.paths)
      : invalidPayload(`Ismeretlen email-típus: ${input.type}`, []);
  }

  const idempotencyKey = buildResendIdempotencyKey(input);
  const client = deps.createSender(sender.apiKey);
  return {
    async send() {
      // Invariáns: a küldés az utolsó lépés, utána semmi nem dobhat, így egy újrapróba sem küldhet a sikeres után.
      const { id } = await client.send(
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
    },
  };
}

/**
 * Egy tranzakciós email elküldése (előkészítés, majd küldés idempotencia-kulccsal). Nem logol; a hívó csak a
 * visszaadott, személyes adat nélküli eredményt naplózhatja.
 */
export async function sendTransactionalEmail(
  input: SendEmailInput,
  deps: SendEmailDeps,
): Promise<SendEmailResult> {
  return (await prepareTransactionalEmail(input, deps)).send();
}
