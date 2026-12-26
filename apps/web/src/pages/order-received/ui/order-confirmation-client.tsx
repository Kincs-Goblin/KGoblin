"use client";

import { loadStripe, type Stripe, type StripeCardElement } from "@stripe/stripe-js";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { useCart } from "@/entities/cart";
import { isPositiveMinorAmount, type OrderDto, type ReturnedPaymentError } from "@/entities/order";
import {
  checkoutTexts,
  lookupOrderRequest,
  refreshOrderRequest,
  retryOrderPaymentRequest,
  SimplePayNotice,
  type PaymentGatewayId,
} from "@/features/submit-checkout";
import { routes } from "@/shared/config";
import { errorCatalog } from "@/shared/lib/errors";
import { formatMoney } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button, buttonVariants } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Separator } from "@/shared/ui/separator";

import { orderReceivedTexts } from "../config/texts";

export type OrderConfirmationClientProps = {
  orderId: number;
  orderKey: string;
  brandPayments: readonly PaymentGatewayId[];
  locale?: string;
  stripePublishableKey?: string;
  initialState:
    { kind: "ok"; order: OrderDto } | { kind: "needs_email" } | { kind: "error"; message: string };
  returnedError?: ReturnedPaymentError;
};

/**
 * Előkészített deduplikációs pont a `KG-18` (PostHog / Meta CAPI `purchase` esemény) számára:
 * egy kifizetett rendelésre böngésző-munkamenetenként legfeljebb egyszer tüzelhet kliensoldali eseményt.
 */
function markPurchaseReadyOnce(orderId: number): void {
  if (typeof window === "undefined") return;
  try {
    const storageKey = `kg_purchase_tracked_${orderId}`;
    if (window.sessionStorage.getItem(storageKey)) return;
    window.sessionStorage.setItem(storageKey, "1");
  } catch {
    // Privát böngészési mód / tiltott storage esetén csendben kihagyjuk.
  }
}

export function OrderConfirmationClient({
  orderId,
  orderKey,
  brandPayments,
  locale = "hu-HU",
  stripePublishableKey,
  initialState,
  returnedError,
}: OrderConfirmationClientProps) {
  const { cart, loading: cartLoading, refreshCart } = useCart();

  const brandAllowedPayments = useMemo<readonly PaymentGatewayId[]>(
    () => brandPayments.filter((gw) => gw !== "stripe" || Boolean(stripePublishableKey)),
    [brandPayments, stripePublishableKey],
  );
  const availablePayments = useMemo<readonly PaymentGatewayId[]>(() => {
    // Üres kosárnál egyes Woo gatewayek elrejthetik magukat a `total === 0` miatt, ezért csak akkor
    // szűrünk a kosár `paymentMethods` listájára, ha a Woo adott vissza aktív módot vagy a kosár nem üres.
    if (cartLoading || (cart.itemsCount === 0 && cart.paymentMethods.length === 0)) {
      return brandAllowedPayments;
    }
    return brandAllowedPayments.filter((gw) => cart.paymentMethods.includes(gw));
  }, [brandAllowedPayments, cart.itemsCount, cart.paymentMethods, cartLoading]);

  const [order, setOrder] = useState<OrderDto | null>(
    initialState.kind === "ok" ? initialState.order : null,
  );
  const [needsEmail, setNeedsEmail] = useState(initialState.kind === "needs_email");
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialState.kind === "error" ? initialState.message : null,
  );

  const [emailInput, setEmailInput] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const [selectedRetryGateway, setSelectedRetryGateway] = useState<PaymentGatewayId>(
    brandPayments[0] ?? "barion",
  );
  const retryGateway = availablePayments.includes(selectedRetryGateway)
    ? selectedRetryGateway
    : (availablePayments[0] ?? selectedRetryGateway);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [stripeLoadError, setStripeLoadError] = useState<string | null>(null);

  const stripeCardMountRef = useRef<HTMLDivElement | null>(null);
  const stripeRef = useRef<Stripe | null>(null);
  const stripeCardRef = useRef<StripeCardElement | null>(null);

  const isSuccess = order?.status === "processing" || order?.status === "completed";
  const canRetry = Boolean(
    order &&
    order.needsPayment &&
    (order.status === "failed" ||
      order.status === "cancelled" ||
      (order.status === "pending" && Boolean(returnedError))),
  );

  // Sikeres rendelésnél szinkronizáljuk a kosarat (külső gatewayről visszatérve is garantáltan 0 lesz)
  // és rögzítjük az egyszeri `purchase` deduplikációs jelet (`KG-66` -> `KG-18`).
  useEffect(() => {
    if (!order || !isSuccess) return;
    markPurchaseReadyOnce(order.id);
    void refreshCart();
  }, [order, isSuccess, refreshCart]);

  useEffect(() => {
    if (
      !canRetry ||
      retryGateway !== "stripe" ||
      !stripePublishableKey ||
      !stripeCardMountRef.current
    ) {
      return;
    }
    let cancelled = false;
    let cardElement: StripeCardElement | null = null;

    void loadStripe(stripePublishableKey)
      .then((stripe) => {
        if (cancelled) return;
        if (!stripe || !stripeCardMountRef.current) {
          setStripeLoadError(checkoutTexts.stripeNotReadyError);
          return;
        }
        setStripeLoadError(null);
        stripeRef.current = stripe;
        cardElement = stripe.elements().create("card");
        cardElement.mount(stripeCardMountRef.current);
        stripeCardRef.current = cardElement;
      })
      .catch(() => {
        if (!cancelled) {
          setStripeLoadError(checkoutTexts.stripeNotReadyError);
        }
      });

    return () => {
      cancelled = true;
      if (cardElement) {
        cardElement.unmount();
        stripeCardRef.current = null;
      }
    };
  }, [canRetry, retryGateway, stripePublishableKey]);

  async function handleEmailLookup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lookupLoading || !emailInput.trim()) return;
    setLookupLoading(true);
    setErrorMessage(null);
    try {
      const response = await lookupOrderRequest(orderId, {
        key: orderKey,
        billingEmail: emailInput.trim(),
      });
      if (!response.ok) {
        setErrorMessage(response.message);
        return;
      }
      setOrder(response.order);
      setNeedsEmail(false);
    } catch {
      setErrorMessage(errorCatalog["APP.UNEXPECTED"].message);
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleRefreshStatus() {
    if (!order || refreshingStatus) return;
    setRefreshingStatus(true);
    setRetryError(null);
    try {
      const response = await refreshOrderRequest(order.id, orderKey);
      if (!response.ok) {
        if (response.code === "CHECKOUT.ORDER_NOT_FOUND") {
          setNeedsEmail(true);
          return;
        }
        setRetryError(response.message);
        return;
      }
      setOrder(response.order);
    } catch {
      setRetryError(errorCatalog["APP.UNEXPECTED"].message);
    } finally {
      setRefreshingStatus(false);
    }
  }

  async function handleRetryPayment() {
    if (
      !order ||
      retrying ||
      availablePayments.length === 0 ||
      !availablePayments.includes(retryGateway)
    ) {
      return;
    }
    setRetrying(true);
    setRetryError(null);
    let navigatingAway = false;
    try {
      let paymentData: Array<{ key: string; value: string | boolean }> | undefined;
      if (retryGateway === "stripe" && stripePublishableKey) {
        if (!stripeRef.current || !stripeCardRef.current) {
          setRetryError(checkoutTexts.stripeNotReadyError);
          return;
        }
        const pmResult = await stripeRef.current.createPaymentMethod({
          type: "card",
          card: stripeCardRef.current,
        });
        if (pmResult.error || !pmResult.paymentMethod) {
          setRetryError(checkoutTexts.stripeCardValidationError);
          return;
        }
        paymentData = [
          { key: "wc-stripe-payment-method", value: pmResult.paymentMethod.id },
          { key: "wc_stripe_selected_upe_payment_type", value: "card" },
        ];
      }

      const response = await retryOrderPaymentRequest(order.id, {
        key: orderKey,
        ...(emailInput.trim() ? { billingEmail: emailInput.trim() } : {}),
        paymentMethod: retryGateway,
        ...(paymentData ? { paymentData } : {}),
      });
      if (!response.ok) {
        if (response.code === "CHECKOUT.ORDER_NOT_FOUND") {
          setNeedsEmail(true);
          return;
        }
        setRetryError(response.message);
        return;
      }

      let didRunStripeNextAction = false;
      if (response.result.stripeClientSecret && response.result.paymentStatus !== "success") {
        if (!stripeRef.current) {
          setRetryError(checkoutTexts.stripeNotReadyError);
          return;
        }
        const actionResult = await stripeRef.current.handleNextAction({
          clientSecret: response.result.stripeClientSecret,
        });
        if (actionResult.error) {
          setRetryError(checkoutTexts.stripe3dsError);
          return;
        }
        didRunStripeNextAction = true;
      }

      if (response.result.redirectUrl && !response.result.redirectUrl.startsWith("#")) {
        navigatingAway = true;
        window.location.assign(response.result.redirectUrl);
        return;
      }

      if (didRunStripeNextAction) {
        const refreshed = await refreshOrderRequest(order.id, orderKey);
        if (refreshed.ok) {
          setOrder(refreshed.order);
          return;
        }
      }

      setOrder((prev) =>
        prev
          ? {
              ...prev,
              status: response.result.status,
              needsPayment: response.result.paymentStatus !== "success",
              paymentMethod: retryGateway,
              paymentMethodTitle: checkoutTexts.gatewayLabels[retryGateway].title,
            }
          : prev,
      );
    } catch {
      navigatingAway = false;
      setRetryError(errorCatalog["APP.UNEXPECTED"].message);
    } finally {
      if (!navigatingAway) {
        setRetrying(false);
      }
    }
  }

  if (needsEmail) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>{orderReceivedTexts.emailPromptTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{orderReceivedTexts.emailPromptBody}</p>
          {errorMessage && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage}
            </p>
          )}
          <form onSubmit={handleEmailLookup} className="space-y-4">
            <div>
              <label htmlFor="confirm-billing-email" className="mb-1 block text-sm font-medium">
                {orderReceivedTexts.emailLabel}
              </label>
              <Input
                id="confirm-billing-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={lookupLoading} className="w-full">
              {lookupLoading ? orderReceivedTexts.loading : orderReceivedTexts.emailSubmit}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  if (!order) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>{orderReceivedTexts.title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p role="alert" className="text-sm text-destructive">
            {errorMessage || orderReceivedTexts.loadErrorFallback}
          </p>
          <Link href={routes.home} className={buttonVariants({ variant: "outline" })}>
            {orderReceivedTexts.backToShop}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const statusLabel = orderReceivedTexts.statusLabels[order.status] ?? order.status;
  const isPending = order.status === "pending" || order.status === "on-hold";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {returnedError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <p>{orderReceivedTexts.returnedErrors[returnedError.code]}</p>
          {returnedError.transactionId && (
            <p className="mt-1 text-sm tracking-wide tabular-nums">
              {orderReceivedTexts.transactionIdLabel}: {returnedError.transactionId}
            </p>
          )}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs text-muted-foreground">
              {orderReceivedTexts.orderNumberLabel}: #{order.orderNumber}
            </p>
            <CardTitle className="mt-1">{orderReceivedTexts.title}</CardTitle>
          </div>
          <Badge variant={isSuccess ? "default" : "destructive"}>{statusLabel}</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          {order.paymentMethodTitle && (
            <p className="text-sm text-muted-foreground">
              {orderReceivedTexts.paymentMethodLabel}:{" "}
              <span className="font-medium text-foreground">{order.paymentMethodTitle}</span>
            </p>
          )}

          {isPending && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/30 p-3 text-xs">
              <span className="text-muted-foreground">{orderReceivedTexts.pendingRefreshHint}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshingStatus}
                onClick={handleRefreshStatus}
              >
                {refreshingStatus
                  ? orderReceivedTexts.refreshingStatusButton
                  : orderReceivedTexts.refreshStatusButton}
              </Button>
            </div>
          )}

          <Separator />

          <div className="space-y-2">
            <h2 className="text-sm font-semibold">{orderReceivedTexts.itemsTitle}</h2>
            <ul className="space-y-2 text-sm">
              {order.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-4">
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <span className="font-medium">{formatMoney(item.lineTotal, locale)}</span>
                </li>
              ))}
            </ul>
          </div>

          <Separator />

          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{orderReceivedTexts.subtotalLabel}</span>
              <span>{formatMoney(order.totals.subtotal, locale)}</span>
            </div>
            {isPositiveMinorAmount(order.totals.discount.amount) && (
              <div className="flex justify-between text-gold">
                <span>{orderReceivedTexts.discountLabel}</span>
                <span>-{formatMoney(order.totals.discount, locale)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">{orderReceivedTexts.shippingLabel}</span>
              <span>{formatMoney(order.totals.shipping, locale)}</span>
            </div>
            <div className="flex justify-between pt-2 text-base font-semibold">
              <span>{orderReceivedTexts.totalLabel}</span>
              <span>{formatMoney(order.totals.total, locale)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {canRetry && availablePayments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{orderReceivedTexts.retrySectionTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{orderReceivedTexts.retrySectionBody}</p>
            {retryError && (
              <p role="alert" className="text-sm text-destructive">
                {retryError}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {availablePayments.map((gw) => (
                <label
                  key={gw}
                  className={`cursor-pointer rounded-md border px-3 py-2 text-sm ${
                    retryGateway === gw ? "border-primary bg-primary/5" : "border-border"
                  }`}
                >
                  <input
                    type="radio"
                    name="retryGateway"
                    value={gw}
                    checked={retryGateway === gw}
                    onChange={() => {
                      setSelectedRetryGateway(gw);
                      if (gw !== "stripe") {
                        setStripeLoadError(null);
                      }
                    }}
                    className="mr-2"
                  />
                  {checkoutTexts.gatewayLabels[gw].title}
                </label>
              ))}
            </div>

            {retryGateway === "stripe" && (
              <div className="space-y-2 rounded-lg border border-border/70 p-4">
                <p className="text-sm font-medium">{checkoutTexts.stripeCardLabel}</p>
                {stripePublishableKey ? (
                  <div
                    ref={stripeCardMountRef}
                    className="rounded-md border border-input bg-background p-3"
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {checkoutTexts.stripeNotConfiguredNote}
                  </p>
                )}
                {stripeLoadError && (
                  <p role="alert" className="text-xs text-destructive">
                    {stripeLoadError}
                  </p>
                )}
              </div>
            )}

            {retryGateway === "simplepay" && <SimplePayNotice />}

            <Button type="button" onClick={handleRetryPayment} disabled={retrying}>
              {retrying ? orderReceivedTexts.retryingButton : orderReceivedTexts.retryButton}
            </Button>
          </CardContent>
        </Card>
      )}

      <div>
        <Link href={routes.home} className={buttonVariants({ variant: "outline" })}>
          {orderReceivedTexts.backToShop}
        </Link>
      </div>
    </div>
  );
}
