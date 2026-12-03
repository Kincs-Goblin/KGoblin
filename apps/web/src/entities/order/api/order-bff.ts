import "server-only";

import { getAllowedPaymentRedirectHosts, type Brand } from "@kg/brand-config";
import {
  isRedirectUrlAllowedForHosts,
  isWooError,
  type StoreCheckoutResponse,
  type StoreClient,
} from "@kg/woo-client";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import {
  bffNoStoreHeaders,
  checkBffRateLimit,
  clearCartCookie,
  getBffClientIp,
  getStoreClient,
  isMutatingOriginAllowed,
  isSecureBffCookie,
  parseBoundedJsonBody,
  type BffRateLimiter,
} from "@/shared/api/index.server";
import { resolveRequestBrand } from "@/shared/config";
import { errorCatalog, type ErrorCode } from "@/shared/lib/errors";

import {
  findDisallowedPaymentDataKeys,
  mapStoreOrderToDto,
  paymentDataItemSchema,
  paymentGatewaySchema,
  type OrderDto,
  type PaymentGatewayId,
  type PaymentNextActionDto,
} from "../model/types";

const GUEST_ORDER_COOKIE_MAX_AGE_SECONDS = 60 * 15; // 15 perc
const MAX_JSON_BODY_BYTES = 16 * 1024;
const IN_FLIGHT_RETRY_TTL_MS = 30_000;
const MAX_IN_FLIGHT_RETRIES = 500;
const RETRYABLE_ORDER_STATUSES = new Set(["pending", "failed", "cancelled"]);

/**
 * Izolátumon belüli, best-effort dupla-retry védelem.
 * Cloudflare Workers környezetben nem osztott a többi izolátummal; valódi multi-izolátum
 * idempotenciához KV/DO vagy kliensoldali idempotencia-kulcs szükséges (follow-up).
 */
const inFlightOrderRetries = new Map<string, number>();

export function resetInFlightOrderRetries(): void {
  inFlightOrderRetries.clear();
}

function acquireOrderRetryLock(lockKey: string, nowMs: number): boolean {
  const existing = inFlightOrderRetries.get(lockKey);
  if (existing !== undefined && nowMs - existing < IN_FLIGHT_RETRY_TTL_MS) {
    return false;
  }
  if (inFlightOrderRetries.size >= MAX_IN_FLIGHT_RETRIES) {
    for (const [k, ts] of inFlightOrderRetries.entries()) {
      if (nowMs - ts >= IN_FLIGHT_RETRY_TTL_MS) {
        inFlightOrderRetries.delete(k);
      }
    }
    while (inFlightOrderRetries.size >= MAX_IN_FLIGHT_RETRIES) {
      const oldest = inFlightOrderRetries.keys().next().value;
      if (oldest === undefined) break;
      inFlightOrderRetries.delete(oldest);
    }
  }
  inFlightOrderRetries.set(lockKey, nowMs);
  return true;
}

function logOrderBffError(brandId: string, code: ErrorCode, error?: unknown): void {
  if (
    code !== "WOO.UNAVAILABLE" &&
    code !== "WOO.CONTRACT_MISMATCH" &&
    code !== "WOO.INVALID_RESPONSE" &&
    code !== "CHECKOUT.REDIRECT_NOT_ALLOWED" &&
    code !== "APP.UNEXPECTED"
  ) {
    return;
  }
  console.error("[order-bff] Rendelés BFF hiba", {
    brandId,
    code,
    wooCode: isWooError(error) ? error.wooCode : undefined,
    status: isWooError(error) ? error.status : undefined,
  });
}

const guestOrderCookieSchema = z.object({
  orderId: z.number().int().positive(),
  orderKey: z.string().min(1).max(256),
  billingEmail: z.string().email().max(254),
});

const orderLookupBodySchema = z.object({
  key: z.string().trim().min(1).max(256),
  billingEmail: z.string().trim().email().max(254),
});

const retryPaymentBodySchema = z
  .object({
    key: z.string().trim().min(1).max(256),
    billingEmail: z.string().trim().email().max(254).optional(),
    paymentMethod: paymentGatewaySchema,
    paymentData: z.array(paymentDataItemSchema).max(10).optional(),
  })
  .superRefine((data, ctx) => {
    const disallowed = findDisallowedPaymentDataKeys(data.paymentMethod, data.paymentData);
    if (disallowed.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["paymentData"],
        message: "Nem engedélyezett fizetési adatkulcs a választott fizetési módhoz.",
      });
    }
  });

export type GuestOrderContext = z.infer<typeof guestOrderCookieSchema>;

export type OrderBffDeps = {
  resolveBrand?: (request: NextRequest) => Brand | undefined;
  getStoreClient?: (brand: Brand) => StoreClient;
  now?: () => number;
  isSecure?: boolean;
  rateLimiter?: BffRateLimiter;
};

export function getGuestOrderCookieName(brandId: string): string {
  return `kg_${brandId}_guest_order`;
}

export function encodeGuestOrderCookie(context: GuestOrderContext): string {
  return Buffer.from(JSON.stringify(context), "utf8").toString("base64url");
}

export function decodeGuestOrderCookie(raw: string | undefined): GuestOrderContext | undefined {
  if (!raw) return undefined;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = guestOrderCookieSchema.safeParse(JSON.parse(decoded));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function applyGuestOrderCookie(
  response: NextResponse,
  brandId: string,
  context: GuestOrderContext,
  secure: boolean,
): void {
  response.cookies.set(getGuestOrderCookieName(brandId), encodeGuestOrderCookie(context), {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: GUEST_ORDER_COOKIE_MAX_AGE_SECONDS,
  });
}

function errorResponse(code: ErrorCode, headers?: Record<string, string>): NextResponse {
  const entry = errorCatalog[code];
  return NextResponse.json(
    { ok: false, code, message: entry.message },
    { status: entry.status, headers: bffNoStoreHeaders(headers) },
  );
}

export function extractPaymentNextAction(
  brand: Brand,
  checkout: StoreCheckoutResponse,
  options?: { allowLocalHttp?: boolean; paymentMethod?: PaymentGatewayId },
): { ok: true; nextAction: PaymentNextActionDto } | { ok: false; code: ErrorCode } {
  const redirectUrl = checkout.payment_result?.redirect_url ?? "";
  if (redirectUrl) {
    const parsedGateway = paymentGatewaySchema.safeParse(
      options?.paymentMethod ?? checkout.payment_method,
    );
    const allowedHosts = getAllowedPaymentRedirectHosts(
      brand,
      parsedGateway.success ? parsedGateway.data : undefined,
    );
    if (!isRedirectUrlAllowedForHosts(redirectUrl, allowedHosts, options)) {
      return { ok: false, code: "CHECKOUT.REDIRECT_NOT_ALLOWED" };
    }
  }

  const secretEntry = checkout.payment_result?.payment_details.find(
    (detail) => detail.key === "payment_intent_secret",
  );
  const rawPaymentStatus = checkout.payment_result?.payment_status;
  const paymentStatus =
    rawPaymentStatus === undefined || rawPaymentStatus === "" ? "pending" : rawPaymentStatus;

  if ((paymentStatus === "failure" || paymentStatus === "error") && !redirectUrl) {
    return { ok: false, code: "CHECKOUT.PAYMENT_DECLINED" };
  }

  return {
    ok: true,
    nextAction: {
      orderId: checkout.order_id,
      orderKey: checkout.order_key,
      status: checkout.status,
      paymentStatus,
      redirectUrl,
      ...(secretEntry?.value ? { stripeClientSecret: secretEntry.value } : {}),
    },
  };
}

export type OrderConfirmationLoadResult =
  | { kind: "ok"; order: OrderDto }
  | { kind: "needs_email" }
  | { kind: "error"; code: ErrorCode; message: string };

export async function loadOrderForConfirmation(params: {
  brand: Brand;
  orderId: number;
  orderKey: string;
  guestCookieRaw?: string;
  explicitBillingEmail?: string;
  storeClient?: StoreClient;
}): Promise<OrderConfirmationLoadResult> {
  const { brand, orderId, orderKey, guestCookieRaw, explicitBillingEmail } = params;
  const trimmedKey = orderKey.trim();
  if (!Number.isInteger(orderId) || orderId <= 0 || !trimmedKey) {
    return {
      kind: "error",
      code: "CHECKOUT.ORDER_NOT_FOUND",
      message: errorCatalog["CHECKOUT.ORDER_NOT_FOUND"].message,
    };
  }

  const cookieContext = decodeGuestOrderCookie(guestCookieRaw);
  const billingEmail =
    explicitBillingEmail?.trim() ||
    (cookieContext && cookieContext.orderId === orderId && cookieContext.orderKey === trimmedKey
      ? cookieContext.billingEmail
      : undefined);

  if (!billingEmail) {
    return { kind: "needs_email" };
  }

  const client = params.storeClient ?? getStoreClient(brand);
  try {
    const order = await client.getOrder({
      orderId,
      key: trimmedKey,
      billingEmail,
    });
    return { kind: "ok", order: mapStoreOrderToDto(order, trimmedKey) };
  } catch (error) {
    const code: ErrorCode = isWooError(error) ? (error.code as ErrorCode) : "WOO.UNAVAILABLE";
    const resolved = code in errorCatalog ? code : "CHECKOUT.ORDER_NOT_FOUND";
    logOrderBffError(brand.id, resolved, error);
    return {
      kind: "error",
      code: resolved,
      message: errorCatalog[resolved].message,
    };
  }
}

function parsePositiveOrderId(orderIdRaw: string): number | null {
  const trimmed = orderIdRaw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function isInternalOrderConfirmationRedirect(brand: Brand, redirectUrl: string): boolean {
  if (!redirectUrl) return true;
  try {
    const parsed = new URL(redirectUrl);
    if (!parsed.pathname.startsWith("/rendeles-visszaigazolas/")) {
      return false;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const brandDomains = brand.canonicalDomain
      ? [...brand.domains, brand.canonicalDomain]
      : brand.domains;
    return brandDomains.some(
      (d) =>
        d
          .trim()
          .toLowerCase()
          .replace(/:\d+$/, "")
          .replace(/^www\./, "") === host,
    );
  } catch {
    return false;
  }
}

export function isCompletedWithoutExternalRedirect(
  brand: Brand,
  nextAction: PaymentNextActionDto,
): boolean {
  return (
    nextAction.paymentStatus === "success" &&
    !nextAction.stripeClientSecret &&
    isInternalOrderConfirmationRedirect(brand, nextAction.redirectUrl)
  );
}

export async function handleOrderGet(
  request: NextRequest,
  orderIdRaw: string,
  deps: OrderBffDeps = {},
): Promise<NextResponse> {
  const brand = (deps.resolveBrand ?? resolveRequestBrand)(request);
  if (!brand) return errorResponse("BRAND.UNKNOWN_HOST");

  const orderId = parsePositiveOrderId(orderIdRaw);
  const key = request.nextUrl.searchParams.get("key")?.trim() ?? "";
  if (orderId === null || !key) {
    return errorResponse("CHECKOUT.ORDER_NOT_FOUND");
  }

  const limit = await checkBffRateLimit(`order-get:${brand.id}:${getBffClientIp(request)}`, {
    now: deps.now,
    rateLimiter: deps.rateLimiter,
  });
  if (!limit.allowed) {
    return errorResponse("CART.RATE_LIMITED", {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const loaded = await loadOrderForConfirmation({
    brand,
    orderId,
    orderKey: key,
    guestCookieRaw: request.cookies.get(getGuestOrderCookieName(brand.id))?.value,
    storeClient: (deps.getStoreClient ?? getStoreClient)(brand),
  });

  if (loaded.kind === "needs_email") {
    return errorResponse("CHECKOUT.ORDER_NOT_FOUND");
  }
  if (loaded.kind === "error") {
    return errorResponse(loaded.code);
  }

  return NextResponse.json(
    { ok: true, order: loaded.order },
    { status: 200, headers: bffNoStoreHeaders() },
  );
}

export async function handleOrderLookup(
  request: NextRequest,
  orderIdRaw: string,
  deps: OrderBffDeps = {},
): Promise<NextResponse> {
  if (!isMutatingOriginAllowed(request)) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }
  const brand = (deps.resolveBrand ?? resolveRequestBrand)(request);
  if (!brand) return errorResponse("BRAND.UNKNOWN_HOST");

  const orderId = parsePositiveOrderId(orderIdRaw);
  if (orderId === null) {
    return errorResponse("CHECKOUT.ORDER_NOT_FOUND");
  }

  const limit = await checkBffRateLimit(`order-lookup:${brand.id}:${getBffClientIp(request)}`, {
    now: deps.now,
    rateLimiter: deps.rateLimiter,
  });
  if (!limit.allowed) {
    return errorResponse("CART.RATE_LIMITED", {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const bodyResult = await parseBoundedJsonBody(
    request,
    orderLookupBodySchema,
    MAX_JSON_BODY_BYTES,
  );
  if (!bodyResult.ok) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  const loaded = await loadOrderForConfirmation({
    brand,
    orderId,
    orderKey: bodyResult.data.key,
    explicitBillingEmail: bodyResult.data.billingEmail,
    storeClient: (deps.getStoreClient ?? getStoreClient)(brand),
  });

  if (loaded.kind === "needs_email") {
    return errorResponse("CHECKOUT.ORDER_NOT_FOUND");
  }
  if (loaded.kind === "error") {
    return errorResponse(loaded.code);
  }

  const response = NextResponse.json(
    { ok: true, order: loaded.order },
    { status: 200, headers: bffNoStoreHeaders() },
  );
  applyGuestOrderCookie(
    response,
    brand.id,
    {
      orderId,
      orderKey: bodyResult.data.key,
      billingEmail: bodyResult.data.billingEmail,
    },
    deps.isSecure ?? isSecureBffCookie(request),
  );
  return response;
}

export async function handleRetryOrderPayment(
  request: NextRequest,
  orderIdRaw: string,
  deps: OrderBffDeps = {},
): Promise<NextResponse> {
  if (!isMutatingOriginAllowed(request)) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }
  const brand = (deps.resolveBrand ?? resolveRequestBrand)(request);
  if (!brand) return errorResponse("BRAND.UNKNOWN_HOST");

  const orderId = parsePositiveOrderId(orderIdRaw);
  if (orderId === null) {
    return errorResponse("CHECKOUT.ORDER_NOT_FOUND");
  }

  const limit = await checkBffRateLimit(`order-retry:${brand.id}:${getBffClientIp(request)}`, {
    now: deps.now,
    rateLimiter: deps.rateLimiter,
  });
  if (!limit.allowed) {
    return errorResponse("CART.RATE_LIMITED", {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const bodyResult = await parseBoundedJsonBody(
    request,
    retryPaymentBodySchema,
    MAX_JSON_BODY_BYTES,
  );
  if (!bodyResult.ok) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  if (!brand.payments.includes(bodyResult.data.paymentMethod)) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  const cookieContext = decodeGuestOrderCookie(
    request.cookies.get(getGuestOrderCookieName(brand.id))?.value,
  );
  const billingEmail =
    bodyResult.data.billingEmail ??
    (cookieContext &&
    cookieContext.orderId === orderId &&
    cookieContext.orderKey === bodyResult.data.key
      ? cookieContext.billingEmail
      : undefined);

  if (!billingEmail) {
    return errorResponse("CHECKOUT.ORDER_NOT_FOUND");
  }

  const nowMs = (deps.now ?? Date.now)();
  const retryLockKey = `${brand.id}:order:${orderId}`;
  if (!acquireOrderRetryLock(retryLockKey, nowMs)) {
    return errorResponse("CHECKOUT.IN_PROGRESS");
  }

  try {
    const client = (deps.getStoreClient ?? getStoreClient)(brand);
    // A Woo `CheckoutOrder` (`POST /wc/store/v1/checkout/{id}`) megköveteli a `billing_address`
    // (és `shipping_address`) mezőket a kérésben, ezért először lekérjük az ellenőrzött rendelést.
    const existingOrder = await client.getOrder({
      orderId,
      key: bodyResult.data.key,
      billingEmail,
    });

    if (!existingOrder.needs_payment || !RETRYABLE_ORDER_STATUSES.has(existingOrder.status)) {
      return errorResponse("CHECKOUT.ORDER_ALREADY_PAID");
    }

    const result = await client.payOrder({
      orderId,
      key: bodyResult.data.key,
      billingEmail,
      payment_method: bodyResult.data.paymentMethod,
      ...(bodyResult.data.paymentData ? { payment_data: bodyResult.data.paymentData } : {}),
      billing_address: existingOrder.billing_address,
      shipping_address: existingOrder.shipping_address,
    });

    const extracted = extractPaymentNextAction(brand, result.checkout, {
      paymentMethod: bodyResult.data.paymentMethod,
    });
    if (!extracted.ok) {
      logOrderBffError(brand.id, extracted.code);
      return errorResponse(extracted.code);
    }

    const secure = deps.isSecure ?? isSecureBffCookie(request);
    const response = NextResponse.json(
      { ok: true, result: extracted.nextAction },
      { status: 200, headers: bffNoStoreHeaders() },
    );
    applyGuestOrderCookie(
      response,
      brand.id,
      { orderId, orderKey: bodyResult.data.key, billingEmail },
      secure,
    );
    if (isCompletedWithoutExternalRedirect(brand, extracted.nextAction)) {
      clearCartCookie(response, brand.id, secure);
    }
    return response;
  } catch (error) {
    const code: ErrorCode = isWooError(error) ? (error.code as ErrorCode) : "WOO.UNAVAILABLE";
    const resolved = code in errorCatalog ? code : "CHECKOUT.PAYMENT_DECLINED";
    logOrderBffError(brand.id, resolved, error);
    return errorResponse(resolved);
  } finally {
    inFlightOrderRetries.delete(retryLockKey);
  }
}
