import type { Brand } from "@kg/brand-config";
import type { ReactElement } from "react";
import { z } from "zod";

import { resolveEmailBrand, type EmailBrand } from "./brand/email-brand";
import { assertSafeHref } from "./layout/safe-href";
import { renderEmail } from "./render";
import { AccountWelcomeEmail } from "./templates/account-welcome-email";
import { InvoiceIssuedEmail } from "./templates/invoice-issued-email";
import { NoticeEmail } from "./templates/notice-email";
import { OrderConfirmationEmail } from "./templates/order-confirmation-email";
import { OrderShippedEmail } from "./templates/order-shipped-email";
import { PasswordResetEmail } from "./templates/password-reset-email";
import { PaymentFailedEmail } from "./templates/payment-failed-email";
import { transactionalTexts } from "./texts";

/**
 * Egy küldhető email-típus: a props sémája (a `send-email` task bemenete ezen validálódik), a tárgy és a sablon.
 * A tárgy és a tartalom személyes adatot tartalmazhat, ezért a regiszter sem logol.
 *
 * Szabályok minden típusra (KG-85):
 * - **Titok nem lehet a payloadban.** A `send-email` props a Trigger.dev futás-payloadjában (külső adatfeldolgozó)
 *   tárolódik és a dashboardon látszik: jelszó-visszaállító nyers token (ADR-0016), egyszer használatos link, kulcs
 *   nem kerülhet bele. Az ilyen linket hordozó típus `serverOnly`: a props-ot a task maga állítja elő, és a regiszteren
 *   át, folyamaton belül renderel.
 * - **Rendelés-emailnél csak hivatkozás a payloadban:** a rendelés-típusok (KG-86) `serverOnly`-k; az indító csak
 *   `{ brandId, orderId }`-t ad, a címzettet és a tartalmat a task a Woo REST v3-ból olvassa.
 * - **Determinisztikus render:** a sablon ne használjon aktuális időt vagy véletlent; ugyanaz a props ugyanazt a
 *   levelet adja, különben a Resend ugyanarra az idempotencia-kulcsra 409 `invalid_idempotent_request`-et ad.
 */
export interface EmailTemplateDefinition<TProps> {
  propsSchema: z.ZodType<TProps>;
  /**
   * `true`: a props személyes rendelésadatot vagy titkot (újrafizetési, számla- vagy visszaállító linket) hordoz,
   * ezért csak a szerveroldalon betöltő task renderelheti; a `send-email` task payloadjából (Trigger.dev) nem
   * küldhető (`isPayloadEmailType`).
   */
  serverOnly: boolean;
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

/** Egysoros, korlátos szöveg (név, címsor, formázott összeg): sortörés nem kerülhet a tárgyba vagy a táblába. */
const line = (max: number) => z.string().regex(new RegExp(`^[^\\r\\n]{1,${max}}$`));
/** A Woo rendelésszáma (`number`); a tárgyba kerül. */
const orderNumber = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const firstName = line(64).optional();
const money = line(32);
const address = z.array(line(200)).min(1).max(8);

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
    serverOnly: false,
  }),
  "order-confirmation": defineEmailTemplate({
    propsSchema: z.object({
      orderNumber,
      firstName,
      items: z
        .array(z.object({ name: line(200), quantity: z.number().int().positive(), total: money }))
        .min(1),
      subtotal: money,
      discount: money.optional(),
      shipping: z.object({ method: line(100), total: money }).optional(),
      fees: z.array(z.object({ name: line(100), total: money })).optional(),
      total: money,
      paymentMethod: line(100).optional(),
      billingAddress: address,
      shippingAddress: address.optional(),
    }),
    subject: (props) => transactionalTexts.orderConfirmation.subject(props.orderNumber),
    render: (props, brand) => <OrderConfirmationEmail brand={brand} {...props} />,
    serverOnly: true,
  }),
  "payment-failed": defineEmailTemplate({
    propsSchema: z.object({ orderNumber, firstName, total: money, retryUrl: safeHref }),
    subject: (props) => transactionalTexts.paymentFailed.subject(props.orderNumber),
    render: (props, brand) => <PaymentFailedEmail brand={brand} {...props} />,
    serverOnly: true,
  }),
  "order-shipped": defineEmailTemplate({
    propsSchema: z.object({
      orderNumber,
      firstName,
      carrier: line(100).optional(),
      trackingNumber: line(100).optional(),
      trackingUrl: safeHref.optional(),
    }),
    subject: (props) => transactionalTexts.orderShipped.subject(props.orderNumber),
    render: (props, brand) => <OrderShippedEmail brand={brand} {...props} />,
    serverOnly: true,
  }),
  "invoice-issued": defineEmailTemplate({
    propsSchema: z.object({
      orderNumber,
      firstName,
      invoiceNumber: line(64),
      invoiceUrl: safeHref,
    }),
    subject: (props) => transactionalTexts.invoiceIssued.subject(props.orderNumber),
    render: (props, brand) => <InvoiceIssuedEmail brand={brand} {...props} />,
    serverOnly: true,
  }),
  "account-welcome": defineEmailTemplate({
    propsSchema: z.object({ firstName }),
    subject: (_props, brand) => transactionalTexts.accountWelcome.subject(brand.name),
    render: (props, brand) => <AccountWelcomeEmail brand={brand} {...props} />,
    serverOnly: false,
  }),
  "password-reset": defineEmailTemplate({
    propsSchema: z.object({
      firstName,
      resetUrl: safeHref,
      expiresInMinutes: z.number().int().positive().max(1440),
    }),
    subject: (_props, brand) => transactionalTexts.passwordReset.subject(brand.name),
    render: (props, brand) => <PasswordResetEmail brand={brand} {...props} />,
    serverOnly: true,
  }),
} as const;

export type EmailType = keyof typeof emailTemplates;

export function isEmailType(type: string): type is EmailType {
  return Object.hasOwn(emailTemplates, type);
}

/**
 * A `send-email` task payloadjából küldhető típus: a nem `serverOnly` típusok. A `serverOnly` típust (rendelés-email,
 * titkot hordozó link) csak az a task rendereli, amelyik az adatot maga tölti be (pl. `send-order-confirmation`).
 */
export function isPayloadEmailType(type: string): type is EmailType {
  return isEmailType(type) && !emailTemplates[type].serverOnly;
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
