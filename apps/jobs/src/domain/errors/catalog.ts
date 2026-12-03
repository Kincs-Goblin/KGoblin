/**
 * Háttérjobok hibakód-katalógusa (`DOMAIN.REASON`).
 * A kód stabil szerződés, a szöveg változhat.
 */
export const jobErrorCatalog = {
  "BRAND.UNKNOWN_ID": {
    status: 400,
    retryable: false,
    message: "Ismeretlen brand-azonosító a háttérjobban.",
  },
  "WOO.UNAVAILABLE": {
    status: 503,
    retryable: true,
    message: "A WooCommerce példány átmenetileg nem érhető el.",
  },
  "WOO.INVALID_RESPONSE": {
    status: 502,
    retryable: true,
    message: "Érvénytelen válasz érkezett a WooCommerce REST API-tól.",
  },
  "SUPPLIER.FEED_INVALID": {
    status: 422,
    retryable: false,
    message: "A beszállítói termékfeed nem felel meg a várt sémának.",
  },
  "SUPPLIER.ORDER_FORWARD_UNCERTAIN": {
    status: 504,
    retryable: false,
    message: "A beszállítói rendelés-továbbítás válasza bizonytalan; kézi ellenőrzés szükséges.",
  },
  "PRICING.CONFIG_MISSING": {
    status: 500,
    retryable: false,
    message: "Hiányzó vagy érvénytelen árazási konfiguráció a brandhez; eladási ár nem számolható.",
  },
  "PRICING.INVALID_INPUT": {
    status: 422,
    retryable: false,
    message: "Az árazás bemenete érvénytelen (nem pozitív egész minor unit vagy túl nagy összeg).",
  },
  "JOB.INVALID_PAYLOAD": {
    status: 400,
    retryable: false,
    message: "A háttérjob bemeneti paraméterei érvénytelenek.",
  },
  "JOB.CONFIG_MISSING": {
    status: 500,
    retryable: false,
    message: "Hiányzó vagy érvénytelen környezeti konfiguráció a háttérjobban.",
  },
  "WEBHOOK.INVALID_SIGNATURE": {
    status: 401,
    retryable: false,
    message: "Érvénytelen webhook aláírás.",
  },
  "WEBHOOK.INVALID_PAYLOAD": {
    status: 400,
    retryable: false,
    message: "Érvénytelen webhook payload.",
  },
  "WEBHOOK.UNSUPPORTED_TOPIC": {
    status: 400,
    retryable: false,
    message: "Nem támogatott webhook topic.",
  },
  "SEARCH.UNAVAILABLE": {
    status: 503,
    retryable: true,
    message: "A Meilisearch kereső átmenetileg nem érhető el.",
  },
  "SEARCH.INVALID_RESPONSE": {
    status: 502,
    retryable: true,
    message: "Érvénytelen válasz érkezett a Meilisearch szervertől.",
  },
  "SEARCH.CONFIG_MISSING": {
    status: 500,
    retryable: false,
    message: "Hiányzó vagy érvénytelen Meilisearch konfiguráció a háttérjobban.",
  },
  "SEARCH.TASK_FAILED": {
    status: 502,
    retryable: true,
    message: "A Meilisearch indexelési feladat hibával zárult.",
  },
  "APP.UNEXPECTED": {
    status: 500,
    retryable: true,
    message: "Váratlan hiba történt a háttérjob futása közben.",
  },
  "BILLINGO.UNAVAILABLE": {
    status: 503,
    retryable: true,
    message: "A Billingo API átmenetileg nem érhető el.",
  },
  "BILLINGO.INVALID_RESPONSE": {
    status: 502,
    retryable: true,
    message: "Érvénytelen válasz érkezett a Billingo API-tól.",
  },
  "BILLINGO.RATE_LIMITED": {
    status: 429,
    retryable: true,
    message: "A Billingo API kéréskorlátja átmenetileg betelt.",
  },
  "BILLINGO.AUTH_FAILED": {
    status: 401,
    retryable: false,
    message: "A Billingo API elutasította a hitelesítést vagy hiányzik az előfizetés.",
  },
  "BILLINGO.REJECTED": {
    status: 422,
    retryable: false,
    message: "A Billingo API elutasította a kérést (érvénytelen adat).",
  },
  "INVOICE.ORDER_NOT_FOUND": {
    status: 404,
    retryable: false,
    message: "A számlázandó rendelés nem található a WooCommerce-ben.",
  },
  "INVOICE.ORDER_NOT_PAID": {
    status: 409,
    retryable: false,
    message: "A rendelés nincs fizetett állapotban, ezért nem számlázható.",
  },
  "INVOICE.MAPPING_FAILED": {
    status: 422,
    retryable: false,
    message: "A rendelés adataiból nem állítható elő pontos számla; kézi ellenőrzés szükséges.",
  },
  "INVOICE.UNCERTAIN": {
    status: 504,
    retryable: false,
    message: "A Billingo-számla kiállításának eredménye bizonytalan; kézi ellenőrzés szükséges.",
  },
  "BILLINGO.CONNECT_FAILED": {
    status: 503,
    retryable: true,
    message: "A Billingo API nem érhető el (a kérés nem ment el).",
  },
  "INVOICE.DOCUMENT_CANCELLED": {
    status: 409,
    retryable: false,
    message: "A rendeléshez tartozó Billingo-számla sztornózott; kézi ellenőrzés szükséges.",
  },
  "INVOICE.TOTAL_MISMATCH": {
    status: 409,
    retryable: false,
    message:
      "A Billingo-számla végösszege eltér a rendelés végösszegétől; kézi ellenőrzés szükséges.",
  },
  "SUPPLIER.UNAVAILABLE": {
    status: 503,
    retryable: true,
    message: "A beszállító átmenetileg nem érhető el.",
  },
  "SUPPLIER.INVALID_RESPONSE": {
    status: 502,
    retryable: true,
    message: "Érvénytelen válasz érkezett a beszállítótól.",
  },
  "SUPPLIER.ORDER_REJECTED": {
    status: 409,
    retryable: false,
    message: "A beszállító elutasította a rendelést.",
  },
  "SUPPLIER.ORDER_NOT_FOUND": {
    status: 404,
    retryable: false,
    message: "A rendelés nem található a beszállítónál.",
  },
  "EMAIL.SEND_UNCERTAIN": {
    status: 504,
    retryable: false,
    message:
      "Az email küldésének eredménye bizonytalan; kézi ellenőrzés szükséges, vak újrapróba nincs.",
  },
  "RESEND.CONNECT_FAILED": {
    status: 503,
    retryable: true,
    message: "A Resend nem volt elérhető, az email nem ment el.",
  },
  "RESEND.RATE_LIMITED": {
    status: 429,
    retryable: true,
    message: "A Resend sebességkorlátja miatt az email nem ment el.",
  },
  "RESEND.QUOTA_EXCEEDED": {
    status: 429,
    retryable: false,
    message: "Elfogyott a Resend napi vagy havi kerete, az email nem ment el.",
  },
  "RESEND.IDEMPOTENCY_IN_PROGRESS": {
    status: 409,
    retryable: true,
    message: "Ugyanezzel az idempotencia-kulccsal egy másik küldés folyamatban van.",
  },
  "RESEND.IDEMPOTENCY_MISMATCH": {
    status: 409,
    retryable: false,
    message:
      "Ezzel az idempotencia-kulccsal már ment eltérő tartalmú kérés a Resendnek; kézi ellenőrzés szükséges.",
  },
  "RESEND.AUTH_FAILED": {
    status: 401,
    retryable: false,
    message:
      "A Resend elutasította a kérést (API-kulcs, jogosultság vagy nem hitelesített feladó domain).",
  },
  "RESEND.REJECTED": {
    status: 422,
    retryable: false,
    message: "A Resend érvénytelennek találta a küldési kérést, az email nem ment el.",
  },
  "EMAIL.MANUAL_RETRY_UNCONFIRMED": {
    status: 409,
    retryable: false,
    message:
      "Kézi email-újraküldés csak megerősítéssel indulhat: előbb a Resend felületén ellenőrizd, hogy a levél nem ment ki.",
  },
  "EMAIL.REPLAY_BLOCKED": {
    status: 409,
    retryable: false,
    message:
      "A send-email futás Replay-jel nem küld (lejárt Resend-kulcsnál duplán menne ki); használd a kézi újraküldést.",
  },
  "EMAIL.ORDER_NOT_FOUND": {
    status: 404,
    retryable: false,
    message: "A rendelés-email rendelése nem található a WooCommerce-ben.",
  },
  "EMAIL.ORDER_INVALID": {
    status: 422,
    retryable: false,
    message:
      "A rendelésből nem állítható elő a rendelés-email (pl. hiányzó vagy érvénytelen vásárlói email-cím).",
  },
  "FORWARD.ORDER_NOT_FOUND": {
    status: 404,
    retryable: false,
    message: "A továbbítandó rendelés nem található a WooCommerce-ben.",
  },
  "FORWARD.ORDER_NOT_PAID": {
    status: 409,
    retryable: false,
    message:
      "A rendelés nem fizetett (processing) állapotú, ezért nem továbbítható a beszállítónak.",
  },
  "FORWARD.ORDER_INVALID": {
    status: 422,
    retryable: false,
    message:
      "A rendelésből nem állítható elő beszállítói rendelés (pl. hiányzó SKU vagy szállítási cím).",
  },
  "FORWARD.RECORD_FAILED": {
    status: 502,
    retryable: false,
    message:
      "A beszállítói rendelés létrejött, de az azonosítója nem került a Woo-rendelésbe; kézi rögzítés szükséges.",
  },
  "CATALOG_SYNC.WRITE_UNCERTAIN": {
    status: 504,
    retryable: false,
    message:
      "A Woo termék-batch írásának eredménye bizonytalan (időtúllépés vagy elveszett válasz); a szinkron automatikus újrapróba nélkül megáll.",
  },
  "CATALOG_SYNC.META_MISSING": {
    status: 502,
    retryable: false,
    message:
      "A Woo REST v3 nem adta vissza a beszállítói meta mezőket; a szinkron megáll, hogy ne hozzon létre duplikált termékeket.",
  },
  "CATALOG_SYNC.WOO_REJECTED": {
    status: 422,
    retryable: false,
    message: "A Woo REST v3 elutasította a feed-szinkron kérését.",
  },
} as const satisfies Record<string, { status: number; retryable: boolean; message: string }>;

export type JobErrorCode = keyof typeof jobErrorCatalog;

export type AppErrorOptions = {
  cause?: unknown;
  internalReason?: string;
};

/**
 * Közös hibatípus a háttérjobokhoz (`DOMAIN.REASON`).
 * A `retryable` jelző alapján a Trigger.dev task eldöntheti, szabad-e automatikusan újrapróbálni.
 */
export class AppError extends Error {
  readonly code: JobErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly userMessage: string;
  readonly internalReason: string | undefined;

  constructor(code: JobErrorCode, options?: AppErrorOptions) {
    const entry = jobErrorCatalog[code];
    super(entry.message, { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.status = entry.status;
    this.retryable = entry.retryable;
    this.userMessage = entry.message;
    this.internalReason = options?.internalReason;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
