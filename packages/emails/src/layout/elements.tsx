import type { ReactNode } from "react";
import { Button, Heading, Text } from "react-email";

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
