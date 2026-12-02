import { z } from "zod";

import type { EmailSenderPort, OutgoingEmail } from "../../domain/email/port";
import { AppError, type JobErrorCode } from "../../domain/errors";

export const RESEND_API_BASE_URL = "https://api.resend.com";

/** A Resend minden kérésnél `User-Agent` fejlécet vár, nélküle 403-at ad. */
const USER_AGENT = "kg-jobs/send-email";

/** `POST /emails` sikeres válasza. */
const sendResponseSchema = z.object({ id: z.string().min(1) });

/**
 * A hibaválaszból csak a gépi `name` mezőt olvassuk (pl. `rate_limit_exceeded`); a `message` a címzettet is
 * idézheti, ezért nem kerül hibaokba. A hibatest formáját a Resend nem dokumentálja, így ez best effort.
 */
const errorBodySchema = z.object({ name: z.string().regex(/^[a-z_]{1,64}$/) });

export type ResendClientOptions = {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/**
 * Kapcsolódás előtti hibák (DNS, elérhetetlen hálózat, elutasított vagy időtúllépett kapcsolat, TLS-tanúsítvány):
 * a HTTP-kérés biztosan nem ért el a Resendhez. Minden más hálózati hiba (pl. időtúllépés vagy kapcsolatbontás
 * küldés után) bizonytalan.
 */
const CONNECT_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

function isConnectError(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  const code =
    cause && typeof cause === "object" && "code" in cause ? String(cause.code) : undefined;
  return code !== undefined && CONNECT_ERROR_CODES.has(code);
}

/**
 * Csak az automatikusan újrapróbálható kódok biztosak abban, hogy a levél nem ment el (sebességkorlát, futó
 * párhuzamos kérés ugyanazzal a kulccsal). Az 5xx bizonytalan: a Resend a kérést feldolgozhatta.
 */
const UNCERTAIN_4XX: ReadonlySet<number> = new Set([408, 425, 499]);

function errorCodeFor(status: number, name: string | undefined): JobErrorCode {
  if (status === 429) {
    return name === "daily_quota_exceeded" || name === "monthly_quota_exceeded"
      ? "RESEND.QUOTA_EXCEEDED"
      : "RESEND.RATE_LIMITED";
  }
  if (status === 409) {
    if (name === "concurrent_idempotent_requests") return "RESEND.IDEMPOTENCY_IN_PROGRESS";
    // Név nélkül is eltérésként kezeljük: konzervatív, nincs újrapróba.
    if (name === "invalid_idempotent_request" || name === undefined) {
      return "RESEND.IDEMPOTENCY_MISMATCH";
    }
    return "RESEND.REJECTED";
  }
  if (status === 401 || status === 403) return "RESEND.AUTH_FAILED";
  // Időtúllépés vagy megszakítás jellegű 4xx (pl. proxytól): a kérés feldolgozása elindulhatott, ezért bizonytalan.
  if (UNCERTAIN_4XX.has(status)) return "EMAIL.SEND_UNCERTAIN";
  if (status >= 400 && status < 500) return "RESEND.REJECTED";
  return "EMAIL.SEND_UNCERTAIN";
}

/**
 * Szerveroldali Resend kliens (`POST /emails`, kizárólag `@kg/jobs`). Az SDK helyett fetch: így a kapcsolódás
 * előtti és a küldés utáni hálózati hiba szétválasztható, és az `Idempotency-Key` fejléc kézben van. A kulcs, a
 * címzett, a tárgy és a tartalom soha nem kerül hibaüzenetbe.
 */
export function createResendClient(options: ResendClientOptions): EmailSenderPort {
  const baseUrl = (options.baseUrl ?? RESEND_API_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;

  return {
    async send(email: OutgoingEmail, { idempotencyKey }) {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/emails`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": USER_AGENT,
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            from: email.from,
            to: [email.to],
            reply_to: email.replyTo,
            subject: email.subject,
            html: email.html,
            text: email.text,
            tags: email.tags,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (isConnectError(error)) {
          throw new AppError("RESEND.CONNECT_FAILED", {
            cause: error,
            internalReason: `Resend kapcsolódási hiba, a kérés nem ment el (${idempotencyKey})`,
          });
        }
        throw new AppError("EMAIL.SEND_UNCERTAIN", {
          cause: error,
          internalReason: `Resend hálózati hiba vagy időtúllépés küldés közben (${idempotencyKey})`,
        });
      }

      if (!response.ok) {
        const body = errorBodySchema.safeParse(await response.json().catch(() => undefined));
        const name = body.success ? body.data.name : undefined;
        throw new AppError(errorCodeFor(response.status, name), {
          internalReason: `Resend HTTP ${response.status}${name ? ` ${name}` : ""} (${idempotencyKey})`,
        });
      }

      // 2xx: a Resend átvette a levelet; olvashatatlan válasznál sem küldünk újra, csak jelzünk.
      const parsed = sendResponseSchema.safeParse(await response.json().catch(() => undefined));
      if (!parsed.success) {
        throw new AppError("EMAIL.SEND_UNCERTAIN", {
          internalReason: `Resend ${response.status} válasz azonosító nélkül (${idempotencyKey})`,
        });
      }
      return { id: parsed.data.id };
    },
  };
}
