import type { Metadata } from "next";

import { parseReturnedPaymentError } from "@/entities/order";
import { CheckoutForm, checkoutTexts } from "@/features/submit-checkout";
import { routes } from "@/shared/config";
import { getBrandOrNotFound, getBrandStripePublishableKey } from "@/shared/config/index.server";
import { buildPageMetadata } from "@/shared/lib/seo";

type CheckoutPageProps = {
  params: Promise<{ brand: string }>;
  searchParams: Promise<{
    payment_error?: string;
    transactionId?: string;
  }>;
};

/** A pénztár oldal minden környezetben `noindex`. */
export async function generateCheckoutMetadata({
  params,
}: {
  params: Promise<{ brand: string }>;
}): Promise<Metadata> {
  const brand = getBrandOrNotFound((await params).brand);
  return buildPageMetadata({
    brand,
    title: checkoutTexts.pageTitle,
    description: checkoutTexts.pageSubtitle,
    canonicalPath: routes.checkout,
    noIndex: true,
  });
}

export async function CheckoutPage({ params, searchParams }: CheckoutPageProps) {
  const brand = getBrandOrNotFound((await params).brand);
  const query = await searchParams;
  const stripePublishableKey = getBrandStripePublishableKey(brand);

  const returnedError = parseReturnedPaymentError(query);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8 space-y-2">
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground">
          {checkoutTexts.pageTitle}
        </h1>
        <p className="text-sm text-muted-foreground">{checkoutTexts.pageSubtitle}</p>
      </header>

      <CheckoutForm
        brandPayments={brand.payments}
        locale={brand.locale}
        stripePublishableKey={stripePublishableKey}
        returnedError={returnedError}
      />
    </div>
  );
}
