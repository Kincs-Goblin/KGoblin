import type { ReactNode } from "react";
import { Button, Column, Heading, Link, Row, Section, Text } from "react-email";

import { useEmailBrand } from "./brand-context";
import { assertSafeHref } from "./safe-href";

/** Tartalom-elemek a layout palettájával; a sablonok (KG-86) ezekből épülnek, nem saját színből. */
export function EmailHeading({ children }: { children: ReactNode }) {
  const brand = useEmailBrand();
  return (
    <Heading
      as="h1"
      className="kg-text"
      style={{
        margin: "0 0 16px",
        color: brand.palette.light.text,
        fontFamily: brand.fonts.heading,
        fontSize: "24px",
        lineHeight: "32px",
      }}
    >
      {children}
    </Heading>
  );
}

export function EmailText({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  const brand = useEmailBrand();
  const { light } = brand.palette;
  return (
    <Text
      className={muted ? "kg-muted" : "kg-text"}
      style={{
        margin: "0 0 16px",
        color: muted ? light.mutedText : light.text,
        fontSize: "16px",
        lineHeight: "26px",
      }}
    >
      {children}
    </Text>
  );
}

export function EmailButton({ href, children }: { href: string; children: ReactNode }) {
  const brand = useEmailBrand();
  const { light } = brand.palette;
  return (
    <Button
      href={assertSafeHref(href)}
      className="kg-button"
      style={{
        display: "inline-block",
        margin: "8px 0 16px",
        padding: "14px 24px",
        borderRadius: "6px",
        backgroundColor: light.primary,
        color: light.primaryText,
        fontSize: "16px",
        fontWeight: 700,
        textDecoration: "none",
      }}
    >
      {children}
    </Button>
  );
}

/** Alcím egy tartalomblokk (pl. tételek, cím) fölé. */
export function EmailSubheading({ children }: { children: ReactNode }) {
  const brand = useEmailBrand();
  return (
    <Heading
      as="h2"
      className="kg-text"
      style={{
        margin: "24px 0 8px",
        color: brand.palette.light.text,
        fontFamily: brand.fonts.heading,
        fontSize: "18px",
        lineHeight: "26px",
      }}
    >
      {children}
    </Heading>
  );
}

/** Szövegközi link; ugyanaz a sémaszabály, mint a gombnál (`assertSafeHref`). */
export function EmailLink({ href, children }: { href: string; children: ReactNode }) {
  const brand = useEmailBrand();
  return (
    <Link
      href={assertSafeHref(href)}
      className="kg-text"
      style={{ color: brand.palette.light.text, textDecoration: "underline" }}
    >
      {children}
    </Link>
  );
}

export interface EmailSummaryRow {
  label: ReactNode;
  value: ReactNode;
  /** Kiemelt sor (pl. végösszeg): félkövér, felette erősebb elválasztó. */
  strong?: boolean;
}

/**
 * Címke-érték sorok (tételek, összegek, csomagadatok) két oszlopban, soronként elválasztóval. Az érték a jobb
 * oldalon van, keskeny kijelzőn is egy sorban marad a címkével. Csak megjelenít: az összeg formázva érkezik.
 */
export function EmailSummaryTable({ rows }: { rows: readonly EmailSummaryRow[] }) {
  const brand = useEmailBrand();
  const { light } = brand.palette;
  return (
    <Section style={{ margin: "0 0 16px" }}>
      {rows.map((row, index) => {
        const cell = {
          padding: "8px 0",
          borderTop: `${row.strong ? 2 : 1}px solid ${light.border}`,
          color: light.text,
          fontSize: "15px",
          lineHeight: "22px",
          fontWeight: row.strong ? 700 : 400,
          verticalAlign: "top" as const,
        };
        return (
          <Row key={index}>
            <Column className="kg-text kg-rule" style={cell}>
              {row.label}
            </Column>
            <Column
              className="kg-text kg-rule"
              style={{ ...cell, paddingLeft: "16px", textAlign: "right", whiteSpace: "nowrap" }}
            >
              {row.value}
            </Column>
          </Row>
        );
      })}
    </Section>
  );
}

/** Többsoros szövegblokk (pl. postacím), soronként tördelve. */
export function EmailLines({ lines }: { lines: readonly string[] }) {
  const brand = useEmailBrand();
  return (
    <Text
      className="kg-text"
      style={{
        margin: "0 0 16px",
        color: brand.palette.light.text,
        fontSize: "15px",
        lineHeight: "22px",
      }}
    >
      {lines.map((line, index) => (
        <span key={index}>
          {index > 0 && <br />}
          {line}
        </span>
      ))}
    </Text>
  );
}
