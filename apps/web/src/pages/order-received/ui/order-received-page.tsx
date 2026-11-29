import type { Metadata } from "next";
import { cookies, headers } from "next/headers";

import { parseReturnedPaymentError } from "@/entities/order";
import { getGuestOrderCookieName, loadOrderForConfirmation } from "@/entities/order/index.server";
import { checkBffRateLimit, getClientIpFromHeaders } from "@/shared/api/index.server";
import { routes } from "@/shared/config";
import { getBrandOrNotFound, getBrandStripePublishableKey } from "@/shared/config/index.server";
import { errorCatalog } from "@/shared/lib/errors";
import { buildPageMetadata } from "@/shared/lib/seo";

import { orderReceivedTexts } from "../config/texts";
import { OrderConfirmationClient } from "./order-confirmation-client";

type OrderReceivedPageProps = {
  params: Promise<{ brand: string; id: string }>;
  searchParams: Promise<{
    key?: string;
    payment_error?: string;
    transactionId?: string;
  }>;
};

function parsePositiveOrderId(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 0;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

/** A rendelés-visszaigazoló oldal minden környezetben `noindex`. */
export async function generateOrderReceivedMetadata({
  params,
}: {
  params: Promise<{ brand: string; id: string }>;
}): Promise<Metadata> {
  const { brand: brandId, id } = await params;
  const brand = getBrandOrNotFound(brandId);
  const parsedId = parsePositiveOrderId(id);
  return buildPageMetadata({
    brand,
    title: orderReceivedTexts.title,
    description: orderReceivedTexts.description,
    canonicalPath: routes.orderReceived(parsedId),
    noIndex: true,
  });
}

export async function OrderReceivedPage({ params, searchParams }: OrderReceivedPageProps) {
  const { brand: brandId, id } = await params;
  const brand = getBrandOrNotFound(brandId);
  const query = await searchParams;
  const orderId = parsePositiveOrderId(id);
  const orderKey = query.key ?? "";
  const stripePublishableKey = getBrandStripePublishableKey(brand);

  const cookieStore = await cookies();
  const guestCookieRaw = cookieStore.get(getGuestOrderCookieName(brand.id))?.value;

  // Aláíratlan vendég-cookie mellett a Woo-t elérő RSC-hívás is rate limit alatt áll (ADR-0018).
  const requestHeaders = await headers();
  const limit = await checkBffRateLimit(
    `order-page:${brand.id}:${getClientIpFromHeaders(requestHeaders)}`,
  );

  const loaded = limit.allowed
    ? await loadOrderForConfirmation({ brand, orderId, orderKey, guestCookieRaw })
    : ({
        kind: "error",
        code: "CART.RATE_LIMITED",
        message: errorCatalog["CART.RATE_LIMITED"].message,
      } as const);

  const returnedError = parseReturnedPaymentError(query);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <OrderConfirmationClient
        orderId={orderId}
        orderKey={orderKey}
        brandPayments={brand.payments}
        locale={brand.locale}
        stripePublishableKey={stripePublishableKey}
        initialState={
          loaded.kind === "ok"
            ? { kind: "ok", order: loaded.order }
            : loaded.kind === "needs_email"
              ? { kind: "needs_email" }
              : { kind: "error", message: loaded.message }
        }
        returnedError={returnedError}
      />
    </div>
  );
}
