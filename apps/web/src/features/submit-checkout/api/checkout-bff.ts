import "server-only";

import type { Brand } from "@kg/brand-config";
import { isWooError, type CheckoutAddressInput, type StoreClient } from "@kg/woo-client";
import { NextResponse, type NextRequest } from "next/server";

import {
  applyCartCookie,
  clearCartCookie,
  decodeCartCookie,
  getCartCookieName,
} from "@/entities/cart/index.server";
import {
  applyGuestOrderCookie,
  extractPaymentNextAction,
  isCompletedWithoutExternalRedirect,
} from "@/entities/order/index.server";
import {
  bffNoStoreHeaders,
  checkBffRateLimit,
  getBffClientIp,
  getStoreClient,
  isMutatingOriginAllowed,
  isSecureBffCookie,
  readBoundedRequestBody,
  type BffRateLimiter,
} from "@/shared/api/index.server";
import { resolveRequestBrand } from "@/shared/config";
import { errorCatalog, type ErrorCode } from "@/shared/lib/errors";

import {
  checkoutSubmitSchema,
  type CheckoutFieldErrors,
  type CheckoutSubmitInput,
} from "../model/checkout-schema";

const MAX_JSON_BODY_BYTES = 32 * 1024;
const IN_FLIGHT_TTL_MS = 30_000;
const MAX_IN_FLIGHT_KEYS = 500;

/**
 * Kosársession-alapú dupla beküldés elleni őr: megakadályozza, hogy egyidejű vagy gyorsan
 * megismételt kattintás két párhuzamos `/checkout` kérést indítson a Woo felé.
 * Cloudflare Workers környezetben izolátumon belüli, best-effort védelem; valódi
 * multi-izolátum idempotenciához KV/DO vagy kliensoldali idempotencia-kulcs szükséges (follow-up).
 */
const inFlightCheckouts = new Map<string, number>();

export function resetInFlightCheckouts(): void {
  inFlightCheckouts.clear();
}

function acquireInFlightLock(lockKey: string, nowMs: number): boolean {
  const existing = inFlightCheckouts.get(lockKey);
  if (existing !== undefined && nowMs - existing < IN_FLIGHT_TTL_MS) {
    return false;
  }

  if (inFlightCheckouts.size >= MAX_IN_FLIGHT_KEYS) {
    for (const [k, ts] of inFlightCheckouts.entries()) {
      if (nowMs - ts >= IN_FLIGHT_TTL_MS) {
        inFlightCheckouts.delete(k);
      }
    }
    while (inFlightCheckouts.size >= MAX_IN_FLIGHT_KEYS) {
      const oldest = inFlightCheckouts.keys().next().value;
      if (oldest === undefined) break;
      inFlightCheckouts.delete(oldest);
    }
  }

  inFlightCheckouts.set(lockKey, nowMs);
  return true;
}

function logCheckoutBffError(brandId: string, code: ErrorCode, error?: unknown): void {
  if (
    code !== "WOO.UNAVAILABLE" &&
    code !== "WOO.CONTRACT_MISMATCH" &&
    code !== "WOO.INVALID_RESPONSE" &&
    code !== "CHECKOUT.REDIRECT_NOT_ALLOWED" &&
    code !== "APP.UNEXPECTED"
  ) {
    return;
  }
  console.error("[checkout-bff] Checkout BFF hiba", {
    brandId,
    code,
    wooCode: isWooError(error) ? error.wooCode : undefined,
    status: isWooError(error) ? error.status : undefined,
  });
}

export type CheckoutBffDeps = {
  resolveBrand?: (request: NextRequest) => Brand | undefined;
  getStoreClient?: (brand: Brand) => StoreClient;
  now?: () => number;
  isSecure?: boolean;
  rateLimiter?: BffRateLimiter;
};

function errorResponse(
  code: ErrorCode,
  options?: { fieldErrors?: CheckoutFieldErrors; headers?: Record<string, string> },
): NextResponse {
  const entry = errorCatalog[code];
  return NextResponse.json(
    {
      ok: false,
      code,
      message: entry.message,
      ...(options?.fieldErrors && Object.keys(options.fieldErrors).length > 0
        ? { fieldErrors: options.fieldErrors }
        : {}),
    },
    { status: entry.status, headers: bffNoStoreHeaders(options?.headers) },
  );
}

function resolveWooAddressErrorField(
  prefix: "billingAddress" | "shippingAddress",
  rawDetail: string,
): string {
  const normalized = rawDetail.toLowerCase();
  if (normalized.includes("postcode") || normalized.includes("postal")) {
    return `${prefix}.postcode`;
  }
  if (normalized.includes("city")) {
    return `${prefix}.city`;
  }
  if (normalized.includes("country")) {
    return `${prefix}.country`;
  }
  if (normalized.includes("phone")) {
    return `${prefix}.phone`;
  }
  if (normalized.includes("email") && prefix === "billingAddress") {
    return `${prefix}.email`;
  }
  if (normalized.includes("first_name")) {
    return `${prefix}.firstName`;
  }
  if (normalized.includes("last_name")) {
    return `${prefix}.lastName`;
  }
  return `${prefix}.address1`;
}

function mapWooCheckoutError(
  wooCode: string | undefined,
  wooParams: Record<string, string> | undefined,
): {
  code: ErrorCode;
  fieldErrors?: CheckoutFieldErrors;
} {
  switch (wooCode) {
    case "kg_terms_not_accepted":
      return {
        code: "CHECKOUT.TERMS_NOT_ACCEPTED",
        fieldErrors: { acceptTerms: errorCatalog["CHECKOUT.TERMS_NOT_ACCEPTED"].message },
      };
    case "kg_payment_obligation_not_accepted":
      return {
        code: "CHECKOUT.PAYMENT_OBLIGATION_NOT_ACCEPTED",
        fieldErrors: {
          acceptPaymentObligation: errorCatalog["CHECKOUT.PAYMENT_OBLIGATION_NOT_ACCEPTED"].message,
        },
      };
    case "kg_missing_company_name":
      return {
        code: "CHECKOUT.VALIDATION_FAILED",
        fieldErrors: { companyName: "Céges számla esetén a cégnév megadása kötelező." },
      };
    case "kg_missing_tax_number":
    case "kg_invalid_tax_number":
      return {
        code: "CHECKOUT.INVALID_TAX_NUMBER",
        fieldErrors: { taxNumber: errorCatalog["CHECKOUT.INVALID_TAX_NUMBER"].message },
      };
    default: {
      const fieldErrors: CheckoutFieldErrors = {};
      if (wooCode?.includes("email")) {
        fieldErrors["billingAddress.email"] = "Érvényes email-címet adj meg.";
      }
      if (wooParams) {
        if (wooParams.billing_address) {
          const field = resolveWooAddressErrorField("billingAddress", wooParams.billing_address);
          fieldErrors[field] = "Kérjük, ellenőrizd a számlázási cím mezőit.";
        }
        if (wooParams.shipping_address) {
          const field = resolveWooAddressErrorField("shippingAddress", wooParams.shipping_address);
          fieldErrors[field] = "Kérjük, ellenőrizd a szállítási cím mezőit.";
        }
        if (wooParams.payment_method) {
          fieldErrors.paymentMethod = "A választott fizetési mód jelenleg nem érhető el.";
        }
      }
      return {
        code: "CHECKOUT.VALIDATION_FAILED",
        ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
      };
    }
  }
}

function toWooAddress(
  addr: CheckoutSubmitInput["billingAddress"] | NonNullable<CheckoutSubmitInput["shippingAddress"]>,
  companyName?: string,
): CheckoutAddressInput {
  return {
    first_name: addr.firstName,
    last_name: addr.lastName,
    company: companyName ?? "",
    address_1: addr.address1,
    address_2: addr.address2 ?? "",
    city: addr.city,
    state: "",
    postcode: addr.postcode,
    country: addr.country,
    ...(addr.email ? { email: addr.email } : {}),
    phone: addr.phone,
  };
}

export async function handleSubmitCheckout(
  request: NextRequest,
  deps: CheckoutBffDeps = {},
): Promise<NextResponse> {
  if (!isMutatingOriginAllowed(request)) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  const brand = (deps.resolveBrand ?? resolveRequestBrand)(request);
  if (!brand) {
    return errorResponse("BRAND.UNKNOWN_HOST");
  }

  const limit = await checkBffRateLimit(`checkout:${brand.id}:${getBffClientIp(request)}`, {
    now: deps.now,
    rateLimiter: deps.rateLimiter,
  });
  if (!limit.allowed) {
    return errorResponse("CART.RATE_LIMITED", {
      headers: { "Retry-After": String(limit.retryAfterSeconds) },
    });
  }

  const session = decodeCartCookie(request.cookies.get(getCartCookieName(brand.id))?.value);
  if (!session?.cartToken) {
    return errorResponse("CART.SESSION_INVALID");
  }

  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  const rawBody = await readBoundedRequestBody(request, MAX_JSON_BODY_BYTES);
  if (!rawBody.ok) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody.text);
  } catch {
    return errorResponse("CHECKOUT.VALIDATION_FAILED");
  }

  const parsedInput = checkoutSubmitSchema.safeParse(parsedJson);
  if (!parsedInput.success) {
    const fieldErrors: CheckoutFieldErrors = {};
    for (const issue of parsedInput.error.issues) {
      const key = issue.path.join(".");
      if (key && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return errorResponse("CHECKOUT.VALIDATION_FAILED", { fieldErrors });
  }

  const input = parsedInput.data;
  if (!brand.payments.includes(input.paymentMethod)) {
    return errorResponse("CHECKOUT.VALIDATION_FAILED", {
      fieldErrors: { paymentMethod: "A választott fizetési mód ebben az áruházban nem elérhető." },
    });
  }

  const nowMs = (deps.now ?? Date.now)();
  const lockKey = `${brand.id}:${session.cartToken}`;
  if (!acquireInFlightLock(lockKey, nowMs)) {
    return errorResponse("CHECKOUT.IN_PROGRESS");
  }

  const secure = deps.isSecure ?? isSecureBffCookie(request);

  try {
    const client = (deps.getStoreClient ?? getStoreClient)(brand);
    const cartState = await client.getCart(session);
    if (!cartState.cart.payment_methods.includes(input.paymentMethod)) {
      return errorResponse("CHECKOUT.VALIDATION_FAILED", {
        fieldErrors: {
          paymentMethod: "A választott fizetési mód jelenleg nem érhető el ehhez a kosárhoz.",
        },
      });
    }

    const billingWoo = toWooAddress(
      input.billingAddress,
      input.isCompany ? input.companyName : undefined,
    );
    const shippingWoo = input.sameAsBilling ? billingWoo : toWooAddress(input.shippingAddress!);

    const result = await client.submitCheckout(
      {
        billing_address: billingWoo,
        shipping_address: shippingWoo,
        payment_method: input.paymentMethod,
        ...(input.paymentData ? { payment_data: input.paymentData } : {}),
        ...(input.customerNote ? { customer_note: input.customerNote } : {}),
        extensions: {
          kg_headless: {
            is_company: input.isCompany,
            company_name: input.isCompany ? input.companyName : "",
            tax_number: input.isCompany ? input.taxNumber : "",
            accept_terms: input.acceptTerms,
            accept_payment_obligation: input.acceptPaymentObligation,
          },
        },
      },
      session,
    );

    const extracted = extractPaymentNextAction(brand, result.checkout, {
      paymentMethod: input.paymentMethod,
    });
    if (!extracted.ok) {
      logCheckoutBffError(brand.id, extracted.code);
      const entry = errorCatalog[extracted.code];
      const hasOrder = result.checkout.order_id > 0 && Boolean(result.checkout.order_key);
      const errResponse = NextResponse.json(
        {
          ok: false,
          code: extracted.code,
          message: entry.message,
          ...(hasOrder
            ? { orderId: result.checkout.order_id, orderKey: result.checkout.order_key }
            : {}),
        },
        { status: entry.status, headers: bffNoStoreHeaders() },
      );
      if (hasOrder) {
        applyGuestOrderCookie(
          errResponse,
          brand.id,
          {
            orderId: result.checkout.order_id,
            orderKey: result.checkout.order_key,
            billingEmail: input.billingAddress.email,
          },
          secure,
        );
        clearCartCookie(errResponse, brand.id, secure);
      }
      return errResponse;
    }

    const response = NextResponse.json(
      { ok: true, result: extracted.nextAction },
      { status: 200, headers: bffNoStoreHeaders() },
    );

    applyGuestOrderCookie(
      response,
      brand.id,
      {
        orderId: result.checkout.order_id,
        orderKey: result.checkout.order_key,
        billingEmail: input.billingAddress.email,
      },
      secure,
    );

    // Ha a fizetés már sikeres (`paymentStatus === "success"`), nincs hátra 3DS megerősítés, és a
    // `redirect_url` üres vagy a saját `/rendeles-visszaigazolas/` oldalunkra mutat (valódi Woo `Legacy.php`
    // és `CheckoutTrait` mindig kitölti a return URL-t), azonnal töröljük a kosár-cookie-t (M1).
    if (isCompletedWithoutExternalRedirect(brand, extracted.nextAction)) {
      clearCartCookie(response, brand.id, secure);
    } else {
      applyCartCookie(
        response,
        brand.id,
        {
          cartToken: result.cartToken ?? session.cartToken,
          nonce: result.nonce ?? session.nonce,
        },
        secure,
      );
    }

    return response;
  } catch (error) {
    if (isWooError(error)) {
      if (error.wooCode?.startsWith("kg_") || error.code === "CHECKOUT.VALIDATION_FAILED") {
        const mapped = mapWooCheckoutError(error.wooCode, error.wooParams);
        return errorResponse(mapped.code, { fieldErrors: mapped.fieldErrors });
      }
      const code: ErrorCode =
        error.code in errorCatalog ? (error.code as ErrorCode) : "WOO.UNAVAILABLE";
      logCheckoutBffError(brand.id, code, error);
      const response = errorResponse(code);
      if (code === "CART.SESSION_INVALID") {
        clearCartCookie(response, brand.id, secure);
      }
      return response;
    }
    logCheckoutBffError(brand.id, "WOO.UNAVAILABLE", error);
    return errorResponse("WOO.UNAVAILABLE");
  } finally {
    inFlightCheckouts.delete(lockKey);
  }
}
