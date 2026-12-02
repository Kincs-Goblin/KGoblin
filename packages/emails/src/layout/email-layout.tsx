import type { EmailPalette } from "@kg/brand-config";
import type { ReactNode } from "react";
import { Container, Head, Hr, Html, Img, Link, Preview, Section, Text } from "react-email";

import type { EmailBrand } from "../brand/email-brand";
import { layoutTexts } from "../texts";
import { EmailBrandContext } from "./brand-context";

export interface EmailLayoutProps {
  brand: EmailBrand;
  /** A postafiók-listában a tárgy mellett látszó rövid előnézet (a plain-textből kimarad). */
  preview: string;
  children: ReactNode;
}

/**
 * Sötét mód: a világos alap inline stílusban van (Outlook és Gmail ezt látja), a `prefers-color-scheme`-et
 * ismerő kliensek (Apple Mail, iOS, Outlook.com egy része) a brand sötét palettájára váltanak. Mobil: 600 px-es
 * fluid konténer, keskeny kijelzőn kisebb belső margó. A paletta értékei sémával validált hexek.
 *
 * Minden elem, amelynek inline háttér-, szöveg- vagy keretszíne van, `kg-*` osztályt kap, és ide tartozik
 * hozzá sötét szabály (a teszt ellenőrzi). A react-email `Section`/`Container` a paddinget a belső `<td>`-re
 * teszi, ezért a mobil-szabály a `tdClassName`-re (`*-inner`) vonatkozik.
 */
function layoutCss(dark: EmailPalette): string {
  return `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .kg-body { background-color: ${dark.background} !important; }
  .kg-surface { background-color: ${dark.surface} !important; border-color: ${dark.border} !important; border-top-color: ${dark.primary} !important; }
  .kg-text { color: ${dark.text} !important; }
  .kg-muted { color: ${dark.mutedText} !important; }
  .kg-rule { border-color: ${dark.border} !important; }
  .kg-button { background-color: ${dark.primary} !important; color: ${dark.primaryText} !important; }
}
@media only screen and (max-width: 620px) {
  .kg-container-inner { padding: 16px 8px !important; }
  .kg-surface-inner { padding: 24px 16px !important; }
}`;
}

function BrandHeader({ brand }: { brand: EmailBrand }) {
  const { light } = brand.palette;
  return (
    <Section style={{ padding: "8px 0 16px", textAlign: "center" }}>
      <Link
        className="kg-text"
        href={brand.origin}
        style={{ color: light.text, textDecoration: "none" }}
      >
        {brand.logo ? (
          <Img
            src={brand.logo.src}
            width={brand.logo.width}
            height={brand.logo.height}
            alt={brand.name}
            style={{ margin: "0 auto", maxWidth: "100%", height: "auto" }}
          />
        ) : (
          <Text
            className="kg-text"
            style={{
              margin: 0,
              color: light.text,
              fontFamily: brand.fonts.heading,
              fontSize: "24px",
              fontWeight: 700,
              letterSpacing: "0.04em",
            }}
          >
            {brand.name}
          </Text>
        )}
      </Link>
    </Section>
  );
}

function BrandFooter({ brand }: { brand: EmailBrand }) {
  const { light } = brand.palette;
  const lineStyle = {
    margin: "0 0 4px",
    color: light.mutedText,
    fontSize: "13px",
    lineHeight: "20px",
  };
  const linkStyle = { color: light.mutedText, textDecoration: "underline" };
  const { legal, contact } = brand;
  const legalIds = [
    legal?.taxNumber && `${layoutTexts.taxNumber}: ${legal.taxNumber}`,
    legal?.registrationNumber && `${layoutTexts.registrationNumber}: ${legal.registrationNumber}`,
  ].filter(Boolean);

  return (
    <Section style={{ padding: "16px 8px 0", textAlign: "center" }}>
      {legal && (
        <Text className="kg-muted" style={lineStyle}>
          {legal.companyName}
          {legal.address && ` · ${legal.address}`}
        </Text>
      )}
      {legalIds.length > 0 && (
        <Text className="kg-muted" style={lineStyle}>
          {legalIds.join(" · ")}
        </Text>
      )}
      {contact?.email && (
        <Text className="kg-muted" style={lineStyle}>
          {layoutTexts.contactEmail}:{" "}
          <Link className="kg-muted" href={`mailto:${contact.email}`} style={linkStyle}>
            {contact.email}
          </Link>
        </Text>
      )}
      {contact?.phone && (
        <Text className="kg-muted" style={lineStyle}>
          {layoutTexts.contactPhone}:{" "}
          <Link
            className="kg-muted"
            href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}
            style={linkStyle}
          >
            {contact.phone}
          </Link>
        </Text>
      )}
      <Text className="kg-muted" style={lineStyle}>
        {layoutTexts.website}:{" "}
        <Link className="kg-muted" href={brand.origin} style={linkStyle}>
          {brand.origin.replace(/^https?:\/\//, "")}
        </Link>
      </Text>
      <Text className="kg-muted" style={{ ...lineStyle, marginTop: "12px" }}>
        {brand.footerNote} {layoutTexts.automatedNotice}
      </Text>
    </Section>
  );
}

/** Közös email-layout: fejléc logóval (vagy névvel), tartalomkártya, lábléc jogi adatokkal és elérhetőséggel. */
export function EmailLayout({ brand, preview, children }: EmailLayoutProps) {
  const { light, dark } = brand.palette;
  return (
    <EmailBrandContext.Provider value={brand}>
      <Html lang={brand.lang}>
        <Head>
          <meta name="color-scheme" content="light dark" />
          <meta name="supported-color-schemes" content="light dark" />
          <style>{layoutCss(dark)}</style>
        </Head>
        <Preview>{preview}</Preview>
        {/*
          Nem a react-email `Body`-t használjuk: az a háttérszínt egy osztály nélküli belső `<td>`-re is ráteszi,
          amit a sötét szabály nem ér el. A háttér a `<body>`-n (a tartalom alatti sáv) és a teljes szélességű
          wrapper-táblán is ott van (a Gmail a `<body>` stílusát eldobja), mindkettő `kg-body` osztállyal.
        */}
        <body
          lang={brand.lang}
          dir="ltr"
          className="kg-body"
          style={{ margin: 0, padding: 0, backgroundColor: light.background }}
        >
          <Section
            className="kg-body"
            style={{ backgroundColor: light.background, fontFamily: brand.fonts.body }}
          >
            <Container
              tdClassName="kg-container-inner"
              style={{ width: "100%", maxWidth: "600px", padding: "24px 12px" }}
            >
              <BrandHeader brand={brand} />
              <Section
                className="kg-surface"
                tdClassName="kg-surface-inner"
                style={{
                  backgroundColor: light.surface,
                  border: `1px solid ${light.border}`,
                  borderTop: `4px solid ${light.primary}`,
                  borderRadius: "8px",
                  padding: "32px 28px",
                }}
              >
                {children}
              </Section>
              <Hr
                className="kg-rule"
                style={{ borderTop: `1px solid ${light.border}`, margin: "24px 0 0" }}
              />
              <BrandFooter brand={brand} />
            </Container>
          </Section>
        </body>
      </Html>
    </EmailBrandContext.Provider>
  );
}
