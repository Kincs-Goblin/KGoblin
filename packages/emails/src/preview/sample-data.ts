import { getBrandById } from "@kg/brand-config";

import { resolveEmailBrand } from "../brand/email-brand";
import type { EmailType } from "../registry";
import type { NoticeEmailProps } from "../templates/notice-email";

/**
 * Előnézeti és teszt-mintaadat brandenként. Kitalált adat: valódi vásárló neve, címe, emailje nem
 * kerülhet ide (a snapshotok a repóba kerülnek).
 */
export function sampleNoticeProps(brandId: string): NoticeEmailProps {
  const config = getBrandById(brandId);
  if (!config) throw new Error(`Ismeretlen brand az email-előnézetben: ${brandId}`);
  const brand = resolveEmailBrand(config);

  return {
    brand,
    preview: `Üdv a(z) ${brand.name} levelezésében!`,
    heading: "Szia, Minta Kalandor!",
    paragraphs: [
      `Ez egy minta értesítés a(z) ${brand.name} közös email-layoutjával.`,
      config.texts.tagline,
    ],
    action: { label: "Irány a webshop", href: brand.origin },
  };
}

/**
 * A regiszter típusainak kitalált mintaprops-a (brand nélkül, ahogy a `renderEmailTemplate` kapja). Az előnézeti
 * fájlok és a snapshotok ebből renderelnek; a teszt ellenőrzi, hogy minden típusnak van mintája és előnézete.
 */
export const sampleTemplateProps = {
  notice: {
    preview: "Előnézet",
    heading: "Szia, Minta Kalandor!",
    paragraphs: ["Ez egy minta értesítés."],
    action: { label: "Irány a webshop", href: "https://example.com/" },
  },
  "order-confirmation": {
    orderNumber: "1001",
    firstName: "Kalandor",
    items: [
      { name: "Minta kockakészlet", quantity: 2, total: "7 980 Ft" },
      { name: "Minta társasjáték", quantity: 1, total: "12 990 Ft" },
    ],
    subtotal: "20 970 Ft",
    discount: "-2 000 Ft",
    shipping: { method: "Házhozszállítás", total: "1 490 Ft" },
    total: "20 460 Ft",
    paymentMethod: "Bankkártya",
    billingAddress: ["Minta Kalandor", "1111 Budapest", "Minta utca 1.", "Magyarország"],
    shippingAddress: ["Minta Kalandor", "1111 Budapest", "Próba köz 2.", "Magyarország"],
  },
  "payment-failed": {
    orderNumber: "1001",
    firstName: "Kalandor",
    total: "20 460 Ft",
    retryUrl: "https://example.com/fizetes/1001",
  },
  "order-shipped": {
    orderNumber: "1001",
    firstName: "Kalandor",
    carrier: "Minta Futár",
    trackingNumber: "MF123456789",
    trackingUrl: "https://example.com/csomagkovetes/MF123456789",
  },
  "invoice-issued": {
    orderNumber: "1001",
    firstName: "Kalandor",
    invoiceNumber: "KG-2026-000123",
    invoiceUrl: "https://example.com/szamla/minta",
  },
  "account-welcome": { firstName: "Kalandor" },
  "password-reset": {
    firstName: "Kalandor",
    resetUrl: "https://example.com/elfelejtett-jelszo/minta",
    expiresInMinutes: 60,
  },
} satisfies Record<EmailType, unknown>;

/** Előnézethez és teszthez: a minta egy brand feloldott email-adataival. */
export function samplePreviewProps<T extends EmailType>(brandId: string, type: T) {
  const config = getBrandById(brandId);
  if (!config) throw new Error(`Ismeretlen brand az email-előnézetben: ${brandId}`);
  return { brand: resolveEmailBrand(config), ...sampleTemplateProps[type] };
}
