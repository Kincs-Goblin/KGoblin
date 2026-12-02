import type { EmailBrand } from "../brand/email-brand";
import { EmailButton, EmailHeading, EmailText } from "../layout/elements";
import { EmailLayout } from "../layout/email-layout";

export interface NoticeEmailProps {
  brand: EmailBrand;
  preview: string;
  heading: string;
  paragraphs: readonly string[];
  action?: { label: string; href: string };
}

/**
 * Minta sablon a sablonrendszerhez (KG-84): általános értesítés címmel, bekezdésekkel és opcionális
 * gombbal. A konkrét tranzakciós sablonok (visszaigazolás, számla stb.) a KG-86-ban készülnek.
 */
export function NoticeEmail({ brand, preview, heading, paragraphs, action }: NoticeEmailProps) {
  return (
    <EmailLayout brand={brand} preview={preview}>
      <EmailHeading>{heading}</EmailHeading>
      {paragraphs.map((paragraph, index) => (
        <EmailText key={index}>{paragraph}</EmailText>
      ))}
      {action && <EmailButton href={action.href}>{action.label}</EmailButton>}
    </EmailLayout>
  );
}
