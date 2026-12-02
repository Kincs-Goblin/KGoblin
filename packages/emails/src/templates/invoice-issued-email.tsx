import type { EmailBrand } from "../brand/email-brand";
import { EmailButton, EmailHeading, EmailText } from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";
import { transactionalTexts } from "../texts";

export interface InvoiceIssuedEmailProps {
  brand: EmailBrand;
  orderNumber: string;
  firstName?: string | undefined;
  invoiceNumber: string;
  /** A Billingo nyilvános számlalinkje; aki ismeri, letöltheti a számlát, ezért csak szerveroldalon áll elő. */
  invoiceUrl: string;
}

const texts = transactionalTexts.invoiceIssued;

/** Kiállított számla (KG-86) letöltő linkkel. */
export function InvoiceIssuedEmail({
  brand,
  orderNumber,
  firstName,
  invoiceNumber,
  invoiceUrl,
}: InvoiceIssuedEmailProps) {
  return (
    <EmailLayout brand={brand} preview={texts.preview(orderNumber)}>
      <EmailHeading>{texts.heading}</EmailHeading>
      <EmailText>{transactionalTexts.greeting(firstName)}</EmailText>
      <EmailText>{texts.intro(orderNumber, invoiceNumber)}</EmailText>
      <EmailButton href={invoiceUrl}>{texts.action}</EmailButton>
    </EmailLayout>
  );
}
