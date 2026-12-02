import type { EmailBrand } from "../brand/email-brand";
import { EmailButton, EmailHeading, EmailText } from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";
import { transactionalTexts } from "../texts";

export interface PaymentFailedEmailProps {
  brand: EmailBrand;
  orderNumber: string;
  firstName?: string | undefined;
  /** A rendelés végösszege a Woo-ból, formázva. */
  total: string;
  /** Az újrafizetés linkje; a rendelés hozzáférési kulcsát hordozhatja, ezért csak szerveroldalon áll elő. */
  retryUrl: string;
}

const texts = transactionalTexts.paymentFailed;

/** Sikertelen fizetés (KG-86) újrapróbálás-gombbal. */
export function PaymentFailedEmail({
  brand,
  orderNumber,
  firstName,
  total,
  retryUrl,
}: PaymentFailedEmailProps) {
  return (
    <EmailLayout brand={brand} preview={texts.preview(orderNumber)}>
      <EmailHeading>{texts.heading}</EmailHeading>
      <EmailText>{transactionalTexts.greeting(firstName)}</EmailText>
      <EmailText>{texts.intro(orderNumber, total)}</EmailText>
      <EmailText>{texts.retry}</EmailText>
      <EmailButton href={retryUrl}>{texts.action}</EmailButton>
    </EmailLayout>
  );
}
