import { brands, type Brand } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { resolveEmailBrand, type EmailBrand } from "../brand/email-brand";
import { sampleNoticeProps, sampleTemplateProps } from "../preview/sample-data";
import { renderEmailTemplate, type EmailType } from "../registry";
import { renderEmail } from "../render";
import { NoticeEmail } from "../templates/notice-email";

/**
 * Szerkezeti ellenőrzés: a világos alap inline stílusban van, ezért minden elemnek, amelynek inline háttér-,
 * szöveg- vagy keretszíne van, olyan osztállyal kell rendelkeznie, amelyhez a `prefers-color-scheme: dark`
 * blokkban felülírás tartozik. Különben a sötét módú kliensben az az elem világos marad (KG-84 review, 1.).
 */
const DARK_BLOCK_START = "@media (prefers-color-scheme: dark) {";

function parseDarkRules(html: string): Map<string, Map<string, string>> {
  const start = html.indexOf(DARK_BLOCK_START);
  expect(start, "hiányzik a sötét mód blokk").toBeGreaterThan(-1);
  const block = html.slice(start + DARK_BLOCK_START.length, html.indexOf("\n}", start));
  const rules = new Map<string, Map<string, string>>();
  for (const [, className, body] of block.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
    const declarations = new Map<string, string>();
    for (const declaration of body!.split(";")) {
      const [property, ...value] = declaration.split(":");
      if (property?.trim() && value.length > 0) {
        declarations.set(property.trim(), value.join(":").replace("!important", "").trim());
      }
    }
    rules.set(className!, declarations);
  }
  return rules;
}

interface StyledElement {
  tag: string;
  classes: string[];
  style: Map<string, string>;
}

function styledElements(html: string): StyledElement[] {
  const body = html.slice(html.indexOf("</head>"));
  const elements: StyledElement[] = [];
  for (const [, tag, attrs] of body.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
    const styleAttr = /\sstyle="([^"]*)"/.exec(attrs!)?.[1];
    if (!styleAttr) continue;
    const style = new Map<string, string>();
    for (const declaration of styleAttr.split(";")) {
      const [property, ...value] = declaration.split(":");
      if (property?.trim()) style.set(property.trim(), value.join(":").trim());
    }
    const classes = /\sclass="([^"]*)"/.exec(attrs!)?.[1]?.split(/\s+/) ?? [];
    elements.push({ tag: tag!, classes, style });
  }
  return elements;
}

const hasHex = (value: string) => /#[0-9a-f]{6}/i.test(value);

/** Melyik sötét tulajdonság(ok) közül kell legalább egy az elem inline színdeklarációjához. */
function requiredDarkProperties(element: StyledElement): string[][] {
  const required: string[][] = [];
  const generalBorderHex = /#[0-9a-f]{6}/i.exec(
    element.style.get("border") ?? element.style.get("border-color") ?? "",
  )?.[0];
  for (const [property, value] of element.style) {
    if (!hasHex(value)) continue;
    if (property === "background" || property === "background-color") {
      required.push(["background-color"]);
    } else if (property === "color") {
      required.push(["color"]);
    } else if (property === "border" || property === "border-color") {
      required.push(["border-color"]);
    } else if (/^border-(top|right|bottom|left)(-color)?$/.test(property)) {
      const side = property.replace(/-color$/, "");
      // Ha az oldal színe eltér a többi oldal színes keretétől, saját sötét szabály kell (pl. a kártya
      // akcentusa); különben az általános `border-color` felülírás is elég.
      const ownColor = generalBorderHex !== undefined && !value.includes(generalBorderHex);
      required.push(ownColor ? [`${side}-color`] : [`${side}-color`, "border-color"]);
    }
  }
  return required;
}

function fullConfig(config: Brand): Brand {
  return {
    ...config,
    email: {
      logo: { src: "/email/logo.png", width: 160, height: 48 },
      legal: { companyName: "Minta Kft.", address: "1111 Budapest", taxNumber: "12345678-2-41" },
      contact: { email: "hello@example.com", phone: "+36 1 234 5678" },
      withdrawalInfoUrl: "/elallasi-tajekoztato",
      deliveryEstimate: "2-5 munkanap",
    },
  };
}

function fullBrand(config: Brand): EmailBrand {
  return resolveEmailBrand(fullConfig(config));
}

function missingDarkOverrides(html: string): string[] {
  const rules = parseDarkRules(html);
  const missing: string[] = [];
  const elements = styledElements(html);
  expect(elements.length).toBeGreaterThan(0);
  for (const element of elements) {
    for (const options of requiredDarkProperties(element)) {
      const covered = element.classes.some((name) =>
        options.some((property) => rules.get(name)?.has(property)),
      );
      if (!covered) {
        missing.push(
          `<${element.tag} class="${element.classes.join(" ")}"> → ${options.join(" | ")}`,
        );
      }
    }
  }
  return missing;
}

describe.each(brands.map((brand) => [brand.id, brand] as const))(
  "EmailLayout sötét mód (%s)",
  (brandId, config) => {
    const variants = [
      ["minta", () => sampleNoticeProps(brandId)],
      [
        "teljes lábléc és logó",
        () => ({ ...sampleNoticeProps(brandId), brand: fullBrand(config) }),
      ],
    ] as const;

    it.each(variants)(
      "%s: minden inline színes elemnek van sötét felülírása",
      async (_name, makeProps) => {
        const props = makeProps();
        const { html } = await renderEmail(<NoticeEmail {...props} />);
        expect(missingDarkOverrides(html)).toEqual([]);
      },
    );

    // KG-86: a tranzakciós sablonok saját elemei (tábla, alcím, szövegközi link) is a sötét palettára váltanak.
    it.each(Object.keys(sampleTemplateProps) as EmailType[])(
      "%s sablon: minden inline színes elemnek van sötét felülírása",
      async (type) => {
        const result = await renderEmailTemplate(
          type,
          fullConfig(config),
          sampleTemplateProps[type],
        );
        if (!result.ok) throw new Error(`A minta nem renderelhető: ${result.reason}`);
        expect(missingDarkOverrides(result.email.html)).toEqual([]);
      },
    );

    it("a sötét szabályok csak a brand sötét palettájának színeit használják", async () => {
      const props = sampleNoticeProps(brandId);
      const { html } = await renderEmail(<NoticeEmail {...props} />);
      const darkColors = new Set(Object.values(props.brand.palette.dark));

      expect(html).toContain('name="color-scheme" content="light dark"');
      for (const declarations of parseDarkRules(html).values()) {
        for (const value of declarations.values()) {
          for (const hex of value.match(/#[0-9a-f]{6}/gi) ?? []) expect(darkColors).toContain(hex);
        }
      }
    });
  },
);
