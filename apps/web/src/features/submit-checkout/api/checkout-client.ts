import type { OrderDto, PaymentNextActionDto } from "@/entities/order";
import { errorCatalog } from "@/shared/lib/errors";

import type {
  CheckoutFieldErrors,
  CheckoutSubmitInput,
  PaymentGatewayId,
} from "../model/checkout-schema";

export type CheckoutApiResult =
  | { ok: true; result: PaymentNextActionDto }
  | {
      ok: false;
      code: string;
      message: string;
      fieldErrors?: CheckoutFieldErrors;
      orderId?: number;
      orderKey?: string;
    };

export type OrderLookupApiResult =
  { ok: true; order: OrderDto } | { ok: false; code: string; message: string };

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function unexpectedClientError() {
  return {
    ok: false as const,
    code: "APP.UNEXPECTED",
    message: errorCatalog["APP.UNEXPECTED"].message,
  };
}

function isValidBffResponse(body: unknown): body is { ok: boolean; message?: unknown } {
  if (typeof body !== "object" || body === null) return false;
  const record = body as Record<string, unknown>;
  if (typeof record.ok !== "boolean") return false;
  if (!record.ok && typeof record.message !== "string") return false;
  return true;
}

async function safeFetchJson<T>(url: string, init: RequestInit, fallback: () => T): Promise<T> {
  try {
    const response = await fetch(url, init);
    const body = await readJsonSafe<unknown>(response);
    return isValidBffResponse(body) ? (body as T) : fallback();
  } catch {
    return fallback();
  }
}

export async function submitCheckoutRequest(
  input: CheckoutSubmitInput,
): Promise<CheckoutApiResult> {
  return safeFetchJson(
    "/api/checkout",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    unexpectedClientError,
  );
}

export async function retryOrderPaymentRequest(
  orderId: number,
  input: {
    key: string;
    billingEmail?: string;
    paymentMethod: PaymentGatewayId;
    paymentData?: Array<{ key: string; value: string | boolean }>;
  },
): Promise<CheckoutApiResult> {
  return safeFetchJson(
    `/api/checkout/${orderId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    unexpectedClientError,
  );
}

export async function lookupOrderRequest(
  orderId: number,
  input: { key: string; billingEmail: string },
): Promise<OrderLookupApiResult> {
  return safeFetchJson(
    `/api/checkout/order/${orderId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    unexpectedClientError,
  );
}

export async function refreshOrderRequest(
  orderId: number,
  key: string,
): Promise<OrderLookupApiResult> {
  return safeFetchJson(
    `/api/checkout/order/${orderId}?key=${encodeURIComponent(key)}`,
    {
      method: "GET",
      cache: "no-store",
    },
    unexpectedClientError,
  );
}
