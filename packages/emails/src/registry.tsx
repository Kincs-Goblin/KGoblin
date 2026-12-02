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
 *
 * Szabályok minden típusra (KG-85):
 * - **Titok nem lehet a propsban.** A props a Trigger.dev futás-payloadjában (külső adatfeldolgozó) tárolódik és a
 *   dashboardon látszik: jelszó-visszaállító nyers token (ADR-0016), egyszer használatos link, kulcs nem kerülhet
 *   bele. Ilyen emailnél a props csak hivatkozást hordoz (pl. felhasználó-azonosító), a titkot a task állítja elő.
 * - **Rendelés-emailnél csak hivatkozás:** a KG-86 sablonjai `orderId`-t kapnak, a címzettet és a tartalmat a task a
 *   Woo REST v3-ból olvassa, hogy a személyes adat ne a payloadban utazzon.
 * - **Determinisztikus render:** a sablon ne használjon aktuális időt vagy véletlent; ugyanaz a props ugyanazt a
 *   levelet adja, különben a Resend ugyanarra az idempotencia-kulcsra 409 `invalid_idempotent_request`-et ad.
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
 * Query és fragment nélküli link: a tipikus tokenes link (`?key=...`, `#token=...`) így nem kerülhet a payloadba.
 * Útvonalba ágyazott titkot ez nem fog meg, arra a fenti szabály vonatkozik.
 */
const tokenFreeHref = safeHref.refine((href) => {
  const url = new URL(href);
  return url.search === "" && url.hash === "";
}, "A link nem tartalmazhat query stringet vagy fragmentet (titok nem kerülhet a payloadba)");

/** A tárgy minden típusnál egy sor, legfeljebb 150 karakter (a renderelt tárgyat a regiszter is ellenőrzi). */
const SUBJECT_PATTERN = /^[^\r\n]{1,150}$/;

/**
 * Email-típus → sablon. Új típus (pl. a KG-86 rendelés-visszaigazolása) egy új kulccsal kerül ide; a kulcs a
 * `send-email` idempotencia-kulcsának része, ezért kiadott kulcsot ne nevezz át. A típus az eseményt jelöli
 * (`order-shipped`, nem általános „értesítés”), mert típus + `referenceId` csak egyszer megy ki: ha ugyanarra a
 * rendelésre többször jöhet ugyanaz az esemény, a `referenceId` hordozza az esemény egyediségét (pl. `1001-2`).
 * A `notice` csak minta és teszt; éles hívója nem lehet.
 */
export const emailTemplates = {
  notice: defineEmailTemplate({
    propsSchema: z.object({
      preview: z.string().min(1),
      heading: z.string().regex(SUBJECT_PATTERN),
      paragraphs: z.array(z.string().min(1)).min(1),
      action: z.object({ label: z.string().min(1), href: tokenFreeHref }).optional(),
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
  const subject = template.subject(parsed.data, emailBrand);
  // Minden típusra: a tárgy egy sor és korlátos hosszú (fejléc-injekció és csonkolt tárgy ellen).
  if (!SUBJECT_PATTERN.test(subject)) {
    return { ok: false, reason: "invalid-props", paths: ["(subject)"] };
  }
  const { html, text } = await renderEmail(template.render(parsed.data, emailBrand));
  return { ok: true, email: { subject, html, text } };
}
