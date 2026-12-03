import type { EmailBrand } from "../brand/email-brand";
import {
  EmailHeading,
  EmailLines,
  EmailLink,
  EmailSubheading,
  EmailSummaryTable,
  EmailText,
  type EmailSummaryRow,
} from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";
import { transactionalTexts } from "../texts";

export interface OrderConfirmationEmailProps {
  brand: EmailBrand;
  orderNumber: string;
  firstName?: string | undefined;
  /** A pénzösszegek a Woo-ból jönnek, formázva; a sablon nem számol. */
  items: readonly { name: string; quantity: number; total: string }[];
  subtotal: string;
  /** Kedvezmény formázva, előjellel (pl. `-1 000 Ft`). */
  discount?: string | undefined;
  shipping?: { method: string; total: string } | undefined;
  fees?: readonly { name: string; total: string }[] | undefined;
  total: string;
  paymentMethod?: string | undefined;
  billingAddress: readonly string[];
  shippingAddress?: readonly string[] | undefined;
}

const texts = transactionalTexts.orderConfirmation;

/**
 * Rendelés-visszaigazolás fizetett rendelésre (KG-86): tételek, összegek, fizetési és szállítási adatok, a brand
 * várható szállítási ideje és az elállási tájékoztató linkje (mindkettő a brand-configból, hiányában kimarad).
 */
export function OrderConfirmationEmail({
  brand,
  orderNumber,
  firstName,
  items,
  subtotal,
  discount,
  shipping,
  fees = [],
  total,
  paymentMethod,
  billingAddress,
  shippingAddress,
}: OrderConfirmationEmailProps) {
  const itemRows: EmailSummaryRow[] = items.map((item) => ({
    label: `${item.name} × ${texts.quantity(item.quantity)}`,
    value: item.total,
  }));
  const totalRows: EmailSummaryRow[] = [
    { label: texts.subtotal, value: subtotal },
    ...(discount ? [{ label: texts.discount, value: discount }] : []),
    ...(shipping
      ? [{ label: `${texts.shipping} (${shipping.method})`, value: shipping.total }]
      : []),
    ...fees.map((fee) => ({ label: fee.name, value: fee.total })),
    { label: texts.total, value: total, strong: true },
  ];
  const detailRows: EmailSummaryRow[] = [
    ...(paymentMethod ? [{ label: texts.paymentMethod, value: paymentMethod }] : []),
    ...(brand.deliveryEstimate
      ? [{ label: texts.deliveryEstimate, value: brand.deliveryEstimate }]
      : []),
  ];

  return (
    <EmailLayout brand={brand} preview={texts.preview(orderNumber)}>
      <EmailHeading>{texts.heading}</EmailHeading>
      <EmailText>{transactionalTexts.greeting(firstName)}</EmailText>
      <EmailText>{texts.intro(orderNumber)}</EmailText>

      <EmailSubheading>{texts.itemsTitle}</EmailSubheading>
      <EmailSummaryTable rows={[...itemRows, ...totalRows]} />
      {detailRows.length > 0 && <EmailSummaryTable rows={detailRows} />}

      {shippingAddress && (
        <>
          <EmailSubheading>{texts.shippingAddress}</EmailSubheading>
          <EmailLines lines={shippingAddress} />
        </>
      )}
      <EmailSubheading>{texts.billingAddress}</EmailSubheading>
      <EmailLines lines={billingAddress} />

      {brand.withdrawalInfoUrl && (
        <EmailText muted>
          {texts.withdrawal}{" "}
          <EmailLink href={brand.withdrawalInfoUrl}>{texts.withdrawalLink}</EmailLink>
        </EmailText>
      )}
    </EmailLayout>
  );
}
