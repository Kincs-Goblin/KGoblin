import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { brands } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { resolveEmailBrand } from "../brand/email-brand";
import { sampleNoticeProps } from "../preview/sample-data";
import { renderEmail } from "../render";
import { NoticeEmail } from "./notice-email";

const brandIds = brands.map((brand) => brand.id);

describe.each(brandIds)("NoticeEmail (%s)", (brandId) => {
  it("a HTML és a plain-text változat egyezik a snapshottal", async () => {
    const { html, text } = await renderEmail(<NoticeEmail {...sampleNoticeProps(brandId)} />);

    expect(html).toMatchSnapshot("html");
    expect(text).toMatchSnapshot("text");
  });

  it("a plain-text változat a tartalmat, a gomb célját és a láblécet tartalmazza, HTML nélkül", async () => {
    const props = sampleNoticeProps(brandId);
    const { text } = await renderEmail(<NoticeEmail {...props} />);

    // A plain-text a h1-et nagybetűsíti (html-to-text alapviselkedés).
    expect(text).toContain(props.heading.toLocaleUpperCase("hu-HU"));
    expect(text).toContain(props.paragraphs[0]);
    expect(text).toContain(props.brand.origin);
    expect(text).toContain(props.brand.footerNote);
    expect(text).not.toMatch(/<[a-z][^>]*>/i);
    // Az előnézeti sor csak a postafiók-listába való, a levél törzsébe nem.
    expect(text).not.toContain(props.preview);
  });

  it("van előnézeti fájlja a react-email dev szerverhez", () => {
    const previewFile = fileURLToPath(
      new URL(`../../emails/${brandId}/notice.tsx`, import.meta.url),
    );
    expect(existsSync(previewFile)).toBe(true);
  });
});

describe("EmailLayout", () => {
  const base = brands[0]!;

  it("a lábléc a jogi adatokat és az elérhetőséget is mutatja, ha a brand-config megadja", async () => {
    const brand = resolveEmailBrand({
      ...base,
      email: {
        logo: { src: "/email/logo.png", width: 160, height: 48 },
        legal: {
          companyName: "Minta Kft.",
          address: "1111 Budapest, Minta utca 1.",
          taxNumber: "12345678-2-41",
          registrationNumber: "01-09-123456",
        },
        contact: { email: "hello@example.com", phone: "+36 1 234 5678" },
      },
    });
    const { html, text } = await renderEmail(
      <NoticeEmail brand={brand} preview="Előnézet" heading="Cím" paragraphs={["Szöveg"]} />,
    );

    expect(html).toContain(`src="${brand.origin}/email/logo.png"`);
    expect(html).toContain('href="mailto:hello@example.com"');
    expect(html).toContain('href="tel:+3612345678"');
    for (const value of [
      "Minta Kft.",
      "1111 Budapest, Minta utca 1.",
      "12345678-2-41",
      "01-09-123456",
    ]) {
      expect(text).toContain(value);
    }
  });

  it("a gomb csak https/mailto/tel linket fogad el, a javascript: sémát elutasítja", async () => {
    const props = sampleNoticeProps(base.id);
    await expect(
      renderEmail(
        <NoticeEmail {...props} action={{ label: "Katt", href: "javascript:alert(1)" }} />,
      ),
    ).rejects.toThrow(/Nem engedélyezett séma/);
  });

  it("a gomb href-jében az idézőjel nem tör ki az attribútumból", async () => {
    const props = sampleNoticeProps(base.id);
    const href = 'https://example.com/?q="><script>alert(1)</script>';
    const { html } = await renderEmail(<NoticeEmail {...props} action={{ label: "Katt", href }} />);

    expect(html).not.toContain('"><script>');
    expect(html).toContain("https://example.com/?q=&quot;&gt;&lt;script&gt;");
  });

  it("a sablonadatot escape-eli (felhasználói név nem injektálhat HTML-t)", async () => {
    const props = sampleNoticeProps(base.id);
    const { html } = await renderEmail(
      <NoticeEmail {...props} heading={'<script>alert("x")</script>'} />,
    );

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
