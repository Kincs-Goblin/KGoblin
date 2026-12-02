import { getBrandById } from "@kg/brand-config";

import { resolveEmailBrand } from "../brand/email-brand";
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
