import { getBrandById, type Brand } from "@kg/brand-config";
import { emailTemplates } from "@kg/emails";
import { isWooError } from "@kg/woo-client";
import type { RestOrder, RestOrderAddress, RestOrderUpdateInput } from "@kg/woo-client/rest";
import { z } from "zod";

import { getBrandEmailSenderConfig } from "../env";
import { AppError, isAppError } from "../errors";
import { prepareTransactionalEmail, type SendEmailDeps } from "./send-email";

export const SEND_ORDER_CONFIRMATION_TASK_ID = "send-order-confirmation";

const ORDER_CONFIRMATION_TYPE = "order-confirmation";

/**
 * A task payloadja: csak hivatkozás (KG-85 szabály). Szerződés az indítóval (`apps/web` `order-paid-jobs`):
 * `{ brandId, orderId }`. A címzettet és a tartalmat a task a Woo REST v3-ból olvassa.
 */
export const orderConfirmationPayloadSchema = z.object({
  brandId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  orderId: z.number().int().positive(),
});

export type OrderConfirmationPayload = z.infer<typeof orderConfirmationPayloadSchema>;

/**
 * A küldés állapota a Woo-rendelés metájában (a Woo-rendelés az állapottár, mint a `forward-order`-nél). Így egy
 * későbbi futás (pl. bukott futás után újra beérkező webhook, Replay) 24 óra után sem küld kétszer, amikor a Resend
 * már nem dedupál.
 */
export const ORDER_CONFIRMATION_META = "kg_email_order_confirmation";

export const ORDER_EMAIL_STATUS = {
  /** A küldés elindult, az eredménye még nincs rögzítve: egy későbbi futás bizonytalannak tekinti. */
  sending: "sending",
  /** A levél biztosan nem ment el (pl. kapcsolódási hiba, a Resend elutasította): újraküldhető. */
  notSent: "not_sent",
  sent: "sent",
} as const;

/** Fizetett vagy már teljesített rendelés kap visszaigazolást; más állapotnál (pl. közben lemondva) kimarad. */
const CONFIRMABLE_ORDER_STATUSES: ReadonlySet<string> = new Set(["processing", "completed"]);

/** A `not_sent` jelölés írása ennyiszer próbálkozik (lásd `markNotSent`). */
const NOT_SENT_WRITE_ATTEMPTS = 3;

export type OrderEmailWooPort = {
  getOrder(id: number): Promise<RestOrder | null>;
  updateOrder(id: number, input: RestOrderUpdateInput): Promise<unknown>;
};

export type OrderConfirmationDeps = {
  /** Lusta: feladó nélküli brandnél a Woo-kliens (és a hitelesítő adatai) nem kell. */
  createWoo: () => OrderEmailWooPort;
  email: SendEmailDeps;
};

export type OrderConfirmationResult = {
  brandId: string;
  orderId: number;
  /**
   * `sent`: most ment ki; `already_sent`: a meta szerint már kiment, nincs küldés; `skipped_not_configured`: a brandnek
   * nincs email-feladója (`email.sender`), a Woo-t sem hívja; `skipped_status`: a rendelés nem fizetett állapotú.
   */
  outcome: "sent" | "already_sent" | "skipped_not_configured" | "skipped_status";
  /** Resend-azonosító, csak `sent`-nél. */
  messageId?: string;
};

export function parseOrderConfirmationPayload(
  payload: unknown,
): OrderConfirmationPayload & { brand: Brand } {
  const parsed = orderConfirmationPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError("JOB.INVALID_PAYLOAD", {
      internalReason: `Érvénytelen send-order-confirmation payload (mezők: ${parsed.error.issues
        .map((issue) => issue.path.join(".") || "(payload)")
        .join(", ")})`,
    });
  }
  const brand = getBrandById(parsed.data.brandId);
  if (!brand) {
    throw new AppError("BRAND.UNKNOWN_ID", {
      internalReason: `Unknown brandId: ${parsed.data.brandId}`,
    });
  }
  return { ...parsed.data, brand };
}

function orderInvalid(reason: string): AppError {
  return new AppError("EMAIL.ORDER_INVALID", { internalReason: reason });
}

/** Egysoros, korlátos szöveg a Woo-adatból (a regiszter sémája sortörést és túl hosszú sort nem enged). */
function oneLine(value: string | null | undefined, max: number): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set(["HUF", "JPY", "KRW"]);

/**
 * Woo pénzösszegek (string, legfeljebb 6 tizedes) összege formázva. Csak a Woo nettó és adó mezőit adja össze
 * megjelenítéshez (a REST v3 a bruttót soronként nem adja); a végösszeg mindig a Woo `total` mezője.
 */
function sumCents(...values: string[]): number {
  let cents = 0;
  for (const value of values) {
    const parsed = Number(value.trim() === "" ? "0" : value);
    if (!Number.isFinite(parsed)) throw orderInvalid("Érvénytelen pénzösszeg a rendelésben");
    cents += parsed * 100;
  }
  return Math.round(cents);
}

function formatCents(order: RestOrder, locale: string, cents: number): string {
  const digits = ZERO_DECIMAL_CURRENCIES.has(order.currency) ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: order.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
}

function countryName(code: string, locale: string): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Postacím soronként, magyar sorrendben (név, cég, irányítószám és város, utca, ország); üres sor nélkül. */
function addressLines(address: RestOrderAddress, locale: string): string[] {
  return [
    `${address.first_name} ${address.last_name}`,
    address.company,
    `${address.postcode} ${address.city}`,
    address.address_1,
    address.address_2,
    countryName(address.country, locale),
  ]
    .map((line) => oneLine(line, 200))
    .filter(Boolean);
}

/**
 * A Woo-rendelésből a `order-confirmation` sablon props-a. Csak megjelenít: tételenként a kedvezmény előtti bruttó
 * (`subtotal + subtotal_tax`), a kedvezmény, a szállítási sorok és a díjak bruttója; a végösszeg a Woo `total`-ja.
 */
export function mapOrderToConfirmationProps(order: RestOrder, brand: Brand) {
  const locale = brand.locale;
  const money = (...values: string[]) => formatCents(order, locale, sumCents(...values));
  const billing = order.billing;
  // Numerikus negálás (nem string-előtag): üres vagy hiányzó adórész sem ad `NaN`-t.
  const discountCents = sumCents(order.discount_total, order.discount_tax);
  const shippingAddress = order.shipping?.address_1 ? addressLines(order.shipping, locale) : [];
  const shippingMethods = order.shipping_lines
    .map((line) => oneLine(line.method_title, 100))
    .filter(Boolean);

  return {
    orderNumber: /^[A-Za-z0-9_-]{1,32}$/.test(order.number) ? order.number : String(order.id),
    firstName: oneLine(billing?.first_name, 64) || undefined,
    items: order.line_items.map((item) => ({
      name: oneLine(item.name, 200),
      quantity: item.quantity,
      total: money(item.subtotal, item.subtotal_tax),
    })),
    subtotal: money(...order.line_items.flatMap((item) => [item.subtotal, item.subtotal_tax])),
    discount: discountCents > 0 ? formatCents(order, locale, -discountCents) : undefined,
    shipping:
      order.shipping_lines.length > 0
        ? {
            method: oneLine(shippingMethods.join(", "), 100) || "-",
            total: money(...order.shipping_lines.flatMap((line) => [line.total, line.total_tax])),
          }
        : undefined,
    fees: order.fee_lines.map((fee) => ({
      name: oneLine(fee.name, 100),
      total: money(fee.total, fee.total_tax),
    })),
    total: money(order.total),
    paymentMethod: oneLine(order.payment_method_title, 100) || undefined,
    billingAddress: billing ? addressLines(billing, locale) : [],
    shippingAddress: shippingAddress.length > 0 ? shippingAddress : undefined,
  };
}

function readStatus(order: RestOrder): string | undefined {
  const entry = order.meta_data.find((item) => item.key === ORDER_CONFIRMATION_META);
  return typeof entry?.value === "string" ? entry.value : undefined;
}

async function callWoo<T>(step: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isWooError(error)) throw error;
    throw new AppError(
      error.code === "WOO.UNAVAILABLE" ? "WOO.UNAVAILABLE" : "WOO.INVALID_RESPONSE",
      {
        cause: error,
        internalReason: `Woo REST v3 hiba (${step}): ${error.code}${error.status ? ` ${error.status}` : ""}`,
      },
    );
  }
}

function setStatus(woo: OrderEmailWooPort, orderId: number, status: string): Promise<unknown> {
  return woo.updateOrder(orderId, {
    meta_data: [{ key: ORDER_CONFIRMATION_META, value: status }],
  });
}

/**
 * A Resend-hívás hibái közül azok, amelyeknél a levél biztosan nem ment el: a kérés el sem jutott
 * (`RESEND.CONNECT_FAILED`), vagy a Resend egyértelműen elutasította (sebességkorlát, keret, hitelesítés, érvénytelen
 * kérés). Pozitív lista: minden más (`EMAIL.SEND_UNCERTAIN`, `RESEND.IDEMPOTENCY_MISMATCH`,
 * `RESEND.IDEMPOTENCY_IN_PROGRESS`, egy jövőbeli új kód, nem `AppError` hiba) bizonytalan, és a `sending` marad. Az
 * `IDEMPOTENCY_IN_PROGRESS` azt jelzi, hogy egy korábbi kérés ugyanazzal a kulccsal még fut, és kimehet.
 */
const DEFINITELY_NOT_SENT_CODES: ReadonlySet<string> = new Set([
  "RESEND.CONNECT_FAILED",
  "RESEND.RATE_LIMITED",
  "RESEND.QUOTA_EXCEEDED",
  "RESEND.AUTH_FAILED",
  "RESEND.REJECTED",
]);

function isDefinitelyNotSent(error: unknown): error is AppError {
  return isAppError(error) && DEFINITELY_NOT_SENT_CODES.has(error.code);
}

/** Ha a jelölés nem sikerül, a `sending` marad, és egy későbbi futás bizonytalannak veszi (konzervatív). */
async function markNotSent(woo: OrderEmailWooPort, orderId: number): Promise<void> {
  for (let attempt = 1; attempt <= NOT_SENT_WRITE_ATTEMPTS; attempt += 1) {
    try {
      await setStatus(woo, orderId, ORDER_EMAIL_STATUS.notSent);
      return;
    } catch {
      // Következő próba.
    }
  }
}

/**
 * Rendelés-visszaigazolás egy fizetett rendelésre (KG-86). Menet: feladó nélküli brandnél kihagyás (a mai
 * alapállapot, fail-closed riasztás nélkül) → rendelés a Woo REST v3-ból → állapot a metából (`sent`: kész;
 * `sending`: bizonytalan, nincs küldés) → props a regiszter sémáján → `sending` jelölés → küldés a `send-email`
 * logikájával (`send-email:<brand>:order-confirmation:<orderId>` Resend-kulccsal) → `sent`. Nem logol; a hívó csak a
 * PII-mentes eredményt naplózhatja.
 */
export async function sendOrderConfirmation(
  input: OrderConfirmationPayload & { brand: Brand },
  deps: OrderConfirmationDeps,
): Promise<OrderConfirmationResult> {
  const { brand, orderId } = input;
  const base = { brandId: brand.id, orderId };
  if (!brand.email?.sender) return { ...base, outcome: "skipped_not_configured" };
  // A hiányzó kulcs konfigurációs hiba: a `sending` jelölés előtt álljon meg.
  getBrandEmailSenderConfig(brand, deps.email.env);

  const woo = deps.createWoo();
  const order = await callWoo("getOrder", () => woo.getOrder(orderId));
  if (!order) {
    throw new AppError("EMAIL.ORDER_NOT_FOUND", {
      internalReason: `A(z) ${orderId} rendelés nem található (${brand.id})`,
    });
  }
  if (!CONFIRMABLE_ORDER_STATUSES.has(order.status)) return { ...base, outcome: "skipped_status" };

  const status = readStatus(order);
  if (status === ORDER_EMAIL_STATUS.sent) return { ...base, outcome: "already_sent" };
  if (status === ORDER_EMAIL_STATUS.sending) {
    throw new AppError("EMAIL.SEND_UNCERTAIN", {
      internalReason: `${ORDER_CONFIRMATION_META}=sending: egy korábbi futás küldés közben állt le; Resend-ellenőrzés után a meta not_sent-re állítható`,
    });
  }

  const to = z.email().safeParse(order.billing?.email ?? "");
  if (!to.success) throw orderInvalid("Hiányzó vagy érvénytelen számlázási email-cím");
  const props = emailTemplates[ORDER_CONFIRMATION_TYPE].propsSchema.safeParse(
    mapOrderToConfirmationProps(order, brand),
  );
  if (!props.success) {
    throw orderInvalid(
      `A rendelésből nem állítható elő a visszaigazolás (mezők: ${props.error.issues
        .map((issue) => issue.path.join(".") || "(props)")
        .join(", ")})`,
    );
  }

  // A render és a küldő kliens a `sending` jelölés előtt készül el: ami itt elbukik (akár nem `AppError`-ral), az
  // biztosan nem ment el, és nem hagy `sending` metát. A jelölés után már csak a Resend-hívás fut.
  const prepared = await prepareTransactionalEmail(
    {
      brand,
      type: ORDER_CONFIRMATION_TYPE,
      referenceId: String(orderId),
      to: to.data,
      props: props.data,
    },
    deps.email,
  );

  await callWoo("updateOrder:sending", () => setStatus(woo, orderId, ORDER_EMAIL_STATUS.sending));
  let messageId: string;
  try {
    ({ messageId } = await prepared.send());
  } catch (error) {
    if (isDefinitelyNotSent(error)) await markNotSent(woo, orderId);
    throw error;
  }

  try {
    await setStatus(woo, orderId, ORDER_EMAIL_STATUS.sent);
  } catch {
    // A levél kiment; a jelölés hiánya csak egy későbbi futásnál okoz téves bizonytalan-riasztást, dupla küldést nem.
  }
  return { ...base, outcome: "sent", messageId };
}
