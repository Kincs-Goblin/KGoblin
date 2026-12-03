import type { StoreOrder } from "@kg/woo-client";
import { z } from "zod";

export const paymentGatewaySchema = z.enum(["stripe", "barion", "simplepay"]);
export type PaymentGatewayId = z.infer<typeof paymentGatewaySchema>;

export const paymentDataItemSchema = z.object({
  key: z.string().trim().min(1).max(120),
  value: z.union([z.string().max(1024), z.boolean()]),
});

export type PaymentDataItem = z.infer<typeof paymentDataItemSchema>;

/**
 * Gatewayenként engedélyezett `payment_data` kulcsok (tetszőleges `$_POST`-kulcs injektálás ellen).
 */
export const ALLOWED_PAYMENT_DATA_KEYS: Record<PaymentGatewayId, readonly string[]> = {
  stripe: [
    "wc-stripe-payment-method",
    "wc_stripe_selected_upe_payment_type",
    "wc-stripe-payment-type",
    "wc-stripe-new-payment-method",
  ],
  barion: [],
  simplepay: [],
};

export function findDisallowedPaymentDataKeys(
  gateway: PaymentGatewayId,
  paymentData: readonly PaymentDataItem[] | undefined,
): string[] {
  if (!paymentData || paymentData.length === 0) return [];
  const allowed = new Set(ALLOWED_PAYMENT_DATA_KEYS[gateway]);
  return paymentData.filter((item) => !allowed.has(item.key)).map((item) => item.key);
}

export type OrderMoneyDto = {
  amount: string;
  currency: string;
  minorUnit: number;
};

export type OrderItemDto = {
  id: number;
  name: string;
  quantity: number;
  sku: string;
  imageUrl: string | null;
  imageAlt: string;
  lineSubtotal: OrderMoneyDto;
  lineTotal: OrderMoneyDto;
};

export type OrderDto = {
  id: number;
  orderNumber: string;
  orderKey: string;
  status: string;
  needsPayment: boolean;
  needsShipping: boolean;
  paymentMethod: string;
  paymentMethodTitle: string;
  items: OrderItemDto[];
  totals: {
    subtotal: OrderMoneyDto;
    discount: OrderMoneyDto;
    shipping: OrderMoneyDto;
    tax: OrderMoneyDto;
    total: OrderMoneyDto;
  };
};

export type PaymentNextActionDto = {
  orderId: number;
  orderKey: string;
  status: string;
  paymentStatus: "success" | "failure" | "pending" | "error";
  redirectUrl: string;
  stripeClientSecret?: string;
};

export type ReturnedPaymentErrorCode = "cancelled" | "timeout" | "declined" | "failed";

export type ReturnedPaymentError = {
  code: ReturnedPaymentErrorCode;
  transactionId?: string;
};

const VALID_RETURNED_ERROR_CODES = new Set<ReturnedPaymentErrorCode>([
  "cancelled",
  "timeout",
  "declined",
  "failed",
]);
const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

/**
 * Kizárólag zárt hibakódot és formátum-ellenőrzött `transactionId`-t fogad el a visszatérési
 * query paraméterekből; nyers szöveget soha nem enged át (tartalomhamisítás elleni védelem).
 */
export function parseReturnedPaymentError(query: {
  payment_error?: string;
  transactionId?: string;
}): ReturnedPaymentError | undefined {
  const rawCode = query.payment_error?.trim().toLowerCase();
  const validCode: ReturnedPaymentErrorCode | undefined =
    rawCode && VALID_RETURNED_ERROR_CODES.has(rawCode as ReturnedPaymentErrorCode)
      ? (rawCode as ReturnedPaymentErrorCode)
      : rawCode === "1"
        ? "failed"
        : undefined;

  const rawTx = query.transactionId?.trim();
  const validTx = rawTx && TRANSACTION_ID_PATTERN.test(rawTx) ? rawTx : undefined;

  if (!validCode && !validTx) {
    return undefined;
  }

  return {
    code: validCode ?? "failed",
    ...(validTx ? { transactionId: validTx } : {}),
  };
}

/** Pénzösszeg minor unitban > 0 ellenőrzése JS lebegőpontos számítás nélkül. */
export function isPositiveMinorAmount(amount: string): boolean {
  try {
    return BigInt(amount.trim() || "0") > 0n;
  } catch {
    return false;
  }
}

/** Pénzösszeg minor unitban === 0 ellenőrzése JS lebegőpontos számítás nélkül. */
export function isZeroMinorAmount(amount: string): boolean {
  try {
    return BigInt(amount.trim() || "0") === 0n;
  } catch {
    return false;
  }
}

export function mapStoreOrderToDto(order: StoreOrder, orderKeyFallback = ""): OrderDto {
  const currency = order.totals.currency_code;
  const minorUnit = order.totals.currency_minor_unit;

  return {
    id: order.id,
    orderNumber: order.order_number || String(order.id),
    orderKey: order.order_key || orderKeyFallback,
    status: order.status,
    needsPayment: order.needs_payment,
    needsShipping: order.needs_shipping,
    paymentMethod: order.payment_method,
    paymentMethodTitle: order.payment_method_title || order.payment_method,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      sku: item.sku,
      imageUrl: item.images[0]?.src ?? null,
      imageAlt: item.images[0]?.alt || item.name,
      lineSubtotal: {
        amount: item.totals.line_subtotal,
        currency: item.totals.currency_code,
        minorUnit: item.totals.currency_minor_unit,
      },
      lineTotal: {
        amount: item.totals.line_total,
        currency: item.totals.currency_code,
        minorUnit: item.totals.currency_minor_unit,
      },
    })),
    totals: {
      subtotal: { amount: order.totals.subtotal, currency, minorUnit },
      discount: { amount: order.totals.total_discount, currency, minorUnit },
      shipping: { amount: order.totals.total_shipping, currency, minorUnit },
      tax: { amount: order.totals.total_tax, currency, minorUnit },
      total: { amount: order.totals.total_price, currency, minorUnit },
    },
  };
}
