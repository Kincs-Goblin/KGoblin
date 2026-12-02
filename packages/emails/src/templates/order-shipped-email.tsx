import type { EmailBrand } from "../brand/email-brand";
import {
  EmailButton,
  EmailHeading,
  EmailSummaryTable,
  EmailText,
  type EmailSummaryRow,
} from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";
import { transactionalTexts } from "../texts";

export interface OrderShippedEmailProps {
  brand: EmailBrand;
  orderNumber: string;
  firstName?: string | undefined;
  carrier?: string | undefined;
  trackingNumber?: string | undefined;
  /** A szállító csomagkövető oldala; hiányában a gomb kimarad. */
  trackingUrl?: string | undefined;
}

const texts = transactionalTexts.orderShipped;

/** Feladott csomag (KG-86) szállítóval, csomagszámmal és csomagkövető linkkel, ha ismertek. */
export function OrderShippedEmail({
  brand,
  orderNumber,
  firstName,
  carrier,
  trackingNumber,
  trackingUrl,
}: OrderShippedEmailProps) {
  const rows: EmailSummaryRow[] = [
    ...(carrier ? [{ label: texts.carrier, value: carrier }] : []),
    ...(trackingNumber ? [{ label: texts.trackingNumber, value: trackingNumber }] : []),
  ];
  return (
    <EmailLayout brand={brand} preview={texts.preview(orderNumber)}>
      <EmailHeading>{texts.heading}</EmailHeading>
      <EmailText>{transactionalTexts.greeting(firstName)}</EmailText>
      <EmailText>{texts.intro(orderNumber)}</EmailText>
      {rows.length > 0 && <EmailSummaryTable rows={rows} />}
      {trackingUrl && <EmailButton href={trackingUrl}>{texts.action}</EmailButton>}
    </EmailLayout>
  );
}
