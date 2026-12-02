import { z } from "zod";

import { AppError, type JobErrorCode } from "../../domain/errors";
import type {
  BillingoDocument,
  BillingoDocumentInput,
  BillingoPartnerInput,
  BillingoPort,
} from "../../domain/invoice/billingo-port";

export const BILLINGO_API_BASE_URL = "https://api.billingo.hu/v3";

/**
 * Válaszsémák a hivatalos OpenAPI-leírásból (SwaggerHub `Billingo/Billingo` 3.0.14): `Document`, `Partner`,
 * `DocumentPublicUrl`, `ValidationErrorResponse`. Csak a használt mezőket tartjuk meg (strip).
 */
const documentSchema = z.object({
  id: z.number().int().positive(),
  invoice_number: z.string().nullable().default(""),
  cancelled: z.boolean().default(false),
  gross_total: z.number().optional(),
});

const partnerSchema = z.object({
  id: z.number().int().positive(),
});

const publicUrlSchema = z.object({
  public_url: z.string().url(),
});

const validationErrorSchema = z.object({
  errors: z.array(z.object({ field: z.string().optional() })).default([]),
});

export type BillingoClientOptions = {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

function toDocument(raw: z.infer<typeof documentSchema>): BillingoDocument {
  return {
    id: raw.id,
    invoiceNumber: raw.invoice_number ?? "",
    cancelled: raw.cancelled,
    grossTotal: raw.gross_total,
  };
}

/**
 * Kapcsolódás előtti hibák (DNS, elutasított vagy időtúllépett kapcsolat): a kérés biztosan nem ért el a
 * Billingóhoz. Minden más hálózati hiba (pl. időtúllépés vagy kapcsolatbontás küldés után) bizonytalan.
 */
const CONNECT_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function isConnectError(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  const code =
    cause && typeof cause === "object" && "code" in cause ? String(cause.code) : undefined;
  return code !== undefined && CONNECT_ERROR_CODES.has(code);
}

function statusToErrorCode(status: number): JobErrorCode {
  if (status === 401 || status === 402 || status === 403) return "BILLINGO.AUTH_FAILED";
  if (status === 429) return "BILLINGO.RATE_LIMITED";
  if (status >= 500) return "BILLINGO.UNAVAILABLE";
  return "BILLINGO.REJECTED";
}

/**
 * Szerveroldali Billingo API v3 kliens (`X-API-KEY`, kizárólag `@kg/jobs`; ADR-0015). Minden válasz
 * Zod-dal validált; a kulcs és a válasz személyes adatai soha nem kerülnek hibaüzenetbe.
 */
export function createBillingoClient(options: BillingoClientOptions): BillingoPort {
  const baseUrl = (options.baseUrl ?? BILLINGO_API_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;

  async function request<T>(
    method: "GET" | "POST",
    path: string,
    schema: z.ZodType<T>,
    init: { body?: unknown; allowNotFound?: boolean } = {},
  ): Promise<T | null> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          "X-API-KEY": options.apiKey,
          Accept: "application/json",
          ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (isConnectError(error)) {
        throw new AppError("BILLINGO.CONNECT_FAILED", {
          cause: error,
          internalReason: `Billingo kapcsolódási hiba, a kérés nem ment el (${method} ${path})`,
        });
      }
      throw new AppError("BILLINGO.UNAVAILABLE", {
        cause: error,
        internalReason: `Billingo hálózati hiba vagy időtúllépés (${method} ${path})`,
      });
    }

    if (init.allowNotFound && response.status === 404) {
      return null;
    }

    if (!response.ok) {
      let fields = "";
      if (response.status === 400 || response.status === 422) {
        const body = validationErrorSchema.safeParse(await response.json().catch(() => undefined));
        // Csak a mezőneveket rögzítjük; a Billingo hibaszövege személyes adatot is idézhet.
        fields = body.success
          ? body.data.errors
              .map((item) => item.field)
              .filter(Boolean)
              .join(", ")
          : "";
      }
      throw new AppError(statusToErrorCode(response.status), {
        internalReason: `Billingo HTTP ${response.status} (${method} ${path})${fields ? ` mezők: ${fields}` : ""}`,
      });
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      throw new AppError("BILLINGO.INVALID_RESPONSE", {
        cause: error,
        internalReason: `Billingo nem JSON válasz (${method} ${path})`,
      });
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new AppError("BILLINGO.INVALID_RESPONSE", {
        cause: parsed.error,
        internalReason: `Billingo válaszséma-eltérés (${method} ${path})`,
      });
    }
    return parsed.data;
  }

  return {
    async findDocumentByVendorId(vendorId) {
      const raw = await request(
        "GET",
        `/documents/vendor/${encodeURIComponent(vendorId)}`,
        documentSchema,
        { allowNotFound: true },
      );
      return raw ? toDocument(raw) : null;
    },
    async createPartner(partner: BillingoPartnerInput) {
      const raw = await request("POST", "/partners", partnerSchema, { body: partner });
      return { id: raw!.id };
    },
    async createDocument(document: BillingoDocumentInput) {
      const raw = await request("POST", "/documents", documentSchema, { body: document });
      return toDocument(raw!);
    },
    async getPublicUrl(documentId) {
      const raw = await request("GET", `/documents/${documentId}/public-url`, publicUrlSchema);
      return raw!.public_url;
    },
  };
}
