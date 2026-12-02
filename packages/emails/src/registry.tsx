import type { Brand } from "@kg/brand-config";
import type { ReactElement } from "react";
import { z } from "zod";

import { resolveEmailBrand, type EmailBrand } from "./brand/email-brand";
import { assertSafeHref } from "./layout/safe-href";
import { renderEmail } from "./render";
import { NoticeEmail } from "./templates/notice-email";

/**
 * Egy küldhető email-típus: a props sémája (a `send-email` task bemenete ezen validálódik), a tárgy és a sablon.
 * A tárgy és a tartalom személyes adatot tartalmazhat, ezért a regiszter sem logol.
 */
export interface EmailTemplateDefinition<TProps> {
  propsSchema: z.ZodType<TProps>;
  // Metódus-szintaxis: így a konkrét sablon `EmailTemplateDefinition<unknown>`-ként is kezelhető a renderben.
  subject(props: TProps, brand: EmailBrand): string;
  render(props: TProps, brand: EmailBrand): ReactElement;
}

function defineEmailTemplate<TProps>(
  definition: EmailTemplateDefinition<TProps>,
): EmailTemplateDefinition<TProps> {
  return definition;
}

const safeHref = z.string().refine((href) => {
  try {
    assertSafeHref(href);
    return true;
  } catch {
    return false;
  }
}, "Csak abszolút https:, mailto: vagy tel: link");

/**
 * Email-típus → sablon. Új típus (pl. a KG-86 rendelés-visszaigazolása) egy új kulccsal kerül ide; a kulcs a
 * `send-email` idempotencia-kulcsának része, ezért kiadott kulcsot ne nevezz át.
 */
export const emailTemplates = {
  notice: defineEmailTemplate({
    propsSchema: z.object({
      preview: z.string().min(1),
      heading: z.string().min(1),
      paragraphs: z.array(z.string().min(1)).min(1),
      action: z.object({ label: z.string().min(1), href: safeHref }).optional(),
    }),
    subject: (props) => props.heading,
    render: (props, brand) => <NoticeEmail brand={brand} {...props} />,
  }),
} as const;

export type EmailType = keyof typeof emailTemplates;

export function isEmailType(type: string): type is EmailType {
  return Object.hasOwn(emailTemplates, type);
}

export interface RenderedTemplateEmail {
  subject: string;
  html: string;
  text: string;
}

export type RenderEmailTemplateResult =
  | { ok: true; email: RenderedTemplateEmail }
  | { ok: false; reason: "unknown-type" }
  /** Csak a hibás mezők útvonala: a Zod-üzenet és az érték személyes adatot idézhet. */
  | { ok: false; reason: "invalid-props"; paths: string[] };

/**
 * A regiszterből választott sablon renderelése: a nyers propsot a típus sémáján validálja, a brandből feloldja
 * a layout adatait, és visszaadja a tárgyat, a HTML-t és a plain-textet. Ismeretlen típusra vagy hibás propsra
 * nem dob, hanem okot ad vissza, hogy a hívó a saját hibakódjával álljon meg.
 */
export async function renderEmailTemplate(
  type: string,
  brand: Brand,
  rawProps: unknown,
): Promise<RenderEmailTemplateResult> {
  if (!isEmailType(type)) return { ok: false, reason: "unknown-type" };

  const template: EmailTemplateDefinition<unknown> = emailTemplates[type];
  const parsed = template.propsSchema.safeParse(rawProps);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid-props",
      paths: parsed.error.issues.map((issue) => issue.path.join(".") || "(props)"),
    };
  }

  const emailBrand = resolveEmailBrand(brand);
  const { html, text } = await renderEmail(template.render(parsed.data, emailBrand));
  return { ok: true, email: { subject: template.subject(parsed.data, emailBrand), html, text } };
}
