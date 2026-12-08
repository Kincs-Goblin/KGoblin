"use client";

import { loadStripe, type Stripe, type StripeCardElement } from "@stripe/stripe-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useCart } from "@/entities/cart";
import {
  isPositiveMinorAmount,
  isZeroMinorAmount,
  type ReturnedPaymentError,
} from "@/entities/order";
import { routes } from "@/shared/config";
import { errorCatalog } from "@/shared/lib/errors";
import { formatMoney } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Separator } from "@/shared/ui/separator";

import { submitCheckoutRequest } from "../api/checkout-client";
import { checkoutTexts } from "../config/texts";
import {
  checkoutSubmitSchema,
  type CheckoutFieldErrors,
  type CheckoutSubmitInput,
  type PaymentGatewayId,
} from "../model/checkout-schema";
import { SimplePayNotice } from "./SimplePayNotice";

export type CheckoutFormProps = {
  brandPayments: readonly PaymentGatewayId[];
  locale?: string;
  stripePublishableKey?: string;
  returnedError?: ReturnedPaymentError;
};

type AddressFieldsState = {
  lastName: string;
  firstName: string;
  email: string;
  phone: string;
  country: string;
  postcode: string;
  city: string;
  address1: string;
  address2: string;
};

const EMPTY_ADDRESS: AddressFieldsState = {
  lastName: "",
  firstName: "",
  email: "",
  phone: "",
  country: "HU",
  postcode: "",
  city: "",
  address1: "",
  address2: "",
};

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-xs text-destructive">
      {message}
    </p>
  );
}

export function CheckoutForm({
  brandPayments,
  locale = "hu-HU",
  stripePublishableKey,
  returnedError,
}: CheckoutFormProps) {
  const router = useRouter();
  const { cart, loading, refreshCart, updateShippingAddress } = useCart();

  const [billing, setBilling] = useState<AddressFieldsState>(EMPTY_ADDRESS);
  const [sameAsBilling, setSameAsBilling] = useState(true);
  const [shipping, setShipping] = useState<AddressFieldsState>(EMPTY_ADDRESS);
  const [isCompany, setIsCompany] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const brandAllowedPayments = useMemo<readonly PaymentGatewayId[]>(
    () => brandPayments.filter((gw) => gw !== "stripe" || Boolean(stripePublishableKey)),
    [brandPayments, stripePublishableKey],
  );
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentGatewayId>(
    brandAllowedPayments[0] ?? "barion",
  );
  const availablePayments = useMemo<readonly PaymentGatewayId[]>(() => {
    if (loading) return brandAllowedPayments;
    // A forrás a Woo Store API `payment_methods` listája; a `brandAllowedPayments` a sorrendet és a
    // branden engedélyezett (és konfigurált) kört adja. Ha nincs metszet, fail-closed módon semmit nem kínálunk fel.
    return brandAllowedPayments.filter((gw) => cart.paymentMethods.includes(gw));
  }, [brandAllowedPayments, cart.paymentMethods, loading]);
  const paymentMethod = availablePayments.includes(selectedPaymentMethod)
    ? selectedPaymentMethod
    : (availablePayments[0] ?? selectedPaymentMethod);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPaymentObligation, setAcceptPaymentObligation] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<CheckoutFieldErrors>({});
  const [stripeLoadError, setStripeLoadError] = useState<string | null>(null);

  const stripeCardMountRef = useRef<HTMLDivElement | null>(null);
  const stripeRef = useRef<Stripe | null>(null);
  const stripeCardRef = useRef<StripeCardElement | null>(null);

  useEffect(() => {
    if (
      availablePayments.length === 0 ||
      paymentMethod !== "stripe" ||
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
        const elements = stripe.elements();
        cardElement = elements.create("card");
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
  }, [availablePayments.length, paymentMethod, stripePublishableKey]);

  function syncShippingDestination(target: AddressFieldsState) {
    const postcode = target.postcode.trim();
    if (postcode.length < 2) return;
    void updateShippingAddress({
      country: target.country || "HU",
      postcode,
      ...(target.city.trim() ? { city: target.city.trim() } : {}),
    });
  }

  if (!loading && cart.itemsCount === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{checkoutTexts.emptyCartTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{checkoutTexts.emptyCartDescription}</p>
          <Button render={<Link href={routes.products} />}>{checkoutTexts.emptyCartCta}</Button>
        </CardContent>
      </Card>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    setFieldErrors({});

    if (availablePayments.length === 0 || !availablePayments.includes(paymentMethod)) {
      setFormError(checkoutTexts.noPaymentMethodsError);
      return;
    }

    const candidate = {
      billingAddress: {
        ...billing,
      },
      sameAsBilling,
      ...(sameAsBilling ? {} : { shippingAddress: shipping }),
      isCompany,
      companyName,
      taxNumber,
      paymentMethod,
      customerNote,
      acceptTerms,
      acceptPaymentObligation,
    };

    const parsed = checkoutSubmitSchema.safeParse(candidate);
    if (!parsed.success) {
      const nextErrors: CheckoutFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFormError(checkoutTexts.fixHighlightedFieldsError);
      return;
    }

    setSubmitting(true);
    let navigatingAway = false;
    try {
      let payload: CheckoutSubmitInput = parsed.data;

      if (paymentMethod === "stripe" && stripeRef.current && stripeCardRef.current) {
        const pmResult = await stripeRef.current.createPaymentMethod({
          type: "card",
          card: stripeCardRef.current,
          billing_details: {
            name: `${billing.lastName} ${billing.firstName}`.trim(),
            email: billing.email,
            phone: billing.phone,
            address: {
              country: billing.country,
              postal_code: billing.postcode,
              city: billing.city,
              line1: billing.address1,
            },
          },
        });

        if (pmResult.error || !pmResult.paymentMethod) {
          setFormError(checkoutTexts.stripeCardValidationError);
          return;
        }

        payload = {
          ...payload,
          paymentData: [
            { key: "wc-stripe-payment-method", value: pmResult.paymentMethod.id },
            { key: "wc_stripe_selected_upe_payment_type", value: "card" },
          ],
        };
      }

      if (
        paymentMethod === "stripe" &&
        stripePublishableKey &&
        (!stripeRef.current || !stripeCardRef.current)
      ) {
        setFormError(checkoutTexts.stripeNotReadyError);
        return;
      }

      const response = await submitCheckoutRequest(payload);
      if (!response.ok) {
        if (response.orderId && response.orderKey) {
          navigatingAway = true;
          await refreshCart();
          router.push(
            `${routes.orderReceived(response.orderId)}?key=${encodeURIComponent(response.orderKey)}&payment_error=failed`,
          );
          return;
        }
        if (response.fieldErrors) {
          setFieldErrors(response.fieldErrors);
        }
        setFormError(response.message);
        return;
      }

      const nextAction = response.result;

      if (nextAction.stripeClientSecret && nextAction.paymentStatus !== "success") {
        if (!stripeRef.current) {
          setFormError(checkoutTexts.stripeNotReadyError);
          return;
        }
        const actionResult = await stripeRef.current.handleNextAction({
          clientSecret: nextAction.stripeClientSecret,
        });
        if (actionResult.error) {
          setFormError(checkoutTexts.stripe3dsError);
          return;
        }
      }

      if (nextAction.redirectUrl && !nextAction.redirectUrl.startsWith("#")) {
        navigatingAway = true;
        window.location.assign(nextAction.redirectUrl);
        return;
      }

      navigatingAway = true;
      await refreshCart();
      router.push(
        `${routes.orderReceived(nextAction.orderId)}?key=${encodeURIComponent(nextAction.orderKey)}`,
      );
    } catch {
      navigatingAway = false;
      setFormError(errorCatalog["APP.UNEXPECTED"].message);
    } finally {
      if (!navigatingAway) {
        setSubmitting(false);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-8 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        {returnedError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <p className="font-semibold">{checkoutTexts.returnedErrorBannerTitle}</p>
            <p className="mt-1">{checkoutTexts.returnedErrors[returnedError.code]}</p>
            {returnedError.transactionId && (
              <p className="mt-1 text-sm tracking-wide tabular-nums">
                {checkoutTexts.transactionIdLabel}: {returnedError.transactionId}
              </p>
            )}
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive"
          >
            {formError}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{checkoutTexts.contactSectionTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="billing-lastName" className="mb-1 block text-sm font-medium">
                  {checkoutTexts.fields.lastName} *
                </label>
                <Input
                  id="billing-lastName"
                  autoComplete="billing family-name"
                  value={billing.lastName}
                  onChange={(e) => setBilling({ ...billing, lastName: e.target.value })}
                />
                <FieldError message={fieldErrors["billingAddress.lastName"]} />
              </div>
              <div>
                <label htmlFor="billing-firstName" className="mb-1 block text-sm font-medium">
                  {checkoutTexts.fields.firstName} *
                </label>
                <Input
                  id="billing-firstName"
                  autoComplete="billing given-name"
                  value={billing.firstName}
                  onChange={(e) => setBilling({ ...billing, firstName: e.target.value })}
                />
                <FieldError message={fieldErrors["billingAddress.firstName"]} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="billing-email" className="mb-1 block text-sm font-medium">
                  {checkoutTexts.fields.email} *
                </label>
                <Input
                  id="billing-email"
                  type="email"
                  inputMode="email"
                  autoComplete="billing email"
                  value={billing.email}
                  onChange={(e) => setBilling({ ...billing, email: e.target.value })}
                />
                <FieldError message={fieldErrors["billingAddress.email"]} />
              </div>
              <div>
                <label htmlFor="billing-phone" className="mb-1 block text-sm font-medium">
                  {checkoutTexts.fields.phone} *
                </label>
                <Input
                  id="billing-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="billing tel"
                  value={billing.phone}
                  onChange={(e) => setBilling({ ...billing, phone: e.target.value })}
                />
                <FieldError message={fieldErrors["billingAddress.phone"]} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="billing-postcode" className="mb-1 block text-sm font-medium">
                  {checkoutTexts.fields.postcode} *
                </label>
                <Input
                  id="billing-postcode"
                  inputMode="numeric"
                  autoComplete="billing postal-code"
                  value={billing.postcode}
                  onChange={(e) => setBilling({ ...billing, postcode: e.target.value })}
                  onBlur={() => {
                    if (sameAsBilling) syncShippingDestination(billing);
                  }}
                />
                <FieldError message={fieldErrors["billingAddress.postcode"]} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="billing-city" className="mb-1 block text-sm font-medium">
                  {checkoutTexts.fields.city} *
                </label>
                <Input
                  id="billing-city"
                  autoComplete="billing address-level2"
                  value={billing.city}
                  onChange={(e) => setBilling({ ...billing, city: e.target.value })}
                  onBlur={() => {
                    if (sameAsBilling) syncShippingDestination(billing);
                  }}
                />
                <FieldError message={fieldErrors["billingAddress.city"]} />
              </div>
            </div>

            <div>
              <label htmlFor="billing-address1" className="mb-1 block text-sm font-medium">
                {checkoutTexts.fields.address1} *
              </label>
              <Input
                id="billing-address1"
                autoComplete="billing street-address"
                value={billing.address1}
                onChange={(e) => setBilling({ ...billing, address1: e.target.value })}
              />
              <FieldError message={fieldErrors["billingAddress.address1"]} />
            </div>

            <div className="pt-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isCompany}
                  onChange={(e) => setIsCompany(e.target.checked)}
                  className="h-4 w-4 rounded border-border"
                />
                <span>{checkoutTexts.companySectionLabel}</span>
              </label>

              {isCompany && (
                <div className="mt-3 grid gap-4 rounded-lg border border-border/70 p-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="company-name" className="mb-1 block text-sm font-medium">
                      {checkoutTexts.companyNameLabel} *
                    </label>
                    <Input
                      id="company-name"
                      autoComplete="organization"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                    />
                    <FieldError message={fieldErrors.companyName} />
                  </div>
                  <div>
                    <label htmlFor="tax-number" className="mb-1 block text-sm font-medium">
                      {checkoutTexts.taxNumberLabel} *
                    </label>
                    <Input
                      id="tax-number"
                      inputMode="text"
                      placeholder="12345678-2-42"
                      value={taxNumber}
                      onChange={(e) => setTaxNumber(e.target.value)}
                    />
                    <FieldError message={fieldErrors.taxNumber} />
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{checkoutTexts.shippingSectionTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={sameAsBilling}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSameAsBilling(checked);
                  if (checked) {
                    syncShippingDestination(billing);
                  } else {
                    syncShippingDestination(shipping);
                  }
                }}
                className="h-4 w-4 rounded border-border"
              />
              <span>{checkoutTexts.sameAsBillingLabel}</span>
            </label>

            {!sameAsBilling && (
              <div className="space-y-4 pt-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="shipping-lastName" className="mb-1 block text-sm font-medium">
                      {checkoutTexts.fields.lastName} *
                    </label>
                    <Input
                      id="shipping-lastName"
                      autoComplete="shipping family-name"
                      value={shipping.lastName}
                      onChange={(e) => setShipping({ ...shipping, lastName: e.target.value })}
                    />
                    <FieldError message={fieldErrors["shippingAddress.lastName"]} />
                  </div>
                  <div>
                    <label htmlFor="shipping-firstName" className="mb-1 block text-sm font-medium">
                      {checkoutTexts.fields.firstName} *
                    </label>
                    <Input
                      id="shipping-firstName"
                      autoComplete="shipping given-name"
                      value={shipping.firstName}
                      onChange={(e) => setShipping({ ...shipping, firstName: e.target.value })}
                    />
                    <FieldError message={fieldErrors["shippingAddress.firstName"]} />
                  </div>
                </div>

                <div>
                  <label htmlFor="shipping-phone" className="mb-1 block text-sm font-medium">
                    {checkoutTexts.fields.phone} *
                  </label>
                  <Input
                    id="shipping-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="shipping tel"
                    value={shipping.phone}
                    onChange={(e) => setShipping({ ...shipping, phone: e.target.value })}
                  />
                  <FieldError message={fieldErrors["shippingAddress.phone"]} />
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="shipping-postcode" className="mb-1 block text-sm font-medium">
                      {checkoutTexts.fields.postcode} *
                    </label>
                    <Input
                      id="shipping-postcode"
                      inputMode="numeric"
                      autoComplete="shipping postal-code"
                      value={shipping.postcode}
                      onChange={(e) => setShipping({ ...shipping, postcode: e.target.value })}
                      onBlur={() => syncShippingDestination(shipping)}
                    />
                    <FieldError message={fieldErrors["shippingAddress.postcode"]} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="shipping-city" className="mb-1 block text-sm font-medium">
                      {checkoutTexts.fields.city} *
                    </label>
                    <Input
                      id="shipping-city"
                      autoComplete="shipping address-level2"
                      value={shipping.city}
                      onChange={(e) => setShipping({ ...shipping, city: e.target.value })}
                      onBlur={() => syncShippingDestination(shipping)}
                    />
                    <FieldError message={fieldErrors["shippingAddress.city"]} />
                  </div>
                </div>

                <div>
                  <label htmlFor="shipping-address1" className="mb-1 block text-sm font-medium">
                    {checkoutTexts.fields.address1} *
                  </label>
                  <Input
                    id="shipping-address1"
                    autoComplete="shipping street-address"
                    value={shipping.address1}
                    onChange={(e) => setShipping({ ...shipping, address1: e.target.value })}
                  />
                  <FieldError message={fieldErrors["shippingAddress.address1"]} />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="customer-note" className="mb-1 block text-sm font-medium">
                {checkoutTexts.customerNoteLabel}
              </label>
              <Input
                id="customer-note"
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{checkoutTexts.paymentSectionTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {availablePayments.length === 0 ? (
              <p role="alert" className="text-sm text-destructive">
                {checkoutTexts.noPaymentMethodsError}
              </p>
            ) : (
              <div
                className="space-y-3"
                role="radiogroup"
                aria-label={checkoutTexts.paymentSectionTitle}
              >
                {availablePayments.map((gateway) => {
                  const meta = checkoutTexts.gatewayLabels[gateway];
                  const selected = paymentMethod === gateway;
                  return (
                    <label
                      key={gateway}
                      className={`block cursor-pointer rounded-lg border p-4 transition-colors ${
                        selected
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={gateway}
                          checked={selected}
                          onChange={() => {
                            setSelectedPaymentMethod(gateway);
                            if (gateway !== "stripe") {
                              setStripeLoadError(null);
                            }
                          }}
                          className="mt-1 h-4 w-4"
                        />
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{meta.title}</span>
                            {gateway === "simplepay" && (
                              <Badge variant="outline">OTP SimplePay</Badge>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">{meta.description}</p>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
            <FieldError message={fieldErrors.paymentMethod} />

            {availablePayments.length > 0 && paymentMethod === "stripe" && (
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
                <p className="text-xs text-muted-foreground">{checkoutTexts.stripeCardHint}</p>
              </div>
            )}

            {availablePayments.length > 0 && paymentMethod === "simplepay" && <SimplePayNotice />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{checkoutTexts.legalSectionTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border"
                />
                <span>{checkoutTexts.acceptTermsLabel} *</span>
              </label>
              <FieldError message={fieldErrors.acceptTerms} />
            </div>

            <div>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={acceptPaymentObligation}
                  onChange={(e) => setAcceptPaymentObligation(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border"
                />
                <span>{checkoutTexts.acceptPaymentObligationLabel} *</span>
              </label>
              <FieldError message={fieldErrors.acceptPaymentObligation} />
            </div>
          </CardContent>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle>{checkoutTexts.summaryTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2 text-sm">
              {cart.items.map((item) => (
                <li key={item.key} className="flex items-start justify-between gap-2">
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <span className="shrink-0 font-medium">
                    {formatMoney(item.lineTotal, locale)}
                  </span>
                </li>
              ))}
            </ul>

            <Separator />

            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{checkoutTexts.itemsSubtotalLabel}</span>
                <span>{formatMoney(cart.totals.items, locale)}</span>
              </div>
              {isPositiveMinorAmount(cart.totals.discount.amount) && (
                <div className="flex justify-between text-gold">
                  <span>{checkoutTexts.discountLabel}</span>
                  <span>-{formatMoney(cart.totals.discount, locale)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">{checkoutTexts.shippingLabel}</span>
                <span>
                  {cart.totals.shipping && isZeroMinorAmount(cart.totals.shipping.amount)
                    ? checkoutTexts.freeShippingValue
                    : cart.totals.shipping
                      ? formatMoney(cart.totals.shipping, locale)
                      : "-"}
                </span>
              </div>
            </div>

            <Separator />

            <div className="flex justify-between text-base font-semibold">
              <span>{checkoutTexts.totalLabel}</span>
              <span>{formatMoney(cart.totals.total, locale)}</span>
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={loading || submitting || availablePayments.length === 0}
            >
              {submitting ? checkoutTexts.submittingButton : checkoutTexts.submitButton}
            </Button>
          </CardContent>
        </Card>
      </aside>
    </form>
  );
}
