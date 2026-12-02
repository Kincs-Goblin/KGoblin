import type { EmailBrand } from "../brand/email-brand";
import { EmailButton, EmailHeading, EmailText } from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";
import { transactionalTexts } from "../texts";

export interface PasswordResetEmailProps {
  brand: EmailBrand;
  firstName?: string | undefined;
  /** Az egyszer használatos visszaállító link: titok, csak szerveroldalon áll elő (ADR-0016). */
  resetUrl: string;
  expiresInMinutes: number;
}

const texts = transactionalTexts.passwordReset;

/** Jelszó-visszaállítás (KG-86) egyszer használatos linkkel. */
export function PasswordResetEmail({
  brand,
  firstName,
  resetUrl,
  expiresInMinutes,
}: PasswordResetEmailProps) {
  return (
    <EmailLayout brand={brand} preview={texts.preview}>
      <EmailHeading>{texts.heading}</EmailHeading>
      <EmailText>{transactionalTexts.greeting(firstName)}</EmailText>
      <EmailText>{texts.intro}</EmailText>
      <EmailButton href={resetUrl}>{texts.action}</EmailButton>
      <EmailText muted>{texts.expiry(expiresInMinutes)}</EmailText>
      <EmailText muted>{texts.notYou}</EmailText>
    </EmailLayout>
  );
}
