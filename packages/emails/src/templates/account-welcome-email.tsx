import type { EmailBrand } from "../brand/email-brand";
import { EmailButton, EmailHeading, EmailText } from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";
import { transactionalTexts } from "../texts";

export interface AccountWelcomeEmailProps {
  brand: EmailBrand;
  firstName?: string | undefined;
}

const texts = transactionalTexts.accountWelcome;

/** Sikeres regisztráció (KG-86); a gomb a webshop kezdőlapjára visz. */
export function AccountWelcomeEmail({ brand, firstName }: AccountWelcomeEmailProps) {
  return (
    <EmailLayout brand={brand} preview={texts.preview(brand.name)}>
      <EmailHeading>{texts.heading}</EmailHeading>
      <EmailText>{transactionalTexts.greeting(firstName)}</EmailText>
      <EmailText>{texts.intro(brand.name)}</EmailText>
      <EmailButton href={brand.origin}>{texts.action}</EmailButton>
      <EmailText muted>{texts.notYou}</EmailText>
    </EmailLayout>
  );
}
